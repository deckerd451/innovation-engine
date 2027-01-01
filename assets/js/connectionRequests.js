// connectionRequests.js - Pending connection requests panel
// Features: view received/sent requests, accept/decline, notifications

import {
  getPendingRequestsReceived,
  getPendingRequestsSent,
  getAcceptedConnections,
  acceptConnectionRequest,
  declineConnectionRequest,
  cancelConnectionRequest,
  removeConnection,
  formatTimeAgo
} from './connections.js';

let supabase = null;
let panelElement = null;
let notificationBadge = null;

// connections.js's action functions (accept/decline/cancel/remove) resolve
// to a { success, error } result rather than rejecting on a handled failure
// (RLS denial, stale/already-actioned row, missing profile, etc.) — a try/
// catch around the call alone never sees those. This reads the result the
// same way node-panel.js and unified-notification-system.js already do.
function connectionActionErrorMessage(result, fallback) {
  const error = result?.error;
  return (typeof error === 'string' ? error : error?.message) || fallback;
}

// Everything a member can write (names, emails, reasons, prompts) and every
// value from the database goes through esc() before it reaches innerHTML.
function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

// The avatar, photo or initials. A photo that fails to load is hidden; no
// markup is built from the member's name inside an attribute.
function avatarMarkup(user) {
  const url = window.profilePhotoUrl?.(user);
  return url
    ? `<img src="${esc(url)}" alt="${esc(user.name)}" onerror="this.hidden=true">`
    : `<div class="crp-avatar-fallback">${esc(getInitials(user.name))}</div>`;
}

function collaborationContextMarkup(req) {
  if (req.context_type !== 'collaboration_concierge') return '';
  const reason = String(req.context_reason || 'You have a useful point of overlap.');
  const prompt = String(req.context_prompt || 'Compare what you are building and trade one useful resource.');
  return `<div class="crp-collab-context"><strong>Collaboration invitation</strong><span>${esc(reason)}</span><span>${esc(prompt)}</span></div>`;
}

function collaborationCompletionMarkup(conn) {
  if (conn.context_type !== 'collaboration_concierge') return '';
  const schedule = String(conn.context_schedule || 'a time that works for both of you').replace('_', ' ');
  if (conn.context_status === 'accepted') {
    return `<div class="crp-collab-followup"><span>15-minute collaboration: ${esc(schedule)}</span><button class="crp-collab-complete" data-id="${esc(conn.id)}" type="button">Mark complete</button></div>`;
  }
  if (conn.context_status === 'completed' && !conn.context_outcome) {
    return `<div class="crp-collab-checkin" data-id="${esc(conn.id)}"><span>How did it go?</span><button class="crp-collab-outcome" data-outcome="next_step" type="button">We found a next step</button><button class="crp-collab-outcome" data-outcome="useful_connection" type="button">Useful connection</button><button class="crp-collab-outcome" data-outcome="not_yet" type="button">Not yet</button></div>`;
  }
  if (conn.context_status === 'completed') return `<div class="crp-collab-followup"><span>Collaboration complete · ${esc(String(conn.context_outcome).replace('_', ' '))}</span></div>`;
  return '';
}

// --- Lists that survive a failed read ---------------------------------------
// Received, Sent and Connected each remember what was last loaded, and for
// whom. A failed read keeps that list on screen (or, with nothing loaded yet,
// says so) and offers Try again; it is never shown as "No pending requests".
// A read that finishes after a newer one, or after the account changed, is
// dropped.
const lastLoaded = new Map();      // list name -> { memberId, rows, extra }
const latestRead = new WeakMap();  // container -> number of its newest read
const answeredAt = new Map();      // connection id -> reads started before it was answered
let reads = 0;

const signedInMemberId = () => window.currentUserProfile?.id || null;

function keptList(name) {
  const kept = lastLoaded.get(name);
  return kept && kept.memberId === signedInMemberId() ? kept : null;
}

// An answered request leaves the remembered list at once, so a failed
// re-read (or one already under way) never brings it back.
function forgetAnswered(name, id) {
  answeredAt.set(String(id), reads);
  const kept = lastLoaded.get(name);
  if (kept) kept.rows = kept.rows.filter(row => String(row.id) !== String(id));
}

