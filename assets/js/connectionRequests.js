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
export async function refreshPendingCount() {
  try {
    const received = await getPendingRequestsReceived();
    const count = received.length;
    
    if (notificationBadge) {
      notificationBadge.textContent = count;
      notificationBadge.classList.toggle('hidden', count === 0);
    }
    
    // Also update any other badges
    const badges = document.querySelectorAll('.pending-count-badge');
    badges.forEach(badge => {
      badge.textContent = count;
      badge.classList.toggle('hidden', count === 0);
    });
    
    return count;
  } catch (err) {
    console.warn('Could not refresh pending count:', err);
    return 0;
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
  if (!container) return 0;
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

  container.innerHTML = '<div class="crp-loading"><i class="fas fa-spinner fa-spin"></i> Loading...</div>';
  
  try {
    const requests = await getPendingRequestsReceived();
    const notes = await (window.ConnectionNotes?.notesFor(requests.map(r => r.id)) ?? new Map());
    
    if (requests.length === 0) {
      container.innerHTML = '<div class="crp-empty">No pending requests</div>';
      return 0;
    }
    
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
          await afterChange();
        } catch (err) {
          notify(err.message, 'error');
          await loadReceivedRequests(target);
        }
      });
    });
    
    return requests.length;
  } catch (err) {
    console.error('Error loading received requests:', err);
    container.innerHTML = '<div class="crp-error">Error loading requests</div>';
    return 0;
  }
}

// Inbox draws the same list in place (inbox-replies.js). Resolves to how
// many requests are waiting.
window.ConnectionRequestsInline = { render: (container) => loadReceivedRequests(container) };

// Load sent requests
async function loadSentRequests() {
  const container = document.getElementById('crp-sent');
  if (!container) return;
  
  container.innerHTML = '<div class="crp-loading"><i class="fas fa-spinner fa-spin"></i> Loading...</div>';
  
  try {
    const requests = await getPendingRequestsSent();
    const notes = await (window.ConnectionNotes?.notesFor(requests.map(r => r.id)) ?? new Map());
    
    if (requests.length === 0) {
      container.innerHTML = '<div class="crp-empty">No pending requests</div>';
      return;
    }
    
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
          await loadSentRequests();
        } catch (err) {
          showPanelNotification(err.message, 'error');
          await loadSentRequests();
        }
      });
    });
    
  } catch (err) {
    console.error('Error loading sent requests:', err);
    container.innerHTML = '<div class="crp-error">Error loading requests</div>';
  }
}

// Load connected users
async function loadConnectedUsers() {
  const container = document.getElementById('crp-connected');
  if (!container) return;
  
  container.innerHTML = '<div class="crp-loading"><i class="fas fa-spinner fa-spin"></i> Loading...</div>';
  
  try {
    const connections = await getAcceptedConnections();
    
    if (connections.length === 0) {
      container.innerHTML = '<div class="crp-empty">No connections yet</div>';
      return;
    }
    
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
          await loadConnectedUsers();
        } catch (err) {
          showPanelNotification(err.message, 'error');
          await loadConnectedUsers();
        }
      });
    });
    
  } catch (err) {
    console.error('Error loading connections:', err);
    container.innerHTML = '<div class="crp-error">Error loading connections</div>';
  }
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
