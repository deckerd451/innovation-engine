/*
 * Experience Presentation 0.3.3 (presentation only, off by default).
 *
 * Restyles the existing Home composer, Explore and Discover with the approved
 * Experience Lab 0.3.3 visual system. It adds no data paths, model calls,
 * storage or network requests, and never touches sign-in: the class that
 * turns the styles on is only set for a signed-in member the flag lists.
 *
 *   window.ExperiencePresentationV033 = { members: ['<community id>'] }
 *   window.ExperiencePresentationV033 = { allMembers: true, members: [...] }
 *
 * allMembers (owner decision, 2026-12-03) turns it on for every signed-in
 * member; members still lists the original pilot.
 * Roll back: set allMembers to false (back to the listed members), and
 * members to [] (or delete the flag line in index.html) for no one.
 *
 * What it does when on (all of it undone when it turns off):
 *  - sets html.xp-v033, which scopes every rule in experience-v033.css;
 *  - composes Discover like the Experience Lab: the member's words as the
 *    start of a conversation, the system's understanding before any search
 *    details, exploration before project creation, and keywords, secondary
 *    people and organizations, supporting evidence and further ways in
 *    behind disclosures. It only moves, groups and reveals Discover's own
 *    elements (with their own listeners), and puts each one back when it
 *    turns off. Every control, label, source and consent stays reachable.
 *  - gives result rows a typographic symbol (no imagery is authorized yet),
 *    an element hidden from assistive technology;
 *  - keeps the focused control clear of the bottom navigation, the sticky
 *    Discover header and the on-screen keyboard (measured heights, the
 *    visual viewport and safe-area insets), and grows Discover's text boxes
 *    with their text.
 *
 * It turns on whenever a listed member is signed in, however the session
 * was restored: it doesn't rely on a single profile-loaded event (that event
 * is deduplicated page-wide) and re-checks on later events and interactions.
 * ExperiencePresentation.status() reports why it is or isn't on.
 */