function showReadFailure(container, hasRows, what, retry) {
  const note = document.createElement('div');
  note.className = 'crp-read-failed';
  note.setAttribute('role', 'alert');
  const text = document.createElement('span');
  text.textContent = hasRows
    ? `Couldn't refresh your ${what}. Showing the last ones loaded.`
    : `Couldn't load your ${what}.`;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'crp-retry';
  button.textContent = 'Try again';
  button.setAttribute('aria-label', `Try again to load your ${what}`);
  button.addEventListener('click', async () => {
    if (button.getAttribute('aria-disabled') === 'true') return;
    button.setAttribute('aria-disabled', 'true');
    button.textContent = 'Trying…';
    const result = await retry();
    // The button is gone: keep keyboard focus where the member was.
    if (!result || (document.activeElement && document.activeElement !== document.body)) return;
    (container.querySelector('.crp-retry') || container).focus();
  });
  note.append(text, button);
  container.prepend(note);
}

// Resolves to { count, failed }, or null when the read was dropped.
async function loadList({ name, container, what, empty, read, draw, retry }) {
  const memberId = signedInMemberId();
  const mine = ++reads;
  latestRead.set(container, mine);
  const dropped = () => {
    if (latestRead.get(container) !== mine) return true;
    if (signedInMemberId() === memberId) return false;
    container.replaceChildren(); // the previous member's, never the new one's
    container.removeAttribute('aria-busy');
    return true;
  };
  const show = (list) => {
    if (list.rows.length) draw(list);
    else container.innerHTML = `<div class="crp-empty">${empty}</div>`;
  };

  container.tabIndex = -1;
  container.setAttribute('aria-busy', 'true');
  // Keep a list (or a failure's Try again) that is on screen while it is
  // read again; only a first load shows the spinner.
  const kept = keptList(name);
  const onScreen = container.dataset.listMember === String(memberId)
    && container.querySelector('.crp-item, .crp-read-failed');
  if (!onScreen) {
    if (kept?.rows.length) show(kept);
    else container.innerHTML = '<div class="crp-loading"><i class="fas fa-spinner fa-spin"></i> Loading...</div>';
  }
  container.dataset.listMember = String(memberId);

  try {
    const loaded = await read();
    if (dropped()) return null;
    const rows = loaded.rows.filter(row => !(answeredAt.get(String(row.id)) >= mine));
    const list = { memberId, rows, extra: loaded.extra };
    lastLoaded.set(name, list);
    show(list);
    container.removeAttribute('aria-busy');
    return { count: rows.length, failed: false };
  } catch (err) {
    if (dropped()) return null;
    console.error(`Error loading ${what}:`, err);
    const list = keptList(name);
    if (list?.rows.length) show(list);
    else container.replaceChildren();
    showReadFailure(container, !!list?.rows.length, what, retry);
    container.removeAttribute('aria-busy');
    return { count: list?.rows.length || 0, failed: true };
  }
}

// Pending requests with their notes. A note that can't be read only leaves
// the note out; the request is still shown.
async function withNotes(readRequests) {
  const rows = await readRequests();
  let notes = new Map();
  try { notes = await window.ConnectionNotes?.notesFor(rows.map(r => r.id)) ?? notes; } catch (err) {
    console.warn('Connection notes are unavailable:', err);
  }
  return { rows, extra: notes };
}

// Signing out, or another account signing in, forgets the lists that aren't
// this member's and clears them from the screen; reads under way are dropped.
function clearListsExceptFor(memberId) {
  lastLoaded.forEach((list, name) => { if (!memberId || list.memberId !== memberId) lastLoaded.delete(name); });
  document.querySelectorAll('[data-list-member]').forEach(container => {
    if (memberId && container.dataset.listMember === String(memberId)) return;
    latestRead.set(container, ++reads);
    container.replaceChildren();
    container.removeAttribute('aria-busy');
    delete container.dataset.listMember;
  });
}
window.addEventListener('profile-loaded', () => {
  clearListsExceptFor(signedInMemberId());
  // Another account on the same page: count its requests, not the last one's.
  if (supabase && countedFor !== signedInMemberId()) refreshPendingCount();
});
window.addEventListener('user-logged-out', () => {
  clearListsExceptFor(null);
  countedFor = null;
  countRead += 1;
  showPendingCount(0);
});

async function connectionWasAccepted(connectionId) {
  try {
    const { data } = await supabase.from('connections').select('status').eq('id', connectionId).maybeSingle();
    return data?.status === 'accepted';
  } catch (_) {
    return false;
  }
}

// Initialize the connection requests module
export async function initConnectionRequests(supabaseClient) {
  supabase = supabaseClient;
  
  createRequestsPanel();
  createNotificationBadge();
  await refreshPendingCount();
  
  console.log('%c✓ Connection Requests module initialized', 'color: #0f0');
}

// Create the floating notification badge
function createNotificationBadge() {
  // Add badge to connections button if it exists
  const connectionsTab = document.querySelector('[data-tab="connections"]');
  if (connectionsTab) {
    notificationBadge = document.createElement('span');
    notificationBadge.className = 'connection-badge hidden';
    notificationBadge.textContent = '0';
    connectionsTab.appendChild(notificationBadge);
  }
}

