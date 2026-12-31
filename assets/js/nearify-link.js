// ================================================================
// NEARIFY ACCOUNT LINK — status display
// ================================================================
// Identity linking is initiated from the Nearify app: Nearify opens
// a native OAuth handshake against this project (same Google/GitHub
// providers) and calls link_nearify_account() directly with a real,
// user-scoped Innovation Engine session. This web app never
// initiates or receives that flow — there is no "Connect Nearify"
// redirect here. This module only surfaces the resulting link
// status on the profile, and lets a user unlink from this side too.
//
// Identity (nearify_identity_map — "who is this person in Nearify")
// and authorization (community_experience_authorizations — "may that
// identity's community context be used") are separate, independently
// revocable concerns. getAuthorizationStatus()/reconfirmAuthorization()
// surface the latter; getLinkedStatus()/unlinkAccount() the former.
//
// Exports (also available on window.NearifyLink):
//   getLinkedStatus()         — { linked, nearifyUserId, linkedAt } from Supabase
//   getCachedStatus()         — synchronous cached read for immediate render
//   unlinkAccount()           — remove the link (and revoke authorization)
//   getAuthorizationStatus()  — { status: authorized|needs_reconfirmation|revoked|none }
//   reconfirmAuthorization()  — { success, error? } — the one-tap "Continue" action
// ================================================================

const CACHE_KEY = 'nearify_link_cache';

function _getSupabase() {
  return window.supabase || null;
}

export async function getLinkedStatus() {
  const supabase = _getSupabase();
  if (!supabase) return { linked: false };

  const { data, error } = await supabase.rpc('get_nearify_link_status');
  if (error) {
    console.warn('[NearifyLink] Status check failed:', error.message);
    return { linked: false };
  }

  const result = typeof data === 'string' ? JSON.parse(data) : data;

  if (result?.linked) {
    localStorage.setItem(CACHE_KEY, JSON.stringify({
      linked: true,
      nearifyUserId: result.nearify_user_id,
      linkedAt: result.linked_at,
    }));
  } else {
    localStorage.removeItem(CACHE_KEY);
  }

  return {
    linked: !!result?.linked,
    nearifyUserId: result?.nearify_user_id || null,
    linkedAt: result?.linked_at || null,
  };
}

// Returns cached status synchronously — used for immediate profile render
export function getCachedStatus() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? JSON.parse(raw) : { linked: false };
  } catch {
    return { linked: false };
  }
}

export async function unlinkAccount() {
  const supabase = _getSupabase();
  if (!supabase) return { success: false, error: 'Supabase not initialized' };

  // unlink_nearify_account now requires the caller to name which Nearify
  // identity it believes is currently linked, and refuses to mutate
  // anything if that doesn't match what's actually on file (see
  // nearify_identity_integrity_hardening.sql) — fetch the authoritative
  // current mapping first rather than trusting a possibly-stale cache.
  const current = await getLinkedStatus();
  if (!current.linked || !current.nearifyUserId) {
    return { success: false, error: 'No linked Nearify account found' };
  }

  const { data, error } = await supabase.rpc('unlink_nearify_account', {
    p_expected_nearify_user_id: current.nearifyUserId,
  });
  if (error) {
    console.error('[NearifyLink] Unlink error:', error.message);
    return { success: false, error: error.message };
  }

  localStorage.removeItem(CACHE_KEY);
  window.dispatchEvent(new CustomEvent('nearify-unlinked'));

  return { success: true };
}

export async function getAuthorizationStatus() {
  const supabase = _getSupabase();
  if (!supabase) return { status: 'none' };

  const { data, error } = await supabase.rpc('get_nearify_authorization_status');
  if (error) {
    console.warn('[NearifyLink] Authorization status check failed:', error.message);
    return { status: 'none' };
  }

  const result = typeof data === 'string' ? JSON.parse(data) : data;
  return { status: result?.status || 'none' };
}

export async function reconfirmAuthorization() {
  const supabase = _getSupabase();
  if (!supabase) return { success: false, error: 'Supabase not initialized' };

  const { data, error } = await supabase.rpc('reconfirm_nearify_authorization');
  if (error) {
    console.error('[NearifyLink] Reconfirm error:', error.message);
    return { success: false, error: error.message };
  }

  const result = typeof data === 'string' ? JSON.parse(data) : data;
  return result?.success
    ? { success: true }
    : { success: false, error: result?.error || 'Unknown error' };
}

// The member's three Nearify choices (20261207d), separate from linking:
//   sharePresence  share my Nearify activity with Innovation Engine
//   useContext     use my Innovation Engine profile to help me in Nearify
//   discoverable   let Nearify show me to other members
// Returns null when the server cannot answer (for example before the
// migration is applied), so callers keep the single-switch layout.
function _permissions(result) {
  if (!result?.success) return null;
  return {
    status: result.status || 'none',
    sharePresence: !!result.share_presence,
    useContext: !!result.use_context,
    discoverable: !!result.discoverable,
    shareRelationshipContext: !!result.share_relationship_context,
    choicesConfirmed: !!result.choices_confirmed,
  };
}

export async function getPermissions() {
  const supabase = _getSupabase();
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('get_nearify_permissions');
  if (error) {
    console.warn('[NearifyLink] Permissions check failed:', error.message);
    return null;
  }
  return _permissions(typeof data === 'string' ? JSON.parse(data) : data);
}

export async function setPermissions({ sharePresence, useContext, discoverable, shareRelationshipContext } = {}) {
  const supabase = _getSupabase();
  if (!supabase) return { success: false, error: 'Supabase not initialized' };
  const { data, error } = await supabase.rpc('set_nearify_permissions', {
    p_share_presence: typeof sharePresence === 'boolean' ? sharePresence : null,
    p_use_context: typeof useContext === 'boolean' ? useContext : null,
    p_discoverable: typeof discoverable === 'boolean' ? discoverable : null,
    p_share_relationship_context: typeof shareRelationshipContext === 'boolean' ? shareRelationshipContext : null,
  });
  if (error) {
    console.error('[NearifyLink] Saving choices failed:', error.message);
    return { success: false, error: error.message };
  }
  const result = typeof data === 'string' ? JSON.parse(data) : data;
  const permissions = _permissions(result);
  return permissions ? { success: true, permissions } : { success: false, error: result?.error || 'Unknown error' };
}

window.NearifyLink = {
  getLinkedStatus,
  getCachedStatus,
  unlinkAccount,
  getAuthorizationStatus,
  reconfirmAuthorization,
  getPermissions,
  setPermissions,
};

export default window.NearifyLink;