(function () {
  'use strict';

  const CLASS = 'xp-v033';
  const BRAND_CLASS = 'xp-nearify-branding';
  let originalTitle = null;
  const root = document.documentElement;
  let observer = null;
  let frame = 0;
  let words = '';
  let lastOutside = null;   // last control focused outside Discover
  let closeAsked = false;   // the member closed Discover (× or Escape)
  let overlayOpen = false;

  // The same sources Discover itself reads the signed-in profile from.
  const profileId = () => {
    const p = window.currentUserProfile || window.CHProfile?.state?.profile || null;
    return p && p.id != null ? String(p.id) : '';
  };
  const flagListsAnyone = () => window.ExperiencePresentationV033?.allMembers === true
    || (Array.isArray(window.ExperiencePresentationV033?.members) && window.ExperiencePresentationV033.members.length > 0);

  // Nearify branding follows the presentation, for the members its own flag
  // lists ({ members: [...] }); true brands everyone with the presentation.
  function brandedFor(flag, id) {
    if (flag === true) return true;
    return !!id && !!flag && Array.isArray(flag.members) && flag.members.map(String).includes(String(id));
  }

  // Pure, for tests: is the presentation on for this member?
  function isEnabledFor(flag, id) {
    if (!flag || typeof flag !== 'object' || !id) return false;
    if (flag.allMembers === true) return true;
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
    if (root.classList.contains(CLASS)) measureNav();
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

    panel.querySelectorAll('.dsc-listen textarea, textarea[data-dsc-idea]').forEach(area => {
      if (!area.dataset.xpGrow) { area.dataset.xpGrow = '1'; grow(area); }
    });

    compose(panel);
  }

  // ---------------------------------------------------------------- composition
  //
  // Moves are recorded with a placeholder left where the element was, so
  // undo() can put everything back exactly. Discover re-renders whole
  // screens or slots; records for elements it has replaced are dropped.

  let moves = [];
  const openState = new Map(); // disclosure open/closed, by name, this session

  function place(node, parent, before = null) {
    if (!node || !parent) return;
    if (node.parentNode === parent && (before === null || node.nextSibling === before)) return;
    if (!moves.some(m => m.node === node)) {
      const anchor = document.createComment('xp-v033');
      node.before(anchor);
      moves.push({ node, anchor });
    }
    parent.insertBefore(node, before);
  }

  function undoMoves() {
    for (const { node, anchor } of moves.reverse()) if (anchor.isConnected) anchor.replaceWith(node);
    moves = [];
  }

  function created(tag, className, attrs = {}) {
    const el = document.createElement(tag);
    el.className = className;
    el.setAttribute('data-xp', '');
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  }

  // A disclosure owned by the presentation, remembering whether it's open.
  function disclosure(name, label, hint) {
    const details = created('details', `xp-disclose xp-disclose-${name}`);
    details.dataset.xpName = name;
    const summary = document.createElement('summary');
    summary.textContent = label;
    details.append(summary);
    if (hint) { const p = document.createElement('p'); p.className = 'xp-disclose-hint'; p.textContent = hint; details.append(p); }
    details.open = !!openState.get(name);
    details.addEventListener('toggle', () => openState.set(name, details.open));
    return details;
  }

  // Put nodes in this order at the end of parent, only if they aren't
  // already (so it settles: no changes on the next pass).
  function arrange(parent, nodes) {
    const want = nodes.filter(Boolean);
    const have = [...parent.children].filter(child => want.includes(child));
    const tail = [...parent.children].slice(-want.length);
    if (have.length === want.length && want.every((node, i) => tail[i] === node)) return;
    for (const node of want) {
      if (node.parentNode !== parent && node.dataset?.xpName) { parent.append(node); continue; }
      if (!moves.some(m => m.node === node) && node.parentNode) {
        const anchor = document.createComment('xp-v033');
        node.before(anchor);
        moves.push({ node, anchor });
      }
      parent.append(node);
    }
  }

  function within(body, selector) {
    return [...body.children].find(child => child.matches(selector)) || null;
  }

  // Show the first few items; the rest behind one button.
  function limitList(list, keep, noun) {
    if (!list || list.dataset.xpLimited) return;
    const items = [...list.children].filter(li => li.tagName === 'LI');
    if (items.length <= keep + 1) return;
    list.dataset.xpLimited = String(keep);
    list.classList.add('xp-limited');
    const button = created('button', 'xp-more', { type: 'button', 'aria-expanded': 'false' });
    const hidden = items.length - keep;
    const name = `list:${noun}`;
    const label = open => open ? `Show fewer ${noun}` : `Show ${hidden} more ${noun}`;
    const set = open => { list.classList.toggle('xp-open', open); button.setAttribute('aria-expanded', String(open)); button.textContent = label(open); openState.set(name, open); };
    button.addEventListener('click', () => set(button.getAttribute('aria-expanded') !== 'true'));
    list.after(button);
    set(!!openState.get(name));
  }

  // Supporting evidence: the first reason shows, the rest on request.
  function limitWhy(ul) {
    if (!ul || ul.dataset.xpLimited) return;
    const items = [...ul.children];
    if (items.length < 3) return;
    ul.dataset.xpLimited = '1';
    ul.classList.add('xp-limited');
    const button = created('button', 'xp-more xp-more-why', { type: 'button', 'aria-expanded': 'false' });
    const label = open => open ? 'Fewer reasons' : `${items.length - 1} more reasons`;
    button.textContent = label(false);
    button.addEventListener('click', () => {
      const open = button.getAttribute('aria-expanded') !== 'true';
      ul.classList.toggle('xp-open', open);
      button.setAttribute('aria-expanded', String(open));
      button.textContent = label(open);
    });
    ul.after(button);
  }

  // The start of the conversation: the member's words, then who is replying.
  // Settles: once the nodes sit in order right before the heading, nothing
  // moves again.
  function turnHeader(panel, title) {
    const listen = !!panel.querySelector('.dsc-listen');
    const quote = panel.querySelector('.dsc-quote');
    let said = panel.querySelector(':scope > .xp-said');
    let caption = null;
    if (quote) {
      said?.remove(); said = null;
      caption = [...panel.querySelectorAll('p.dsc-note')].find(p => /your words/i.test(p.textContent) && (p.parentNode === panel || p.parentNode?.matches('.dsc-body'))) || null;
    } else if (words && !listen) {
      if (!said || said.textContent !== `“${words}”`) {
        said?.remove();
        said = created('p', 'xp-said');
        said.textContent = `“${words}”`;
      }
    } else { said?.remove(); said = null; }
    let thread = panel.querySelector(':scope > .xp-thread');
    if (listen) { thread?.remove(); thread = null; }
    else if (!thread) { thread = created('p', 'xp-thread'); thread.textContent = 'Innovation Engine'; }
    const want = [quote || said, caption, thread].filter(Boolean);
    let at = title;
    const settled = [...want].reverse().every(node => (at = at.previousElementSibling) === node);
    if (settled) return;
    for (const node of want) {
      if (node.hasAttribute('data-xp')) panel.insertBefore(node, title);
      else place(node, panel, title);
    }
  }

  function composeReflect(body) {
    const ai = within(body, '[data-dsc-ai]');
    const understanding = within(body, '[data-dsc-understanding]');
    const next = within(body, '[data-dsc-next]');
    if (!next) return;
    let refine = within(body, '.xp-disclose-refine');
    if (!refine) refine = disclosure('refine', 'Refine what Discover looks for', 'The words it searches for, related areas, what you’d like to do, what’s in the way and what you bring.');
    // Understanding first, then the one action, then the search details.
    const order = [ai, understanding, next, refine].filter(Boolean);
    const rest = [...body.children].filter(child => !order.includes(child));
    arrange(body, order);
    rest.forEach(node => place(node, refine, null));

    // Gemini's extra search words: behind their own disclosure.
    const section = ai?.querySelector('.dsc-ai:not(.dsc-ai-ask)');
    const chips = section?.querySelector('#dsc-ai-concepts');
    if (section && chips && !section.querySelector('.xp-disclose-gemini')) {
      const box = disclosure('gemini', 'What Gemini will also look for');
      const note = chips.previousElementSibling?.matches('p.dsc-note') ? chips.previousElementSibling : null;
      (note || chips).before(box);
      if (note) place(note, box, null);
      place(chips, box, null);
    }
  }

  function composeStart(body) {
    const hero = within(body, '.dsc-start');
    const sectionOf = id => [...body.children].find(child => child.matches('section') && child.querySelector(`#${id}`)) || null;
    const team = sectionOf('dsc-team-title');
    const gaps = sectionOf('dsc-gaps-title');
    const ways = sectionOf('dsc-ways-title');
    const row = within(body, '.dsc-row');
    if (!hero || !ways) return;
    const way = key => (ways.querySelector(`[data-dsc-way="${key}"]`) || body.querySelector(`[data-dsc-way="${key}"]`));
    // Real things to explore come up, next to the people.
    const explore = [way('organizations'), way('projects'), way('alternative')]
      .filter(node => node && node.querySelector('.dsc-orgs, .dsc-approaches, .dsc-cards'));
    let more = within(body, '.xp-disclose-more');
    if (!more) more = disclosure('more', 'More ways in, and what’s still missing', 'Invite someone found, plan it step by step, and what Innovation Engine couldn’t find.');
    explore.forEach(node => node.classList.add('xp-way-promoted'));
    // Past projects (when present) stay right after the people, as Discover
    // orders them; the project proposal picks stay with "Start it as a
    // project", which refers to "what you tick below".
    const past = within(body, '[data-dsc-external]');
    const proposal = way('proposal');
    arrange(body, [team, past, ...explore, hero, more, row]);
    // One "Start it as a project": the proposal picks ("what you tick
    // below") sit right under it, inside the same section; the second,
    // identical start button is set aside (same action, still in the DOM).
    if (proposal) {
      proposal.classList.add('xp-way-promoted');
      if (proposal.parentNode !== hero) place(proposal, hero, null);
      proposal.querySelectorAll('[data-dsc-start-project]').forEach(btn => {
        if (!btn.hasAttribute('data-xp-duplicate')) { btn.setAttribute('data-xp-duplicate', ''); btn.hidden = true; }
      });
    }
    if (gaps) place(gaps, more, null);
    if (ways) place(ways, more, null);
    // Keep "what's missing" before the other ways in.
    if (gaps && ways && gaps.nextElementSibling !== ways) more.insertBefore(gaps, ways);
  }

  function composeReframe(body) {
    const gapsList = body.querySelector('ul.dsc-gaps');
    const gaps = gapsList?.closest('section');
    if (gaps && gaps.parentNode === body) {
      let more = within(body, '.xp-disclose-missing');
      if (!more) {
        more = disclosure('missing', 'What’s still missing');
        gaps.before(more);
      }
      place(gaps, more, null);
    }
  }

  function compose(panel) {
    // Moving a focused element blurs it: keep focus where Discover put it.
    const focused = panel.contains(document.activeElement) ? document.activeElement : null;
    try { composeScreen(panel); } finally {
      if (focused && focused.isConnected && document.activeElement !== focused) focused.focus({ preventScroll: true });
    }
  }

  function promoteHeadings(body) {
    body.querySelectorAll(':scope > .xp-way-promoted > .dsc-h3').forEach(h => { if (!h.hasAttribute('aria-level')) { h.setAttribute('aria-level', '2'); h.dataset.xpLevel = ''; } });
  }

  // The member's words, read with the heading Discover focuses.
  function describeTitle(panel, title) {
    const words = panel.querySelector(':scope > .dsc-quote, :scope > .xp-said');
    if (!words) return;
    if (!words.id) { words.id = 'xp-said-words'; words.dataset.xpId = ''; }
    if (title.getAttribute('aria-describedby') !== words.id) { title.setAttribute('aria-describedby', words.id); title.dataset.xpDescribed = ''; }
  }

  function composeScreen(panel) {
    const title = panel.querySelector('#dsc-title');
    const body = panel.querySelector('.dsc-body');
    if (!title) return;
    turnHeader(panel, title);
    describeTitle(panel, title);
    if (!body) return;
    if (panel.querySelector('.dsc-quote') && within(body, '[data-dsc-next]')) composeReflect(body);
    else if (body.querySelector('.dsc-start')) composeStart(body);
    else if (body.querySelector('.dsc-approaches, .dsc-hero')) composeReframe(body);
    // Secondary people, organizations and results: a few, then the rest.
    // Who could help stays whole: Discover's "Invite" opens any member's row.
    body.querySelectorAll('ul.dsc-orgs').forEach(list => { if (!list.querySelector('.dsc-past')) limitList(list, 2, 'organizations'); });
    body.querySelectorAll('section:not(.dsc-hero) > div > ul.dsc-cards, section:not(.dsc-hero) > ul.dsc-cards').forEach(list => limitList(list, 4, 'results'));
    body.querySelectorAll('ul.dsc-why').forEach(limitWhy);
    promoteHeadings(body);
    moves = moves.filter(m => m.anchor.isConnected || m.node.isConnected);
  }

  // ---------------------------------------------------------------- the rest of the app

  // community id -> { url, until } ('' = no photo allowed). Viewer-specific:
  // cleared on stop(), and signed URLs expire, so entries carry a deadline.
  const photoCache = new Map();
  let photoQuery = null;
  let photoGen = 0;          // a reply that arrives after stop() is dropped
  let photoRetryAt = 0;      // after a failed read, wait before asking again
  const SIGNED_TTL = 3600;   // seconds, as refreshProfilePhotoUrl asks for
  const fresh = id => { const e = photoCache.get(id); return !!e && e.until > Date.now(); };

  // Photos for the people rows on screen, under the app's own photo policy
  // (window.shouldHideProfilePhoto / profilePhotoUrl): only members who opted
  // in with recorded consent, yourself, or an admin. Otherwise initials.
  // Private avatars are signed only for those members, never for anyone the
  // policy hides.
  async function loadPhotos(ids) {
    const want = ids.filter(id => id && !fresh(id)).slice(0, 200);
    if (!want.length || photoQuery || Date.now() < photoRetryAt || !window.supabase?.from
      || typeof window.profilePhotoUrl !== 'function' || typeof window.shouldHideProfilePhoto !== 'function') return;
    const gen = photoGen;
    try {
      photoQuery = window.supabase.from('community')
        .select('id, user_id, image_url, photo_visible, photo_consent_at, avatar_storage_path')
        .in('id', want);
      const { data, error } = await photoQuery;
      if (gen !== photoGen) return;
      if (error) { photoRetryAt = Date.now() + 60000; return; }
      const allowed = (data || []).filter(person => !window.shouldHideProfilePhoto(person));
      // Six at a time (an admin may be allowed every photo).
      for (let i = 0; i < allowed.length && gen === photoGen; i += 6) {
        await Promise.all(allowed.slice(i, i + 6).map(person => Promise.resolve(window.refreshProfilePhotoUrl?.(person, SIGNED_TTL)).catch(() => {})));
      }
      if (gen !== photoGen) return;
      const until = Date.now() + (SIGNED_TTL - 300) * 1000;
      want.forEach(id => photoCache.set(id, { url: '', until }));
      for (const person of allowed) photoCache.set(person.id, { url: window.profilePhotoUrl(person) || '', until });
    } catch (_) {
      photoRetryAt = Date.now() + 60000; // initials stay
    } finally {
      if (gen === photoGen) photoQuery = null;
    }
    if (gen === photoGen) schedule();
  }

  function initialsFor(name) {
    // From the words that start with a letter ("Dana (fixture)" → "DF", not "D(").
    const words = String(name).split(/\s+/).map(w => w.replace(/^[^\p{L}]+/u, '')).filter(Boolean);
    return (words.length ? words.slice(0, 2).map(w => w[0]).join('') : (window.profileInitials?.({ name }) || '?')).toUpperCase();
  }

  function avatarFor(row, name, id) {
    let avatar = row.querySelector(':scope > .xp-avatar');
    if (!avatar) {
      avatar = created('span', 'xp-avatar', { 'aria-hidden': 'true' });
      avatar.textContent = initialsFor(name);
      row.prepend(avatar);
    }
    const url = photoCache.get(id)?.url;
    const img = avatar.querySelector('img');
    if (img && img.dataset.src !== url) { img.remove(); avatar.textContent = initialsFor(name); }
    if (url && !avatar.querySelector('img')) {
      const photo = document.createElement('img');
      photo.alt = ''; photo.loading = 'lazy'; photo.decoding = 'async'; photo.referrerPolicy = 'no-referrer';
      photo.dataset.src = url;
      // A dead or expired URL: remember there's no photo (so it isn't
      // retried on the next change), and put the initials back.
      photo.addEventListener('error', () => {
        const entry = photoCache.get(id);
        if (entry?.url === url) photoCache.set(id, { url: '', until: entry.until });
        photo.remove();
        if (avatar.isConnected && !avatar.querySelector('img')) avatar.textContent = initialsFor(name);
      });
      photo.src = url;
      avatar.textContent = '';
      avatar.append(photo);
    }
  }

  function enhanceExplore() {
    const list = document.getElementById('udc-resource-list');
    if (!list) return;
    const activeTab = document.querySelector('#udc-resource-tabs .udc-resource-tab.active, #udc-resource-tabs [aria-selected="true"]');
    const tab = activeTab?.dataset.resource || (/people/i.test(activeTab?.id || '') ? 'people' : '');
    const people = !activeTab || tab === 'people' || /people/i.test(activeTab.id || activeTab.textContent);
    const kind = people && list.querySelector('.udc-resource-show-btn[aria-label^="View profile"]') ? 'people' : (ART_TABS[tab] ? tab : 'other');
    if (list.dataset.xpKind !== kind) list.dataset.xpKind = kind;
    if (kind !== 'people') { enhanceExploreArt(list, tab); return; }
    const ids = [];
    const shown = !!list.getClientRects().length;
    list.querySelectorAll('.udc-resource-item[data-id]').forEach(row => {
      const id = row.dataset.id;
      const name = row.querySelector('.udc-resource-name')?.textContent.trim() || '';
      ids.push(id);
      avatarFor(row, name, id);
      // Relationship: a mark plus words, never colour alone.
      const meta = row.querySelector('.udc-resource-meta');
      // The list's own words, exactly (skills text can contain "request" or "connected").
      const said = (meta?.textContent || '').trim();
      const rel = row.classList.contains('pending') || /^(Connection request|pending request)$/i.test(said) ? 'pending'
        : /^(Connected|Direct connection)$/.test(said) ? 'connected' : '';
      if (meta && rel && meta.dataset.rel !== rel) { meta.dataset.rel = rel; meta.classList.add('xp-rel'); }
    });
    if (shown) loadPhotos(ids);
  }

  // You: the person first, then what they bring and look for, their
  // network, and the account (connected apps, settings, sign out) last.
  function enhanceYou() {
    const top = document.querySelector('#profile-modal .ch-profile-top');
    if (!top) return;
    const pick = sel => top.querySelector(`:scope > ${sel}`);
    const header = pick('.ch-profile-header');
    const edit = pick('.ch-profile-edit-action');
    const rightNow = pick('.ch-right-now-card');
    const cards = pick('.ch-profile-cards');
    const network = pick('.ch-your-network');
    const apps = pick('.ch-network-experiences-card');
    const actions = pick('.ch-profile-actions');
    let label = pick('.xp-account-label');
    if (!label && (apps || actions)) { label = created('h2', 'xp-account-label'); label.textContent = 'Account'; top.append(label); }
    const known = [header, edit, rightNow, cards, network, label, apps, actions];
    const others = [...top.children].filter(el => !known.includes(el));
    arrange(top, [header, edit, rightNow, cards, ...others, network, label, apps, actions]);
  }

  // ---------------------------------------------------------------- editorial (0.3.4)
  // Image-led presentation after the Experience Lab: a hero photograph on
  // Home, three ways in, and photographs on project, organization,
  // opportunity and past-project cards. Every photo is illustrative stock
  // photography from window.EditorialPhotos and is labelled as such; member
  // photos (Explore people) stay the members' own, under their consent.
  function artFor(photo, className = 'xp-art', { eager = false, forRecord = false } = {}) {
    const figure = created('figure', className);
    // Decorative: the caption stays visible but isn't read before every card.
    if (className.includes('xp-hero-art') === false) figure.setAttribute('aria-hidden', 'true');
    figure.dataset.xpPhoto = photo.id;
    const img = document.createElement('img');
    img.alt = '';
    img.decoding = 'async';
    img.loading = eager ? 'eager' : 'lazy';
    img.src = window.EditorialPhotos.url(photo);
    img.addEventListener('error', () => { img.remove(); figure.classList.add('xp-art-missing'); });
    const caption = document.createElement('figcaption');
    caption.className = 'xp-art-label';
    caption.textContent = window.EditorialPhotos.label(photo, { forRecord });
    const credit = document.createElement('span');
    credit.className = 'xp-art-credit';
    credit.textContent = ` · ${window.EditorialPhotos.credit(photo)}`;
    caption.append(credit);
    figure.append(img, caption);
    return figure;
  }

  // Explore on a tab, through the dashboard's own API, with focus moved to
  // that tab so keyboard users land where they went.
  function openExplore(tab) {
    window.AppNav?.go?.('explore');
    let tries = 0;
    const pickTab = () => {
      if (!observer) return;
      const button = document.querySelector(`#udc-resource-tabs [data-resource="${tab}"]`);
      const api = window.CommandDashboard?.selectResourceTab;
      if (button && (api || button.getClientRects().length)) {
        if (api) api(tab); else if (button.getAttribute('aria-selected') !== 'true') button.click();
        requestAnimationFrame(() => button.focus());
        return;
      }
      if (++tries < 30) setTimeout(pickTab, 100);
    };
    pickTab();
  }

  const WAYS = [
    { photo: 'workshop-laptops', title: 'Start with an idea', text: 'Say what you’d like to change. Discover turns it into a first step and the people who could help.', action: 'Start here', run: () => { const input = document.getElementById('home-idea-input'); input?.scrollIntoView({ block: 'center' }); input?.focus(); } },
    { photo: 'hands-seedlings', title: 'Build on what came before', text: 'Projects members are working on now, and what earlier CharlestonHacks teams built.', action: 'Explore projects', run: () => openExplore('projects') },
    { photo: 'planting-together', title: 'Meet people who care too', text: 'People in the community: what they bring, and what they’re looking for.', action: 'Explore people', run: () => openExplore('people') },
  ];

  function enhanceHome() {
    const goal = document.querySelector('.home-view [data-home="goal"]');
    if (!goal || !goal.querySelector('#home-idea-title') || !window.EditorialPhotos) return;
    const branded = root.classList.contains(BRAND_CLASS);
    let eyebrow = goal.querySelector(':scope > .xp-eyebrow');
    if (!eyebrow || eyebrow.classList.contains('xp-nearify') !== branded) {
      const prior = eyebrow;
      eyebrow = created('p', branded ? 'xp-eyebrow xp-nearify' : 'xp-eyebrow');
      if (branded) {
        const name = document.createElement('span');
        name.className = 'xp-nearify-name';
        name.textContent = 'Nearify';
        eyebrow.append(name, 'Stewarded by CharlestonHacks, a nonprofit. Powered by Innovation Engine.');
      } else {
        eyebrow.textContent = 'CharlestonHacks · Innovation Engine';
      }
      if (prior) prior.replaceWith(eyebrow); else goal.prepend(eyebrow);
    }
    if (!goal.querySelector(':scope > .xp-hero-art')) {
      // Last in the section: on phones it follows the composer's results and
      // settings, so search results are never pushed below a photograph.
      goal.append(artFor(window.EditorialPhotos.pick('home'), 'xp-art xp-hero-art', { eager: true }));
    }
    goal.classList.add('xp-hero');
    if (!goal.parentElement.querySelector(':scope > .xp-ways')) {
      const section = created('section', 'xp-ways', { 'aria-labelledby': 'xp-ways-title' });
      const heading = document.createElement('h2');
      heading.id = 'xp-ways-title';
      heading.className = 'xp-ways-title';
      heading.textContent = 'Possibility begins here.';
      const grid = document.createElement('div');
      grid.className = 'xp-ways-grid';
      for (const way of WAYS) {
        const photo = window.EditorialPhotos.PHOTOS.find(p => p.id === way.photo) || window.EditorialPhotos.pick('start');
        const tile = document.createElement('article');
        tile.className = 'xp-tile';
        const copy = document.createElement('div');
        copy.className = 'xp-tile-copy';
        const h3 = document.createElement('h3'); h3.textContent = way.title;
        const p = document.createElement('p'); p.textContent = way.text;
        const button = document.createElement('button'); button.type = 'button'; button.className = 'xp-tile-action'; button.textContent = way.action;
        const arrow = document.createElement('span'); arrow.setAttribute('aria-hidden', 'true'); arrow.textContent = ' ↗'; button.append(arrow);
        button.addEventListener('click', way.run);
        copy.append(h3, p, button);
        tile.append(artFor(photo), copy);
        grid.append(tile);
      }
      section.append(heading, grid);
      // After the member's own attention and next steps, before "Already
      // working on something?": discovery never pushes actionable items down.
      const more = goal.parentElement.querySelector(':scope > .home-more');
      if (more) more.before(section); else goal.parentElement.append(section);
    }
    // Home may render "Already working on something?" after the ways in were
    // added (the presentation is on from first load): keep them before it.
    const ways = goal.parentElement.querySelector(':scope > .xp-ways');
    const moreNow = goal.parentElement.querySelector(':scope > .home-more');
    if (ways && moreNow && ways.nextElementSibling !== moreNow) moreNow.before(ways);
  }

  const ART_TABS = { projects: 'projects', organizations: 'organizations', opportunities: 'opportunities' };
  function enhanceExploreArt(list, tab) {
    const topic = ART_TABS[tab];
    // A list the app reuses for another tab keeps no photographs from before.
    if (!topic) { list.querySelectorAll('.udc-resource-item > .xp-art').forEach(el => el.remove()); return; }
    if (!window.EditorialPhotos) return;
    list.querySelectorAll('.udc-resource-item[data-id]').forEach((row, index) => {
      if (row.querySelector(':scope > .xp-art')) return;
      const kind = { projects: 'project', organizations: 'organization', opportunities: 'opportunity' }[tab];
      row.prepend(artFor(window.EditorialPhotos.pick(topic, row.dataset.id, index, { forRecord: true }), 'xp-art', { forRecord: kind }));
    });
  }

  function enhancePastProjects() {
    if (!window.EditorialPhotos) return;
    document.querySelectorAll('.dsc-overlay .dsc-past').forEach((item, index) => {
      if (item.querySelector(':scope > .xp-art')) return;
      const title = item.querySelector('strong')?.textContent || '';
      item.prepend(artFor(window.EditorialPhotos.pick('history', title, index, { forRecord: true }), 'xp-art', { forRecord: 'project' }));
      item.closest('.dsc-orgs')?.classList.add('xp-past-grid');
    });
  }

  let navShown = null;
  function enhanceApp() {
    moves = moves.filter(m => m.anchor.isConnected || m.node.isConnected);
    // Re-measure when the navigation appears or disappears (not on every change).
    const nav = document.getElementById('app-nav');
    const shown = !!nav && !nav.hidden && !!nav.getClientRects().length;
    if (shown !== navShown) { navShown = shown; measureNav(); }
    enhanceExplore();
    enhanceYou();
    enhanceHome();
    enhancePastProjects();
  }

  function measureNav() {
    const nav = document.getElementById('app-nav');
    const r = nav?.getBoundingClientRect();
    const w = r && r.height > r.width ? Math.round(r.width) : 0;
    root.style.setProperty('--xp-desktop-nav-w', `${w}px`);
  }

  function enhanceAll() {
    enhanceDiscover();
    if (!root.classList.contains(CLASS) || !observer) return;
    try { enhanceApp(); } catch (_) { /* presentation only: never break the page */ }
  }

  function schedule() {
    if (!root.classList.contains(CLASS) || !observer || frame) return;
    frame = requestAnimationFrame(enhanceAll);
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
    document.dispatchEvent(new CustomEvent('experience-presentation-change', { detail: { on: true } }));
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
    undoMoves();
    document.querySelectorAll('[data-xp]').forEach(el => el.remove());
    document.querySelectorAll('[data-xp-duplicate]').forEach(el => { el.hidden = false; el.removeAttribute('data-xp-duplicate'); });
    document.querySelectorAll('[data-xp-kind]').forEach(el => el.removeAttribute('data-xp-kind'));
    document.querySelectorAll('.xp-rel').forEach(el => { el.classList.remove('xp-rel'); delete el.dataset.rel; });
    root.style.removeProperty('--xp-desktop-nav-w');
    photoGen += 1; photoQuery = null; photoRetryAt = 0; photoCache.clear(); navShown = null;
    queueMicrotask(() => document.dispatchEvent(new CustomEvent('experience-presentation-change', { detail: { on: false } })));
    document.querySelectorAll('[data-xp-limited]').forEach(el => { el.classList.remove('xp-limited', 'xp-open'); delete el.dataset.xpLimited; });
    document.querySelectorAll('.xp-way-promoted').forEach(el => el.classList.remove('xp-way-promoted'));
    document.querySelectorAll('[data-xp-level]').forEach(el => { el.removeAttribute('aria-level'); delete el.dataset.xpLevel; });
    document.querySelectorAll('[data-xp-described]').forEach(el => { el.removeAttribute('aria-describedby'); delete el.dataset.xpDescribed; });
    document.querySelectorAll('[data-xp-id]').forEach(el => { el.removeAttribute('id'); delete el.dataset.xpId; });
    openState.clear();
    document.querySelectorAll('.xp-symbol').forEach(el => el.remove());
    document.querySelectorAll('[data-xp-symbol]').forEach(el => el.removeAttribute('data-xp-symbol'));
    document.querySelectorAll('textarea[data-xp-grow]').forEach(el => { el.style.height = ''; if (!el.getAttribute('style')) el.removeAttribute('style'); delete el.dataset.xpGrow; });
    document.querySelectorAll('.xp-said, .xp-thread').forEach(el => el.remove());
    document.querySelectorAll('.xp-hero').forEach(el => el.classList.remove('xp-hero'));
    document.querySelectorAll('.xp-past-grid').forEach(el => el.classList.remove('xp-past-grid'));
    words = '';
    lastOutside = null;
    overlayOpen = false;
    closeAsked = false;
  }

  function applyBranding(on) {
    if (root.classList.contains(BRAND_CLASS) === on) return;
    root.classList.toggle(BRAND_CLASS, on);
    if (on) {
      originalTitle = document.title;
      document.title = 'Nearify | CharlestonHacks';
    } else {
      document.title = originalTitle;
      originalTitle = null;
    }
    schedule();
  }

  function apply() {
    const on = isEnabledFor(window.ExperiencePresentationV033, profileId());
    const was = root.classList.contains(CLASS);
    root.classList.toggle(CLASS, on);
    applyBranding(on && brandedFor(window.NearifyBranding, profileId()));
    if (on) start(); else if (was || observer) stop();
    return on;
  }

  // Why it is or isn't on, without revealing any identifier.
  function status() {
    const sheet = [...document.styleSheets].some(sheet => /experience-v033\.css/.test(sheet.href || ''));
    return {
      version: VERSION,
      on: root.classList.contains(CLASS),
      signedIn: !!profileId(),
      listed: isEnabledFor(window.ExperiencePresentationV033, profileId()),
      flagListsAnyone: flagListsAnyone(),
      stylesheetLoaded: sheet,
    };
  }

  const VERSION = '0.3.4';
  window.ExperiencePresentation = Object.freeze({ apply, status, isEnabledFor, keyboardInset, symbolFor, version: VERSION });

  // Re-check whenever the signed-in state may have changed. Cheap: a flag
  // lookup. Nothing runs at all while the flag lists no one.
  const recheck = () => {
    if (!flagListsAnyone() && !root.classList.contains(CLASS)) return;
    const on = isEnabledFor(window.ExperiencePresentationV033, profileId());
    const branded = on && brandedFor(window.NearifyBranding, profileId());
    if (root.classList.contains(CLASS) !== on || root.classList.contains(BRAND_CLASS) !== branded) apply();
  };
  window.addEventListener('profile-loaded', () => setTimeout(apply, 0));
  window.addEventListener('user-logged-out', () => { applyBranding(false); root.classList.remove(CLASS); stop(); watch(); });
  window.addEventListener('pageshow', recheck);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') recheck(); });
  // Before Discover or any other screen opens, and while a restored session
  // finishes loading (profile-loaded may already have fired, or be swallowed).
  document.addEventListener('pointerdown', recheck, true);
  document.addEventListener('keydown', recheck, true);
  document.addEventListener('focusin', recheck, true);
  // A short watch after load and after a sign-out, while a session may be
  // restored without any further event. Stops once on, or after a minute.
  let poll = 0;
  const watch = () => {
    clearInterval(poll);
    if (!flagListsAnyone()) return;
    let ticks = 0;
    poll = setInterval(() => { recheck(); if (++ticks >= 40 || root.classList.contains(CLASS)) clearInterval(poll); }, 1500);
  };
  watch();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', apply);
  else apply();
}());
