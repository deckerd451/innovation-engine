// Inbox holds everything that needs a reply, in one place:
//   - Connection requests: listed under Waiting on you and answered in place
//     (Accept, Decline, with the sender's note), instead of a pop-up panel.
//     Shown only when someone is waiting, or when the list couldn't be read
//     (it says so and offers Try again). Same list and handlers as the panel
//     (connectionRequests.js), so escaping and collaboration invitations
//     behave the same.
//   - People you met at events: one row that opens the "People you met"
//     section (nearify-events-panel.js, which used to be on the Network
//     page). Shown only when the member has met someone at an event; same
//     data, consent and Connect rules as before.
// Both are rebuilt each time Inbox opens.
(function () {
  'use strict';
  if (window.InboxReplies) return;

  let metOpen = false;
  // Signing out (or a newer render) invalidates a render still loading, so a
  // previous member's lists are never put back.
  let generation = 0;

  function content() {
    return document.querySelector('#messages-modal .modal-content');
  }

  // In the block above the conversations (home-view.js puts Waiting on you
  // first in it, on the same event), after Waiting on you, in this order.
  function topBlock() {
    const root = content();
    const list = document.getElementById('messages-container');
    if (!root || !list) return null;
    let top = root.querySelector(':scope > .inbox-top');
    if (!top) {
      top = document.createElement('div');
      top.className = 'inbox-top';
      list.before(top);
    }
    return top;
  }

  function place(...slots) {
    const top = topBlock();
    if (!top) return;
    const waiting = top.querySelector(':scope > .inbox-waiting');
    if (waiting) top.prepend(waiting);
    top.append(...slots);
  }

  function requestsSlot() {
    let slot = content()?.querySelector('.inbox-top > .inbox-requests');
    if (slot) return slot;
    slot = document.createElement('section');
    slot.className = 'inbox-requests';
    slot.id = 'inbox-requests';
    slot.hidden = true;
    slot.setAttribute('aria-labelledby', 'inbox-requests-title');
    slot.innerHTML = '<h2 class="inbox-requests-title" id="inbox-requests-title" tabindex="-1">Connection requests</h2>'
      + '<p class="inbox-requests-status" role="status" aria-live="polite"></p>'
      + '<div class="inbox-requests-list"></div>';
    return slot;
  }

  function metSlot() {
    let slot = content()?.querySelector('.inbox-top > .inbox-met');
    if (slot) return slot;
    slot = document.createElement('details');
    slot.className = 'inbox-met';
    slot.hidden = true;
    const summary = document.createElement('summary');
    summary.className = 'inbox-met-summary';
    summary.textContent = 'People you met at events';
    const body = document.createElement('div');
    body.className = 'inbox-met-body';
    slot.append(summary, body);
    slot.addEventListener('toggle', () => { metOpen = slot.open; });
    return slot;
  }

  async function renderRequests(slot) {
    const list = slot.querySelector('.inbox-requests-list');
    if (!window.ConnectionRequestsInline?.render) { slot.hidden = true; return 0; }
    const result = await window.ConnectionRequestsInline.render(list);
    if (!result) return 0; // dropped: a newer read decides what is shown
    // A failed read stays visible, with its message and Try again.
    slot.hidden = !result.count && !result.failed;
    return result.count;
  }

  async function renderMet(slot) {
    if (!window.NearifyEventsPanel?.mount) {
      try { await import('./nearify-events-panel.js?v=met-once-20261027'); } catch (error) {
        console.warn('[InboxReplies] People you met is unavailable:', error);
      }
    }
    const body = slot.querySelector('.inbox-met-body');
    if (!window.NearifyEventsPanel?.mount || !body) { slot.hidden = true; return; }
    await window.NearifyEventsPanel.mount(body);
    const people = body.querySelectorAll('.ch-nearify-peer-list > *').length;
    slot.hidden = !people;
    slot.open = metOpen;
    slot.querySelector('summary').textContent = `People you met at events · ${people}`;
  }

  async function render() {
    const memberId = window.currentUserProfile?.id;
    if (document.body.dataset.destination !== 'inbox' || !memberId) return;
    const mine = ++generation;
    const requests = requestsSlot();
    const met = metSlot();
    place(requests, met);
    await Promise.all([renderRequests(requests), renderMet(met)]);
    if (mine !== generation || window.currentUserProfile?.id !== memberId) {
      // Another member (or nobody): these lists are not theirs. A newer
      // render for the same member reuses the same slots and finishes them.
      if (window.currentUserProfile?.id !== memberId) { requests.remove(); met.remove(); }
      return;
    }
    // Waiting on you may have arrived after these; keep the order.
    place(requests, met);
  }

  // "See who" (Waiting on you) goes to the list, in Inbox.
  async function openRequests() {
    if (document.body.dataset.destination !== 'inbox') window.AppNav?.go?.('inbox');
    await render();
    const slot = content()?.querySelector('.inbox-top > .inbox-requests');
    if (slot && !slot.hidden) {
      slot.scrollIntoView({ block: 'start' });
      slot.querySelector('.inbox-requests-title')?.focus({ preventScroll: true });
    }
  }

  window.addEventListener('app-destination-changed', (event) => {
    if (event.detail?.destination === 'inbox') setTimeout(render, 0);
  });
  window.addEventListener('user-logged-out', () => {
    metOpen = false;
    generation += 1;
    content()?.querySelectorAll('.inbox-top > .inbox-requests, .inbox-top > .inbox-met').forEach(el => el.remove());
  });

  window.InboxReplies = { render, openRequests };
})();