// Update pending count badge
let countedFor = null; // the member the badges count for
let countRead = 0;

function showPendingCount(count) {
  [notificationBadge, ...document.querySelectorAll('.pending-count-badge')].forEach(badge => {
    if (!badge) return;
    badge.textContent = count;
    badge.classList.toggle('hidden', count === 0);
  });
}

// A failed read keeps the last count for the same member; it is not zero.
export async function refreshPendingCount() {
  const memberId = signedInMemberId();
  const mine = ++countRead;
  if (countedFor !== memberId) { countedFor = memberId; showPendingCount(0); }
  try {
    const count = (await getPendingRequestsReceived()).length;
    if (mine !== countRead || signedInMemberId() !== memberId) return 0;
    showPendingCount(count);
    return count;
  } catch (err) {
    console.warn('Could not refresh pending count:', err);
    return keptList('received')?.rows.length || 0;
  }
}

// Create the requests panel
function createRequestsPanel() {
  // Check if panel already exists
  if (document.getElementById('connection-requests-panel')) return;
  
  panelElement = document.createElement('div');
  panelElement.id = 'connection-requests-panel';
  panelElement.className = 'connection-requests-panel hidden';
  
  panelElement.innerHTML = `
    <div class="crp-header">
      <h3><i class="fas fa-user-friends"></i> Connections</h3>
      <button type="button" class="crp-close" aria-label="Close connections" onclick="toggleConnectionsPanel()">
        <i class="fas fa-times" aria-hidden="true"></i>
      </button>
    </div>
    <div class="crp-tabs">
      <button class="crp-tab active" data-tab="received">
        Received <span class="pending-count-badge hidden">0</span>
      </button>
      <button class="crp-tab" data-tab="sent">Sent</button>
      <button class="crp-tab" data-tab="connected">Connected</button>
    </div>
    <div class="crp-content">
      <div id="crp-received" class="crp-section active"></div>
      <div id="crp-sent" class="crp-section"></div>
      <div id="crp-connected" class="crp-section"></div>
    </div>
  `;
  
  document.body.appendChild(panelElement);
  
  // Setup tab switching
  panelElement.querySelectorAll('.crp-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      panelElement.querySelectorAll('.crp-tab').forEach(t => t.classList.remove('active'));
      panelElement.querySelectorAll('.crp-section').forEach(s => s.classList.remove('active'));
      
      tab.classList.add('active');
      document.getElementById(`crp-${tab.dataset.tab}`).classList.add('active');
    });
  });
}

// Toggle panel visibility
// Focus goes back to the control that opened the panel when it closes.
let openedFrom = null;

function closeConnectionsPanel() {
  if (!panelElement || panelElement.classList.contains('hidden')) return;
  panelElement.classList.add('hidden');
  const back = openedFrom;
  openedFrom = null;
  if (back?.isConnected && panelElement.contains(document.activeElement)) back.focus?.();
}
window.closeConnectionsPanel = closeConnectionsPanel;

window.toggleConnectionsPanel = async function() {
  if (!panelElement) return;

  const isHidden = panelElement.classList.contains('hidden');

  if (isHidden) {
    openedFrom = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panelElement.classList.remove('hidden');
    panelElement.querySelector('.crp-close')?.focus?.();
    await loadAllSections();
  } else {
    closeConnectionsPanel();
  }
};

// The panel belongs to where it was opened: Escape, going to another
// destination, or signing out closes it, so it never sits over other screens.
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && panelElement && !panelElement.classList.contains('hidden')) {
    event.stopPropagation();
    closeConnectionsPanel();
  }
}, true);
window.addEventListener('app-destination-changed', closeConnectionsPanel);
window.addEventListener('user-logged-out', closeConnectionsPanel);

// Load all sections
async function loadAllSections() {
  await Promise.all([
    loadReceivedRequests(),
    loadSentRequests(),
    loadConnectedUsers()
  ]);
}

