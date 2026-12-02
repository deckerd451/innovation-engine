/*
 * Experience Presentation 0.3.3 (presentation only, off by default).
 *
 * Restyles the existing Home composer, Explore and Discover with the approved
 * Experience Lab 0.3.3 visual system. It adds no data paths, model calls,
 * storage or network requests, and never touches sign-in: the class that
 * turns the styles on is only set for a signed-in member the flag lists.
 *
 *   window.ExperiencePresentationV033 = { members: ['<community id>'] }
 *
 * Roll back: set members to [] (or delete the flag line in index.html).
 *
 * What it does when on (all of it reversible by removing the class):
 *  - sets html.xp-v033, which scopes every rule in experience-v033.css;
 *  - gives Discover result cards a typographic symbol (no imagery is
 *    authorized yet), an element hidden from assistive technology;
 *  - adds a "Your shared context" disclosure to later Discover screens, with
 *    the member's own words from the Reflect screen (on this screen only);
 *  - keeps the focused control clear of the bottom navigation, the sticky
 *    Discover header and the on-screen keyboard (measured heights, the
 *    visual viewport and safe-area insets), and grows the Discover text box
 *    with its text.
 */
(function () {
  'use strict';

  const CLASS = 'xp-v033';
  const root = document.documentElement;
  let observer = null;
  let frame = 0;
  let words = '';
  let lastOutside = null;   // last control focused outside Discover
  let closeAsked = false;   // the member closed Discover (× or Escape)
  let overlayOpen = false;

  const profileId = () => {
    const p = window.currentUserProfile;
    return p && p.id != null ? String(p.id) : '';
  };

  // Pure, for tests: is the presentation on for this member?
  function isEnabledFor(flag, id) {
    if (!flag || typeof flag !== 'object' || !id) return false;
    return Array.isArray(flag.members) && flag.members.map(String).includes(String(id));
  }

  // Pure, for tests: how much of the layout viewport the keyboard (or any
  // browser UI) covers at the bottom, from the visual viewport.
  function keyboardInset(innerHeight, vv) {
    if (!vv || !Number.isFinite(vv.height)) return 0;
    // Pinch-zoom shrinks the visual viewport too: that's not a keyboard.
    if (Math.abs((vv.scale || 1) - 1) > 0.01) return 0;
    const covered = innerHeight - (vv.height + (vv.offsetTop || 0));
    // Small differences are toolbars, not a keyboard.
    return covered > 80 ? Math.round(covered) : 0;
  }

  // Pure, for tests: the symbol for a card title (first letter or digit).
  function symbolFor(title) {
    const match = String(title || '').match(/[\p{L}\p{N}]/u);
    return match ? match[0].toUpperCase() : '•';
  }

  const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  // ---------------------------------------------------------------- layout

  function navHeight() {
    const nav = document.getElementById('app-nav');
    if (!nav || nav.hidden || root.classList.contains('xp-keyboard')) return 0;
    const r = nav.getBoundingClientRect();
    // Only a bottom bar covers content from below.
    return r.width > r.height && r.bottom >= window.innerHeight - 1 ? Math.round(r.height) : 0;
  }

  const editing = () => !!document.activeElement?.matches?.('input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), textarea, select, [contenteditable="true"]');
  const zoomed = () => Math.abs((window.visualViewport?.scale || 1) - 1) > 0.01;

  function measure() {
    // Only an open keyboard while typing counts (not zoom or toolbars).
    const inset = editing() ? keyboardInset(window.innerHeight, window.visualViewport) : 0;
    root.style.setProperty('--xp-kb', `${inset}px`);
    root.classList.toggle('xp-keyboard', inset > 0);
    root.style.setProperty('--xp-nav-h', `${navHeight()}px`);
    const header = document.querySelector('.dsc-overlay .dsc-header');
    root.style.setProperty('--xp-dsc-header-h', `${header ? Math.round(header.getBoundingClientRect().height) : 0}px`);
  }

  // The visible area a focused control must sit inside.
  function clearArea(el) {
    const vv = window.visualViewport;
    let top = vv ? vv.offsetTop : 0;
    let bottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
    const overlay = el.closest('.dsc-overlay');
    if (overlay) {
      const header = overlay.querySelector('.dsc-header');
      if (header) top = Math.max(top, header.getBoundingClientRect().bottom);
      bottom = Math.min(bottom, overlay.getBoundingClientRect().bottom);
    } else {
      bottom -= navHeight();
    }
    return { top: top + 8, bottom: bottom - 12 };
  }

  function scrollParent(el) {
    for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 1) return node;
    }
    return document.scrollingElement;
  }

  function keepClear(el) {
    if (!el || !el.getBoundingClientRect || !root.classList.contains(CLASS)) return;
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) return;
    const area = clearArea(el);
    if (r.top >= area.top && r.bottom <= area.bottom) return;
    // Scroll the nearest scrolling container just enough, never the reader's
    // place more than needed.
    const behavior = reduceMotion() ? 'auto' : 'smooth';
    const scroller = scrollParent(el);
    const delta = r.bottom > area.bottom
      ? Math.min(r.bottom - area.bottom, r.top - area.top) // keep the top in view
      : r.top - area.top;
    if (scroller && delta) scroller.scrollBy({ top: delta, behavior });
  }

  function onFocusIn(event) {
    const el = event.target;
    if (!(el instanceof Element)) return;
    if (!el.closest('.dsc-overlay')) lastOutside = el;
    if (zoomed()) return;
    measure();
    // After the keyboard has had a moment to open.
    keepClear(el);
    setTimeout(() => { measure(); keepClear(el); }, 320);
  }

  function onViewport() {
    measure();
    // Never pull a zoomed-in reader back while they pan.
    if (zoomed()) return;
    const el = document.activeElement;
    if (el && el !== document.body && el.matches?.('input, textarea, select, [contenteditable="true"]')) keepClear(el);
  }

  function grow(textarea) {
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight + 2, 168)}px`;
  }

  function onInput(event) {
    const el = event.target;
    if (el instanceof HTMLTextAreaElement && el.closest('.dsc-overlay')) grow(el);
  }

  // ---------------------------------------------------------------- Discover

  function enhanceDiscover() {
    frame = 0;
    // A queued observer callback may outlive the presentation. Never mutate
    // Discover after the member is no longer enabled for this experience.
    if (!root.classList.contains(CLASS) || !observer) return;
    const panel = document.querySelector('.dsc-overlay .dsc-panel');
    if (!panel) {
      words = '';
      // Discover just closed: if focus fell to the page, return it to where
      // the member was (WCAG 2.4.3), without moving the page.
      if (overlayOpen) {
        overlayOpen = false;
        const asked = closeAsked;
        closeAsked = false;
        // Only when the member closed Discover themselves: an action that
        // opens a panel or profile next keeps focus there instead.
        const active = document.activeElement;
        const otherDialog = document.body.classList.contains('node-panel-open')
          || [...document.querySelectorAll('[aria-modal="true"], dialog[open]')].some(d => d.getClientRects().length);
        let target = lastOutside?.isConnected ? lastOutside : null;
        // On touch screens, focusing a text field would open the keyboard:
        // use the field's own submit button instead.
        if (target && window.matchMedia?.('(pointer: coarse)').matches && target.matches('input, textarea')) {
          target = target.form?.querySelector('button[type="submit"], button:not([type])') || null;
        }
        if (asked && !otherDialog && (!active || active === document.body) && target) target.focus({ preventScroll: true });
      }
      return;
    }
    overlayOpen = true;
    if (panel.querySelector('.dsc-listen')) words = '';
    measure();

    // Typographic symbols for result cards (text only, hidden from AT).
    panel.querySelectorAll('.dsc-card, .dsc-person, .dsc-org, .dsc-past').forEach(card => {
      if (card.hasAttribute('data-xp-symbol')) return;
      const title = card.querySelector('.dsc-card-title, strong, h3')?.textContent || '';
      const symbol = symbolFor(title);
      card.setAttribute('data-xp-symbol', symbol);
      // A real element hidden from assistive technology, in every browser.
      const mark = document.createElement('span');
      mark.className = 'xp-symbol';
      mark.setAttribute('aria-hidden', 'true');
      mark.textContent = symbol;
      card.prepend(mark);
    });

    // The member's own words, from the Reflect screen.
    const quote = panel.querySelector('.dsc-quote');
    if (quote) words = quote.textContent.trim().replace(/^[“"]|[”"]$/g, '');

    const listen = panel.querySelector('.dsc-listen textarea');
    if (listen && !listen.dataset.xpGrow) { listen.dataset.xpGrow = '1'; grow(listen); }

    const existing = panel.querySelector('.xp-context');
    const title = panel.querySelector('#dsc-title');
    if (!words || quote || !title) { existing?.remove(); return; }
    if (existing && existing.querySelector('.xp-context-words')?.textContent === `“${words}”`) return;
    existing?.remove();
    const details = document.createElement('details');
    details.className = 'xp-context';
    const summary = document.createElement('summary');
    summary.textContent = 'Your shared context';
    const said = document.createElement('p');
    said.className = 'xp-context-words';
    said.textContent = `“${words}”`;
    const note = document.createElement('p');
    note.className = 'xp-context-note';
    note.textContent = 'What you told Discover on this screen. Only you see it, and it isn’t saved to your profile. Use Back to change it.';
    details.append(summary, said, note);
    if (window.matchMedia?.('(min-width: 1100px)').matches) details.open = true;
    title.insertAdjacentElement('afterend', details);
  }

  function schedule() {
    if (!root.classList.contains(CLASS) || !observer || frame) return;
    frame = requestAnimationFrame(enhanceDiscover);
  }

  // ---------------------------------------------------------------- on / off

  function onCloseIntent(event) {
    if (event.type === 'click' && event.target instanceof Element && event.target.closest('.dsc-overlay [data-dsc-close]')) closeAsked = true;
    if (event.type === 'keydown' && event.key === 'Escape' && event.target instanceof Element && event.target.closest('.dsc-overlay')) closeAsked = true;
  }

  function start() {
    if (observer) return;
    document.addEventListener('click', onCloseIntent, true);
    document.addEventListener('keydown', onCloseIntent, true);
    observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('input', onInput, true);
    window.addEventListener('resize', onViewport);
    window.visualViewport?.addEventListener('resize', onViewport);
    window.visualViewport?.addEventListener('scroll', onViewport);
    measure();
    schedule();
  }

  function stop() {
    // Disconnecting the observer does not cancel a callback it already queued.
    // Cancel it and clear the handle before removing the presentation markup.
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    if (!observer) return;
    observer.disconnect();
    observer = null;
    document.removeEventListener('click', onCloseIntent, true);
    document.removeEventListener('keydown', onCloseIntent, true);
    document.removeEventListener('focusin', onFocusIn, true);
    document.removeEventListener('input', onInput, true);
    window.removeEventListener('resize', onViewport);
    window.visualViewport?.removeEventListener('resize', onViewport);
    window.visualViewport?.removeEventListener('scroll', onViewport);
    root.classList.remove('xp-keyboard');
    document.querySelectorAll('.xp-context').forEach(el => el.remove());
    document.querySelectorAll('.xp-symbol').forEach(el => el.remove());
    document.querySelectorAll('[data-xp-symbol]').forEach(el => el.removeAttribute('data-xp-symbol'));
    document.querySelectorAll('textarea[data-xp-grow]').forEach(el => { el.style.height = ''; delete el.dataset.xpGrow; });
    words = '';
    lastOutside = null;
    overlayOpen = false;
    closeAsked = false;
  }

  function apply() {
    const on = isEnabledFor(window.ExperiencePresentationV033, profileId());
    root.classList.toggle(CLASS, on);
    if (on) start(); else stop();
    return on;
  }

  window.ExperiencePresentation = Object.freeze({ apply, isEnabledFor, keyboardInset, symbolFor, version: '0.3.3' });

  window.addEventListener('profile-loaded', () => setTimeout(apply, 0));
  window.addEventListener('user-logged-out', () => { root.classList.remove(CLASS); stop(); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', apply);
  else apply();
}());
