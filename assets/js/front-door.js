// The front door, one step at a time: the sign-in screen asks Home's
// question; the sign-in buttons appear after Discover is pressed, or from
// "Already a member? Sign in". A visitor can type their idea before
// signing in. The idea is kept in this tab only (sessionStorage, so it
// survives a GitHub or Google sign-in in the same tab and is gone when the tab
// closes), and once they are signed in it goes into Home's question and opens
// Discover, as if they had typed it there. Nothing is sent anywhere before
// sign-in.
(function (root) {
  'use strict';

  const KEY = 'ie-front-door-idea';
  const MAX_AGE = 2 * 3600 * 1000;

  function pending() {
    try {
      const value = JSON.parse(sessionStorage.getItem(KEY) || 'null');
      if (!value?.text || typeof value.text !== 'string' || !(Date.now() - value.at < MAX_AGE)) { forget(); return null; }
      return value.text;
    } catch (_) { return null; }
  }
  function forget() { try { sessionStorage.removeItem(KEY); } catch (_) {} }

  const LABELS = {
    idea: 'Sign in or join to see who can help with it.',
    member: 'Sign in or join.',
    claim: 'Sign in or join to claim your project.',
  };
  // Shows the sign-in buttons (once asked for) and moves focus to them.
  function showSignIn(reason = 'member', { focus = true } = {}) {
    const group = document.getElementById('ie-door-signin');
    const member = document.getElementById('ie-door-member');
    if (!group) return;
    const label = document.getElementById('ie-door-signin-label');
    if (label) label.textContent = LABELS[reason] || LABELS.member;
    group.hidden = false;
    if (member) { member.setAttribute('aria-expanded', 'true'); member.hidden = true; }
    if (focus) document.getElementById('github-login')?.focus();
  }
  function hideSignIn() {
    const group = document.getElementById('ie-door-signin');
    const member = document.getElementById('ie-door-member');
    if (group) group.hidden = true;
    if (member) { member.hidden = !!root.__CH_PORTAL_AUTH_HANDOFF__; member.setAttribute('aria-expanded', 'false'); }
  }

  function bind() {
    const form = document.getElementById('ie-door-idea');
    const input = document.getElementById('ie-door-idea-input');
    const note = document.getElementById('ie-door-idea-note');
    if (!form || !input || form.dataset.bound) return;
    form.dataset.bound = '1';
    // Signing in through the Member Portal has no buttons here (auth.js).
    if (root.__CH_PORTAL_AUTH_HANDOFF__) document.getElementById('ie-door-member')?.setAttribute('hidden', '');
    document.getElementById('ie-door-member')?.addEventListener('click', () => showSignIn('member'));
    const kept = pending();
    if (kept && !input.value) { input.value = kept; showSignIn('idea', { focus: false }); }
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const text = input.value.trim();
      if (!text) {
        note.textContent = 'Type what you’d like to change, create or make possible.';
        input.focus();
        return;
      }
      try { sessionStorage.setItem(KEY, JSON.stringify({ text: text.slice(0, 500), at: Date.now() })); } catch (_) { /* storage unavailable */ }
      note.textContent = 'Kept. Sign in, and we’ll look for people and ways to start on it.';
      showSignIn('idea');
    });
  }

  // The sign-in screen's box and note are cleared once the idea is used, and
  // on sign-out, so the next person at this screen never sees it.
  function clearDoor() {
    const input = document.getElementById('ie-door-idea-input');
    const note = document.getElementById('ie-door-idea-note');
    if (input) input.value = '';
    if (note) note.textContent = '';
    hideSignIn();
  }

  // Signed in: show the idea in Home's question and open Discover with it.
  // Discover is opened directly, not through Home's form: Home reads ideas
  // that start with "Find …" or "Search for …" as a search, and a front-door
  // idea is always meant for Discover.
  let opening = false;
  async function open() {
    const text = pending();
    if (!text || opening || !root.currentUserProfile?.id) return;
    opening = true;
    try {
      root.AppNav?.go?.('home');
      for (let i = 0; i < 40 && typeof root.Discover?.open !== 'function'; i++) await new Promise(r => setTimeout(r, 100));
      if (typeof root.Discover?.open !== 'function' || !root.currentUserProfile?.id) return;
      forget();
      clearDoor();
      const input = document.querySelector('#home-idea-input');
      if (input) input.value = text;
      root.Discover.open(text);
    } finally {
      opening = false;
    }
  }

  // The name a signed-in member sees at Home (the presentation's Nearify
  // branding, a class on <html>) is remembered on this device for the next
  // sign-in screen (index.html reads it before the page paints).
  // Nearify is remembered as soon as Home shows it. "Not Nearify" is
  // remembered only once a member has been signed in a moment with no
  // Nearify branding, never while signing out (the branding is removed then,
  // which says nothing about who the member was).
  // The return link is shown only for a validated Clubhouse-origin session.
  // It lives outside the login panel, so it remains available after sign-in.
  function setupOriginReturn() {
    const link = document.getElementById('ie-clubhouse-return');
    if (!link) return;
    let fromClubhouse = false;
    try { fromClubhouse = sessionStorage.getItem('ie-origin-return') === 'clubhouse'; } catch (_) {}
    link.hidden = !fromClubhouse;
    if (fromClubhouse && !link.dataset.bound) {
      link.dataset.bound = '1';
      link.addEventListener('click', () => {
        try { sessionStorage.removeItem('ie-origin-return'); } catch (_) {}
      });
    }
  }

  const BRAND_KEY = 'ie-front-door-brand';
  const nearifyShown = () => document.documentElement.classList.contains('xp-nearify-branding');
  function remember(value) {
    try { localStorage.setItem(BRAND_KEY, value); } catch (_) { /* storage unavailable */ }
    document.documentElement.classList.toggle('ie-door-nearify', value === 'nearify');
  }
  let signingOut = false;
  let signedInSince = 0;
  // Checked when a member loads and then every 2 s while signed in, so a
  // late or missed event cannot leave the name unremembered.
  function rememberBrand() {
    const member = root.currentUserProfile?.id;
    if (!member || signingOut) { signedInSince = 0; return; }
    if (!signedInSince) signedInSince = Date.now();
    if (nearifyShown()) { remember('nearify'); return; }
    if (Date.now() - signedInSince >= 3000) remember('ie');
  }
  setInterval(rememberBrand, 2000);
  if (typeof MutationObserver === 'function') {
    new MutationObserver(() => { if (nearifyShown()) rememberBrand(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  }

  root.addEventListener('profile-loaded', () => { signingOut = false; rememberBrand(); open(); });
  root.addEventListener('user-logged-out', () => { signingOut = true; signedInSince = 0; forget(); clearDoor(); });
  // A member may already be signed in by the time this script runs.
  const start = () => { setupOriginReturn(); bind(); rememberBrand(); open(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  root.FrontDoor = { open, pending, showSignIn };
})(typeof window !== 'undefined' ? window : globalThis);