// Load received requests
// The received requests, in the panel's Received tab or (inline) in Inbox,
// where they are answered in place. Inline, a change also refreshes Waiting
// on you and is announced in the list's own status line.
async function loadReceivedRequests(target = null) {
  const container = target || document.getElementById('crp-received');
  if (!container) return { count: 0, failed: false };
  const inline = !!target;
  const notify = inline
    ? (message) => { const line = container.closest('.inbox-requests')?.querySelector('.inbox-requests-status'); if (line) line.textContent = message; }
    : showPanelNotification;
  const afterChange = async () => {
    if (inline) {
      await loadReceivedRequests(target);
      // Waiting on you (and its Inbox count) reads Home's attention data:
      // re-read it, not only the network reflection.
      await window.HomeView?.refreshAttention?.();
      await window.StartDailyDigest?.renderNetworkReflection?.(window.currentUserProfile || null);
    } else {
      await loadAllSections();
    }
    await refreshPendingCount();
  };

  const draw = ({ rows: requests, extra: notes }) => {
    container.innerHTML = requests.map(req => {
      const user = req.community || {};
      return `
        <div class="crp-item" data-id="${esc(req.id)}">
          <div class="crp-item-avatar">
            ${avatarMarkup(user)}
          </div>
          <div class="crp-item-info">
            <div class="crp-item-name">${esc(user.name || 'Unknown')}</div>
            <div class="crp-item-meta">${formatTimeAgo(req.created_at)}</div>
            ${collaborationContextMarkup(req)}
            ${window.ConnectionNotes?.html(notes.get(String(req.id)), { mine: false, name: String(user.name || '').split(/\s+/)[0] }) || ''}
          </div>
          <div class="crp-item-actions">
            <button type="button" class="crp-accept" data-id="${esc(req.id)}" title="Accept" aria-label="Accept ${esc(user.name || 'this request')}">
              <i class="fas fa-check" aria-hidden="true"></i><span class="crp-btn-text">Accept</span>
            </button>
            <button type="button" class="crp-decline" data-id="${esc(req.id)}" title="Decline" aria-label="Decline ${esc(user.name || 'this request')}">
              <i class="fas fa-times" aria-hidden="true"></i><span class="crp-btn-text">Decline</span>
            </button>
          </div>
        </div>
      `;
    }).join('');
    
    // Attach listeners
    container.querySelectorAll('.crp-accept').forEach(btn => {
      btn.addEventListener('click', async () => {
        try {
          btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';
          const result = await acceptConnectionRequest(btn.dataset.id);
          if (!result?.success) throw new Error(connectionActionErrorMessage(result, 'Failed to accept connection request.'));
          notify('Connection accepted!', 'success');
          forgetAnswered('received', btn.dataset.id);
          await afterChange();
        } catch (err) {
          notify(err.message, 'error');
          await loadReceivedRequests(target);
        }
        // The request this button answers (`req` was never defined here, so
        // an accepted collaboration invitation never reached the concierge).
        const req = requests.find(item => String(item.id) === String(btn.dataset.id));
        if (req?.context_type === 'collaboration_concierge' && await connectionWasAccepted(req.id)) {
          await window.CollaborationConcierge?.accept?.(req.id);
        }
      });
    });

    container.querySelectorAll('.crp-decline').forEach(btn => {
      btn.addEventListener('click', async () => {
        try {
          btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';
          const result = await declineConnectionRequest(btn.dataset.id);
          if (!result?.success) throw new Error(connectionActionErrorMessage(result, 'Failed to decline connection request.'));
          notify('Request declined.', 'info');
          forgetAnswered('received', btn.dataset.id);
          await afterChange();
        } catch (err) {
          notify(err.message, 'error');
          await loadReceivedRequests(target);
        }
      });
    });
  };

  return loadList({
    name: 'received',
    container,
    what: 'connection requests',
    empty: 'No pending requests',
    read: () => withNotes(getPendingRequestsReceived),
    draw,
    retry: () => loadReceivedRequests(target)
  });
}

// Inbox draws the same list in place (inbox-replies.js). Resolves to
// { count, failed }, or null when a newer read or another account replaced it.
window.ConnectionRequestsInline = { render: (container) => loadReceivedRequests(container) };

