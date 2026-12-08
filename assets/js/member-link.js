// Opens a member's profile from a link (index.html#member=<id>), for example
// "View profile" on an organization's team. index.html keeps the id in this
// tab (so it survives sign-in) and takes it out of the address bar. Once
// signed in, the member is looked up under the normal rules: a hidden or
// disabled member, or one that doesn't exist, simply doesn't open, and the
// visitor is told the profile isn't available. The id is used once.
(function (root) {
  'use strict';

  const KEY = 'ie-member-link';
  const MAX_AGE = 2 * 3600 * 1000;
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

  function take() {
    try {
      const value = JSON.parse(sessionStorage.getItem(KEY) || 'null');
      sessionStorage.removeItem(KEY);
      return value && UUID.test(value.id) && Date.now() - value.at < MAX_AGE ? value.id : null;
    } catch (_) { return null; }
  }
  const has = () => { try { return !!sessionStorage.getItem(KEY); } catch (_) { return false; } };

  function say(text) {
    if (typeof root.showNotification === 'function') { root.showNotification(text, 'info'); return; }
    const note = document.createElement('p');
    note.className = 'member-link-note';
    note.setAttribute('role', 'status');
    note.textContent = text;
    Object.assign(note.style, { position: 'fixed', left: '50%', bottom: '6rem', transform: 'translateX(-50%)', zIndex: 10000, margin: 0,
      padding: '.75rem 1rem', borderRadius: '12px', background: '#1b1b1b', color: '#fafafa', border: '1px solid #4a4a4a', maxWidth: '90vw' });
    document.body.append(note);
    setTimeout(() => note.remove(), 6000);
  }

  let opening = false;
  async function open() {
    if (opening || !has() || !root.currentUserProfile?.id || !root.supabase?.from) return;
    opening = true;
    try {
      const id = take();
      if (!id) return;
      // The normal row rules decide: hidden members are not returned.
      const { data, error } = await root.supabase.from('community').select('id, is_disabled').eq('id', id).maybeSingle();
      if (error || !data || data.is_disabled === true) { say('That profile isn’t available.'); return; }
      for (let i = 0; i < 40 && typeof root.openNodePanel !== 'function'; i++) await new Promise(r => setTimeout(r, 100));
      if (typeof root.openNodePanel !== 'function') return;
      root.openNodePanel({ id, type: 'person' });
    } finally {
      opening = false;
    }
  }

  root.addEventListener('profile-loaded', () => { open(); });
  const start = () => { open(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  root.MemberLink = { open };
})(typeof window !== 'undefined' ? window : globalThis);
