// Explore on phones: what's suggested for you and what's new in the community.
//
// On desktop, Explore's side rail (the Next steps panel) shows a suggested
// move and recent activity; phones have no rail, so they never saw either.
// This puts the community part of it above Explore's tabs on phones only:
//   - Suggested for you: up to two projects or opportunities the Daily Brief
//     picked for this member, each with the brief's own reason.
//   - New in the community: up to two of the newest open projects the
//     member isn't on, with what they're about (at most four rows in all, so
//     the tabs stay close).
// What's waiting on you (Inbox) and your own activity (Home) are not repeated.
// Everything comes from StartDailyDigest.homeSuggestions(), the same brief
// data the rail reads; nothing new is fetched. Text is set with textContent.
(function () {
  'use strict';
  if (window.ExploreSuggested) return;

  const PHONE = () => window.innerWidth < 1024;
  let slot = null;
  // Closed until the member opens it from the heading line, so the tabs and
  // the first person still fit on the first screen; once opened it stays open
  // for the visit.
  let opened = false;

  function ensureSlot() {
    const tabs = document.getElementById('udc-resource-tabs');
    if (!tabs) return null;
    if (slot?.isConnected) return slot;
    slot = document.createElement('section');
    slot.id = 'explore-suggested';
    slot.className = 'explore-suggested';
    slot.setAttribute('aria-labelledby', 'explore-suggested-title');
    slot.hidden = true;
    tabs.before(slot);
    return slot;
  }

  function row(kind, title, detail, open) {
    const li = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'explore-suggested-row';
    const k = document.createElement('span');
    k.className = 'explore-suggested-kind';
    k.textContent = kind;
    const t = document.createElement('strong');
    t.textContent = title;
    button.append(k, t);
    if (detail) {
      const d = document.createElement('span');
      d.className = 'explore-suggested-detail';
      d.textContent = detail;
      button.append(d);
    }
    button.addEventListener('click', open);
    li.append(button);
    return li;
  }

  const openItem = (id, type, name) => () => window.openNodePanel?.({ id, type, name });

  function group(titleText, id, rows) {
    const wrap = document.createElement('div');
    wrap.className = 'explore-suggested-group';
    const h = document.createElement('h2');
    h.className = 'explore-suggested-title';
    if (id) h.id = id;
    h.textContent = titleText;
    const ul = document.createElement('ul');
    ul.className = 'explore-suggested-list';
    ul.append(...rows);
    wrap.append(h, ul);
    return wrap;
  }

  // The opener sits on the Explore heading's line, so the tabs and the first
  // person keep their place on the first screen.
  let opener = null;
  function ensureOpener() {
    const row = document.querySelector('#cd-explore .cd-section-toggle-row');
    if (!row) return null;
    if (opener?.isConnected) return opener;
    opener = document.createElement('button');
    opener.type = 'button';
    opener.className = 'explore-suggested-opener';
    opener.setAttribute('aria-controls', 'explore-suggested');
    opener.setAttribute('aria-expanded', 'false');
    opener.hidden = true;
    opener.addEventListener('click', () => {
      opened = !opened;
      render();
      if (opened) slot?.querySelector('.explore-suggested-row')?.focus({ preventScroll: true });
    });
    row.append(opener);
    return opener;
  }

  function render() {
    const el = ensureSlot();
    const button = ensureOpener();
    if (!el) return;
    const onExplore = document.body.dataset.destination === 'explore';
    const suggestions = window.StartDailyDigest?.homeSuggestions?.() || null;
    const off = () => { el.hidden = true; el.replaceChildren(); if (button) button.hidden = true; };
    if (!PHONE() || !onExplore || !window.currentUserProfile?.id || suggestions?.status !== 'ready') { off(); return; }
    const picked = (suggestions.joinIn || []).slice(0, 2);
    const pickedIds = new Set(picked.filter(item => item.type === 'project').map(item => String(item.entityId)));
    const fresh = (suggestions.community?.projects || []).filter(p => !pickedIds.has(String(p.id))).slice(0, 2);
    const count = picked.length + fresh.length;
    if (!count) { off(); return; }
    if (button) {
      button.hidden = false;
      button.textContent = `${picked.length ? 'Suggested' : 'New'} · ${count}`;
      // Its name is what it shows (voice control users say it); open or
      // closed is aria-expanded.
      button.setAttribute('aria-expanded', String(opened));
    }
    const groups = [];
    if (picked.length) {
      groups.push(group('Suggested for you', 'explore-suggested-title', picked.map(item => row(
        item.type === 'project' ? 'Project' : 'Opportunity', item.name, item.reason || '', openItem(item.entityId, item.type, item.name)))));
    }
    if (fresh.length) {
      groups.push(group('New in the community', picked.length ? '' : 'explore-suggested-title', fresh.map(project => row(
        'Project', project.title,
        [project.about, project.needs?.length ? `Needs ${project.needs.slice(0, 2).join(', ')}` : ''].filter(Boolean).join(' · '),
        openItem(project.id, 'project', project.title)))));
    }
    el.replaceChildren(...groups);
    el.hidden = !opened;
  }

  const later = () => window.requestAnimationFrame ? window.requestAnimationFrame(render) : setTimeout(render, 0);
  ['app-destination-changed', 'daily-brief-updated', 'profile-loaded', 'resize'].forEach(type => window.addEventListener(type, later));
  window.addEventListener('user-logged-out', () => { opened = false; if (slot) { slot.hidden = true; slot.replaceChildren(); } if (opener) opener.hidden = true; });

  window.ExploreSuggested = { render };
})();