// Load sent requests
async function loadSentRequests() {
  const container = document.getElementById('crp-sent');
  if (!container) return;
  
  const draw = ({ rows: requests, extra: notes }) => {
    container.innerHTML = requests.map(req => {
      const user = req.community || {};
      return `
        <div class="crp-item" data-id="${esc(req.id)}">
          <div class="crp-item-avatar">
            ${avatarMarkup(user)}
          </div>
          <div class="crp-item-info">
            <div class="crp-item-name">${esc(user.name || 'Unknown')}</div>
            <div class="crp-item-meta">Sent ${formatTimeAgo(req.created_at)}</div>
            ${collaborationContextMarkup(req)}
            ${window.ConnectionNotes?.html(notes.get(String(req.id)), { mine: true }) || ''}
          </div>
          <div class="crp-item-actions">
            <button type="button" class="crp-cancel" data-id="${esc(req.id)}" title="Cancel request" aria-label="Cancel request to ${esc(user.name || 'this member')}">
              <i class="fas fa-times" aria-hidden="true"></i> Cancel
            </button>
          </div>
        </div>
      `;
    }).join('');
    
    // Attach cancel listeners
    container.querySelectorAll('.crp-cancel').forEach(btn => {
      btn.addEventListener('click', async () => {
        try {
          btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';
          const result = await cancelConnectionRequest(btn.dataset.id);
          if (!result?.success) throw new Error(connectionActionErrorMessage(result, 'Failed to cancel connection request.'));
          showPanelNotification('Request cancelled.', 'info');
          forgetAnswered('sent', btn.dataset.id);
          await loadSentRequests();
        } catch (err) {
          showPanelNotification(err.message, 'error');
          await loadSentRequests();
        }
      });
    });
  };

  return loadList({
    name: 'sent',
    container,
    what: 'sent requests',
    empty: 'No pending requests',
    read: () => withNotes(getPendingRequestsSent),
    draw,
    retry: () => loadSentRequests()
  });
}

// Load connected users
async function loadConnectedUsers() {
  const container = document.getElementById('crp-connected');
  if (!container) return;
  
  const draw = ({ rows: connections }) => {
    container.innerHTML = connections.map(conn => {
      const user = conn.community || {};
      return `
        <div class="crp-item connected" data-id="${esc(conn.id)}">
          <div class="crp-item-avatar">
            ${avatarMarkup(user)}
          </div>
          <div class="crp-item-info">
            <div class="crp-item-name">${esc(user.name || 'Unknown')}</div>
            <div class="crp-item-email">${esc(user.email || '')}</div>
            ${collaborationContextMarkup(conn)}
            ${collaborationCompletionMarkup(conn)}
          </div>
          <div class="crp-item-actions">
            <button type="button" class="crp-remove" data-id="${esc(conn.id)}" title="Remove connection" aria-label="Remove connection with ${esc(user.name || 'this member')}">
              <i class="fas fa-user-minus" aria-hidden="true"></i>
            </button>
          </div>
        </div>
      `;
    }).join('');
    
    // Attach remove listeners
    container.querySelectorAll('.crp-collab-complete').forEach(btn => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        const result = await window.CollaborationConcierge?.respond?.(btn.dataset.id, 'completed');
        if (result?.success) {
          showPanelNotification('Nice work — collaboration completed.', 'success');
          await loadConnectedUsers();
        } else {
          btn.disabled = false;
          showPanelNotification('Could not save completion yet.', 'error');
        }
      });
    });
    container.querySelectorAll('.crp-collab-outcome').forEach(btn => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        const result = await window.CollaborationConcierge?.recordOutcome?.(btn.closest('.crp-collab-checkin')?.dataset.id, btn.dataset.outcome);
        if (result?.success) {
          btn.closest('.crp-collab-checkin').innerHTML = '<span>Saved — thank you for closing the loop.</span>';
        } else {
          btn.disabled = false;
          showPanelNotification('Could not save the outcome yet.', 'error');
        }
      });
    });

    // Attach remove listeners
    container.querySelectorAll('.crp-remove').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!confirm('Remove this connection?')) return;
        
        try {
          btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';
          const result = await removeConnection(btn.dataset.id);
          if (!result?.success) throw new Error(connectionActionErrorMessage(result, 'Failed to remove connection.'));
          showPanelNotification('Connection removed.', 'info');
          forgetAnswered('connected', btn.dataset.id);
          await loadConnectedUsers();
        } catch (err) {
          showPanelNotification(err.message, 'error');
          await loadConnectedUsers();
        }
      });
    });
  };

  return loadList({
    name: 'connected',
    container,
    what: 'connections',
    empty: 'No connections yet',
    read: async () => ({ rows: await getAcceptedConnections() }),
    draw,
    retry: () => loadConnectedUsers()
  });
}

// Helper functions
function getInitials(name) {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
  }
  return parts[0].charAt(0).toUpperCase();
}

function showPanelNotification(message, type = 'info') {
  const existing = document.querySelector('.crp-notification');
  if (existing) existing.remove();
  
  const notif = document.createElement('div');
  notif.className = `crp-notification ${type}`;
  notif.textContent = message;
  
  panelElement?.appendChild(notif);
  setTimeout(() => notif.remove(), 2500);
}

// Export
export default {
  initConnectionRequests,
  refreshPendingCount,
  toggleConnectionsPanel: window.toggleConnectionsPanel
};

// Auto-initialize on profile load
window.addEventListener('profile-loaded', async () => {
  if (!supabase && window.supabase) {
    await initConnectionRequests(window.supabase);
  }
}, { once: true });
