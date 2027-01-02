/**
 * ================================================================
 * DAILY INTELLIGENCE ENGINE  (assets/js/intelligence/daily-brief-engine.js)
 * ================================================================
 * Canonical location for the engine module used by start-daily-digest.js.
 * Imports explainability and journeyStore from same-directory shims which
 * in turn re-export from the root-level implementations.
 * ================================================================
 * ORIGINAL HEADER:
 * ================================================================
 * DAILY INTELLIGENCE ENGINE
 * ================================================================
 *
 * ARCHITECTURE LAYERS
 * -------------------
 * 1. Sensing / Data Fetch
 *    fetchUserProfileByAuthId() + fetchCoreGraph()
 *    Pull all required tables in parallel via window.supabase.
 *    Results are held in a lightweight "snapshot" object for the
 *    duration of one brief generation call — no global state.
 *
 * 2. Intelligence / Scoring
 *    Four deterministic scoring functions operate on the snapshot:
 *      momentumScore  — how much is this entity moving right now?
 *      alignmentScore — how well does it match the user profile?
 *      proximityScore — how close is the user to this entity in
 *                       the membership/social graph?
 *      scarcityScore  — is this early/underexposed but rising?
 *    A fifth composite function:
 *      combinationScore — weighted blend + intersection criteria
 *    All scores are normalized 0-1 within their candidate set.
 *
 * 3. Explanation Payloads
 *    Every ReportItem gets a why_key via explainability.registerWhy().
 *    Payloads include: factors[], keywords[], paths[], signals{}, scores{}.
 *    Opaque by default; the UI can call getWhy(why_key) on demand.
 *
 * 4. Brief Assembly
 *    generateDailyBrief() returns a structured Brief object with
 *    five sections. Each section can be consumed independently by
 *    future Explorer/Report UI without re-fetching.
 *
 * HOW TO EXTEND
 * -------------
 * - Add new signal tables: extend fetchCoreGraph() and pass data
 *   through to the scoring functions.
 * - Add new sections: create a buildXxx(ctx) function that returns
 *   ReportItem[] and add it to sections{} in generateDailyBrief().
 * - Wire UI: import generateDailyBrief and consume brief.sections.
 *   The why_key on each item enables lazy explanation loading.
 *
 * ================================================================
 */

import {
  registerWhy,
  getWhy,          // re-exported so callers don't need two imports
} from './explainability.js';

import {
  getJourneySnapshot,
} from './journeyStore.js';

import {
  getRelationshipEvidence,
} from '../relationship-evidence.js';

import {
  capabilityPackageEvidence,
  capabilityAttemptEvidence,
  evidenceRank,
  PACKAGE_EVIDENCE_LABEL,
  communityIntentEvidence,
  listedSkillEvidence,
  nearifyEncounterEvidence,
  statedNeedEvidence,
  completedTaskEvidence,
  hpoeCollaborationEvidence,
  hpoeOutcomeEvidence,
} from './evidence-adapter.js?v=met-follow-up-20261210-functional-reduction';
// The adapter's version must match the engine's (start-daily-digest.js and
// command-dashboard.js load the engine with the same ?v= value), so a
// browser never pairs a new engine with a cached older adapter.

// ================================================================
// INTERNAL TESTS (lightweight — run once on module load in debug)
// ================================================================

function _runSelfTests(debug) {
  if (!debug) return;
  // 1. Deterministic hash stability
  const h1 = _stableHash('hello-world-123');
  const h2 = _stableHash('hello-world-123');
  console.assert(h1 === h2, '[IE] hash is not stable');

  // 2. Tokenizer consistency
  const t1 = _tokenize('React.js, Node, GraphQL!');
  const t2 = _tokenize('react.js, node, graphql!');
  console.assert(JSON.stringify(t1) === JSON.stringify(t2), '[IE] tokenizer not consistent');
  console.assert(t1.includes('react'), '[IE] tokenizer failed on "react"');

  // 3. Normalization handles empty arrays
  const normed = _normalize([], x => x);
  console.assert(Array.isArray(normed) && normed.length === 0, '[IE] normalize failed on empty');

  console.log('[IE] Self-tests passed');
}

// ================================================================
// UTILITIES
// ================================================================

/** djb2 hash → stable short alphanumeric string */
function _stableHash(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) + h) ^ str.charCodeAt(i);
    h >>>= 0;
  }
  return h.toString(36);
}

/** Generate a deterministic ReportItem id */
function _itemId(category, ...parts) {
  return `${category}_${_stableHash(parts.join('|'))}`;
}

const _STOPWORDS = new Set([
  'a','an','the','and','or','but','in','on','at','to','for','of','with',
  'by','from','is','are','was','were','be','been','being','have','has',
  'had','do','does','did','will','would','could','should','may','might',
  'this','that','these','those','it','its','we','our','they','their',
  'you','your','i','my','me','us','him','her','his','she','he',
  'not','no','so','as','if','up','out','about','into','through','during',
  'before','after','above','below','between','each','more','other','than',
  'then','also','just','very','too','can','need','new','old','all','any',
]);

/**
 * Tokenize a string into lowercased, de-punctuated, stopword-filtered tokens.
 * Handles arrays by joining first.
 */
function _tokenize(input) {
  if (!input) return [];
  const str = Array.isArray(input) ? input.join(' ') : String(input);
  return str
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .map(t => t.trim())
    .filter(t => t.length > 1 && !_STOPWORDS.has(t));
}

/**
 * Compute token overlap score (Jaccard-style) between two token sets.
 * Returns 0-1.
 */
function _tokenOverlap(tokensA, tokensB) {
  if (!tokensA.length || !tokensB.length) return 0;
  const a = new Set(tokensA);
  const b = new Set(tokensB);
  let inter = 0;
  for (const t of a) { if (b.has(t)) inter++; }
  const union = new Set([...a, ...b]).size;
  return union > 0 ? inter / union : 0;
}

/**
 * Min-max normalize an array of objects using a value getter.
 * Returns new array with .normalizedScore appended.
 * Handles empty array and all-same-value arrays safely.
 */
function _normalize(arr, getter) {
  if (!arr || arr.length === 0) return [];
  const vals = arr.map(getter);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const range = max - min;
  return arr.map((item, i) => ({
    ...item,
    normalizedScore: range > 0 ? (vals[i] - min) / range : 0.5,
  }));
}

/** Clamp value to [0, 1] */
function _clamp01(v) {
  return Math.max(0, Math.min(1, isFinite(v) ? v : 0));
}

/** Days since an ISO date string */
function _daysSince(isoStr, now) {
  if (!isoStr) return 9999;
  const ms = now - new Date(isoStr).getTime();
  return Math.max(0, ms / 86400000);
}

/** Truncate string to maxLen characters */
function _trunc(str, maxLen = 80) {
  if (!str) return '';
  return str.length > maxLen ? str.slice(0, maxLen - 1) + '…' : str;
}

// ================================================================
// AVAILABILITY MAPPING
// ================================================================

/**
 * Map free-text availability into coarse buckets.
 * @returns {'open'|'limited'|'weekends'|'unknown'}
 */
function _mapAvailability(text) {
  if (!text) return 'unknown';
  const t = text.toLowerCase();
  if (/full.?time|open|available|actively|looking/.test(t)) return 'open';
  if (/part.?time|limited|few hours|flexible|some time/.test(t)) return 'limited';
  if (/weekend|evenings|nights|after hours/.test(t)) return 'weekends';
  return 'unknown';
}

/**
 * Does a user availability bucket match an opportunity commitment type?
 * Returns 0-1 compatibility.
 */
function _availabilityMatch(userBucket, commitmentText) {
  if (!commitmentText || userBucket === 'unknown') return 0.5; // neutral
  const c = commitmentText.toLowerCase();
  if (userBucket === 'open') return 1;  // open users fit any role
  if (userBucket === 'limited') {
    if (/advisor|project|part.?time|contract|freelance/.test(c)) return 0.9;
    if (/full.?time|40\s*h/.test(c)) return 0.3;
    return 0.6;
  }
  if (userBucket === 'weekends') {
    if (/advisor|volunteer|project|side/.test(c)) return 0.8;
    if (/full.?time/.test(c)) return 0.2;
    return 0.5;
  }
  return 0.5;
}

// ================================================================
// SCORING FUNCTIONS
// ================================================================

/**
 * A) momentumScore — how much activity/engagement is this entity seeing?
 *
 * Signals used:
 *   - Recency of updated_at / created_at / last_activity_at
 *   - activity_log hit counts: no longer read (untrusted; the map is empty)
 *   - Engagement proxies:
 *       projects:      view_count, upvote_count, bid_count
 *       orgs:          follower_count, opportunity_count
 *       opportunities: view_count, application_count
 *       themes:        activity_score, active_count
 *
 * @param {Object} entity   — any entity object
 * @param {Object} ctx      — { now, windowDays, activityHitMap }
 * @returns {number}        — raw score (will be normalized later)
 */
function _rawMomentum(entity, ctx) {
  const { now, windowDays = 14, activityHitMap = {} } = ctx;
  let score = 0;

  // Recency (exponential decay, half-life = windowDays/2 days)
  const refDate = entity.updated_at || entity.last_activity_at || entity.created_at || entity.last_seen_at;
  if (refDate) {
    const days = _daysSince(refDate, now);
    const halfLife = windowDays / 2;
    score += Math.exp(-days / halfLife);    // 1.0 at age=0, ~0.5 at halfLife
  }

  // Activity log hits (in-window)
  const hits = activityHitMap[entity.id] || 0;
  score += Math.log1p(hits) * 0.5;         // log-scale: 0 hits=0, 10 hits≈1.2, 100 hits≈2.3

  // Engagement proxies (normalized by cap values to keep in reasonable range)
  score += Math.log1p(entity.view_count        || 0) * 0.15;
  score += Math.log1p(entity.upvote_count      || 0) * 0.20;
  score += Math.log1p(entity.bid_count         || 0) * 0.20;
  score += Math.log1p(entity.follower_count    || 0) * 0.15;
  score += Math.log1p(entity.opportunity_count || 0) * 0.10;
  score += Math.log1p(entity.application_count || 0) * 0.20;
  score += _clamp01((entity.activity_score     || 0) / 100) * 0.30;
  score += Math.log1p(entity.active_count      || 0) * 0.15;

  return score;
}

/**
 * B) alignmentScore — how well does an entity match the user's profile?
 *
 * Signals used:
 *   - user interests[], parsed tokens from skills text + role + bio
 *   - entity title/description/tags/required_skills/industry/theme tags
 *   - availability compatibility (for opportunities)
 *
 * @param {Object} userProfile   — community row
 * @param {Object} entity        — any entity
 * @returns {number}             — 0 to 1
 */
function _alignmentScore(userProfile, entity) {
  if (!userProfile) return 0;

  // Build user token set
  const userTokens = _tokenize([
    ...(userProfile.interests || []),
    userProfile.skills || '',
    userProfile.role   || '',
    userProfile.bio    || '',
  ].join(' '));

  // Build entity token set.
  // organization_industry from opportunities_with_org is an ARRAY; industry from base table is a string.
  const industryStr = Array.isArray(entity.organization_industry)
    ? entity.organization_industry.join(' ')
    : (entity.organization_industry || entity.industry || '');

  const entityTokens = _tokenize([
    entity.title        || entity.name || '',
    entity.description  || '',
    ...(entity.tags            || []),
    ...(entity.required_skills || entity.skills || []),
    industryStr,
    entity.theme        || '',
    entity.category     || '',
  ].join(' '));

  if (userTokens.length === 0 || entityTokens.length === 0) return 0;

  // Base overlap score
  let alignment = _tokenOverlap(userTokens, entityTokens);

  // Bonus: exact skills matches (higher weight) — supports both projects (required_skills) and opps (skills)
  const entitySkills = entity.required_skills || entity.skills;
  if (Array.isArray(entitySkills) && entitySkills.length > 0) {
    const userSkillTokens = _tokenize(userProfile.skills || '');
    const reqTokens = _tokenize(entitySkills.join(' '));
    const skillOverlap = _tokenOverlap(userSkillTokens, reqTokens);
    alignment = alignment * 0.6 + skillOverlap * 0.4;
  }

  // Availability compatibility for opportunities
  if (entity.commitment || entity.type === 'opportunity') {
    const bucket = _mapAvailability(userProfile.availability || '');
    const avMatch = _availabilityMatch(bucket, entity.commitment || '');
    alignment = alignment * 0.75 + avMatch * 0.25;
  }

  return _clamp01(alignment);
}

/**
 * C) proximityScore — how close is the user to this entity in the graph?
 *
 * Signals used:
 *   - Direct membership: project_members, organization_members, theme_participants
 *   - 1-hop social: connections -> member of project/org/theme
 *
 * @param {string} communityId     — user's community.id
 * @param {Object} entity          — entity with .id
 * @param {string} entityType      — 'project'|'org'|'theme'|'opportunity'
 * @param {Object} memberships     — prebuilt maps from buildMembershipMaps()
 * @returns {number}               — 0 to 1
 */
function _proximityScore(communityId, entity, entityType, memberships) {
  if (!communityId || !entity?.id || !memberships) return 0;

  const {
    connectedCommunityIds,   // Set<communityId>
    projectMemberIds,        // Map<projectId, Set<userId>>
    orgMemberIds,            // Map<orgId, Set<communityId>>
    themeMemberIds,          // Map<themeId, Set<communityId>>
    userProjectIds,          // Set<projectId> — direct membership
    userOrgIds,              // Set<orgId>
    userThemeIds,            // Set<themeId>
  } = memberships;

  let score = 0;

  if (entityType === 'project') {
    // Direct member
    if (userProjectIds.has(String(entity.id))) return 1;
    // 1-hop: connected person is member
    const members = projectMemberIds.get(String(entity.id)) || new Set();
    for (const cid of connectedCommunityIds) {
      if (members.has(cid)) { score = Math.max(score, 0.6); break; }
    }
    // Shared theme
    if (entity.theme_id && userThemeIds.has(String(entity.theme_id))) score = Math.max(score, 0.4);
  } else if (entityType === 'org') {
    if (userOrgIds.has(String(entity.id))) return 1;
    const members = orgMemberIds.get(String(entity.id)) || new Set();
    for (const cid of connectedCommunityIds) {
      if (members.has(cid)) { score = Math.max(score, 0.6); break; }
    }
  } else if (entityType === 'theme') {
    if (userThemeIds.has(String(entity.id))) return 1;
    const members = themeMemberIds.get(String(entity.id)) || new Set();
    for (const cid of connectedCommunityIds) {
      if (members.has(cid)) { score = Math.max(score, 0.5); break; }
    }
  } else if (entityType === 'opportunity') {
    // Proximity via org or theme
    if (entity.organization_id && userOrgIds.has(String(entity.organization_id))) {
      score = Math.max(score, 0.7);
    }
    if (entity.theme_id && userThemeIds.has(String(entity.theme_id))) {
      score = Math.max(score, 0.5);
    }
    // 1-hop org members
    if (entity.organization_id) {
      const orgMembers = orgMemberIds.get(String(entity.organization_id)) || new Set();
      for (const cid of connectedCommunityIds) {
        if (orgMembers.has(cid)) { score = Math.max(score, 0.4); break; }
      }
    }
  }

  return _clamp01(score);
}

/**
 * D) scarcityScore — is this entity early/underexposed but moving?
 *
 * High scarcity = low engagement proxies + high momentum signal.
 * This identifies items worth acting on before they're crowded.
 *
 * @param {Object} entity
 * @param {number} momentum  — already computed raw momentum
 * @returns {number}         — 0 to 1
 */
function _scarcityScore(entity, momentum) {
  const engagement = Math.log1p(
    (entity.view_count        || 0) +
    (entity.application_count || 0) +
    (entity.follower_count    || 0) +
    (entity.bid_count         || 0) +
    (entity.upvote_count      || 0)
  );

  // Low engagement cap: treat engagement > 6 (~400 total) as not scarce
  const engagementFraction = _clamp01(engagement / 6);
  const scarcityBase = 1 - engagementFraction;       // inverse of exposure

  // Only meaningful if entity has some momentum (it's moving)
  const momentumBonus = _clamp01(momentum * 0.3);

  return _clamp01(scarcityBase * 0.7 + momentumBonus * 0.3);
}

/**
 * E) combinationScore — composite score for candidate items.
 *
 * Weights:
 *   alignment  0.35
 *   momentum   0.25
 *   proximity  0.20
 *   scarcity   0.20
 *
 * Additionally checks intersection criteria: candidate must intersect
 * with at least 2 user-intent signals to be included in top combos.
 * If not, confidence is reduced.
 *
 * @param {Object} opts
 * @returns {{ score, confidence, intersectionCount }}
 */
function _combinationScore({ alignment, momentum, proximity, scarcity, intersectionCount = 0 }) {
  const score = _clamp01(
    alignment  * 0.35 +
    momentum   * 0.25 +
    proximity  * 0.20 +
    scarcity   * 0.20
  );

  // Intersection gate: need ≥2 intent signals for high confidence
  let confidence;
  if (intersectionCount >= 2) {
    confidence = _clamp01(0.5 + score * 0.5);
  } else if (intersectionCount === 1) {
    confidence = _clamp01(0.3 + score * 0.4);
  } else {
    confidence = _clamp01(0.15 + score * 0.25);
  }

  return { score, confidence, intersectionCount };
}

// ================================================================
// MEMBERSHIP MAP BUILDER
// ================================================================

/**
 * Build efficient lookup maps from raw membership tables.
 * Call once per brief generation and pass ctx to scoring functions.
 * This avoids O(n²) scans per entity.
 */
function _buildMembershipMaps({ communityId, connections, pendingConnections, projectMembers, orgMembers, themeParticipants }) {
  // Connected community ids (accepted connections, both directions)
  const connectedCommunityIds = new Set();
  for (const c of (connections || [])) {
    if (c.from_user_id === communityId) connectedCommunityIds.add(String(c.to_user_id));
    if (c.to_user_id   === communityId) connectedCommunityIds.add(String(c.from_user_id));
  }

  // Community ids with a connection request waiting in either direction
  const pendingCommunityIds = new Set();
  for (const c of (pendingConnections || [])) {
    if (c.from_user_id === communityId) pendingCommunityIds.add(String(c.to_user_id));
    if (c.to_user_id   === communityId) pendingCommunityIds.add(String(c.from_user_id));
  }

  // projectId -> Set<community_id> of members
  const projectMemberIds = new Map();
  // projectId -> Set<community_id> on the team (a pending request is not)
  const projectTeamIds = new Map();
  for (const pm of (projectMembers || [])) {
    const key = String(pm.project_id);
    if (!projectMemberIds.has(key)) projectMemberIds.set(key, new Set());
    projectMemberIds.get(key).add(String(pm.user_id));
    if (pm.role === 'pending') continue;
    if (!projectTeamIds.has(key)) projectTeamIds.set(key, new Set());
    projectTeamIds.get(key).add(String(pm.user_id));
  }

  // orgId -> Set<community_id> of members
  const orgMemberIds = new Map();
  for (const om of (orgMembers || [])) {
    const key = String(om.organization_id);
    if (!orgMemberIds.has(key)) orgMemberIds.set(key, new Set());
    orgMemberIds.get(key).add(String(om.community_id));
  }

  // themeId -> Set<community_id> of participants
  const themeMemberIds = new Map();
  for (const tp of (themeParticipants || [])) {
    const key = String(tp.theme_id);
    if (!themeMemberIds.has(key)) themeMemberIds.set(key, new Set());
    themeMemberIds.get(key).add(String(tp.community_id));
  }

  // User's direct memberships
  const userProjectIds = new Set(
    (projectMembers || [])
      .filter(pm => String(pm.user_id) === String(communityId))
      .map(pm => String(pm.project_id))
  );
  const userOrgIds = new Set(
    (orgMembers || [])
      .filter(om => String(om.community_id) === String(communityId))
      .map(om => String(om.organization_id))
  );
  // Organizations the user runs: their opportunities are the user's own.
  const userManagedOrgIds = new Set(
    (orgMembers || [])
      .filter(om => String(om.community_id) === String(communityId) && ['owner', 'admin'].includes(om.role))
      .map(om => String(om.organization_id))
  );
  const userThemeIds = new Set(
    (themeParticipants || [])
      .filter(tp => String(tp.community_id) === String(communityId))
      .map(tp => String(tp.theme_id))
  );

  return {
    connectedCommunityIds,
    pendingCommunityIds,
    projectMemberIds,
    projectTeamIds,
    orgMemberIds,
    themeMemberIds,
    userProjectIds,
    userOrgIds,
    userManagedOrgIds,
    userThemeIds,
  };
}

// ================================================================
// ACTIVITY LOG HIT MAP
// ================================================================

/**
 * Build a map of entity_id -> hit count from activity_log rows.
 * Only counts rows where project_id or a target field is present.
 */
function _buildActivityHitMap(activityLog = []) {
  const map = {};
  for (const row of activityLog) {
    const ids = [
      row.project_id,
      row.community_user_id,
    ].filter(Boolean);
    for (const id of ids) {
      const key = String(id);
      map[key] = (map[key] || 0) + 1;
    }
  }
  return map;
}

// ================================================================
// PRESENCE PROCESSING
// ================================================================

/**
 * Compute network awake score and per-user active map.
 * @param {Object[]} presenceSessions
 * @param {Date}     now
 * @returns {{ networkAwakeScore, activeUserIds: Set<string> }}
 */
function _processPresence(presenceSessions, now) {
  if (!presenceSessions || presenceSessions.length === 0) {
    return { networkAwakeScore: 0, activeUserIds: new Set() };
  }

  const nowIso = now.toISOString();
  let active = 0;
  const activeUserIds = new Set();

  for (const s of presenceSessions) {
    // A session is active if it hasn't expired yet (expires_at > now)
    const isActive = s.expires_at && s.expires_at > nowIso;
    if (isActive) {
      active++;
      if (s.user_id) activeUserIds.add(String(s.user_id));
    }
  }

  const networkAwakeScore = presenceSessions.length > 0 ? active / presenceSessions.length : 0;
  return { networkAwakeScore, activeUserIds };
}

// ================================================================
// DATA FETCHING LAYER
// ================================================================

/**
 * Fetch the community profile for the authenticated user.
 */
async function _fetchUserProfileByAuthId(supabase, userAuthId) {
  const { data, error } = await supabase
    .from('community')
    .select('id, user_id, name, role, availability, interests, skills, bio, last_seen_at, updated_at, connection_count')
    .eq('user_id', userAuthId)
    .maybeSingle();

  if (error) throw new Error(`fetchUserProfile: ${error.message}`);
  return data;
}

/**
 * Fetch the full graph snapshot in parallel batches.
 * Returns a raw data object.  All queries are read-only.
 */
async function _fetchCoreGraph(supabase, { communityId, userAuthId, windowDays, now, debug }) {
  const usedSources = [];

  // Helper: safe fetch with error logging
  async function _safe(label, queryFn) {
    try {
      const { data, error } = await queryFn();
      if (error) {
        if (debug) console.warn(`[IE] ${label} query error:`, error.message);
        return [];
      }
      usedSources.push(label);
      return data || [];
    } catch (err) {
      if (debug) console.warn(`[IE] ${label} threw:`, err.message);
      return [];
    }
  }

  // Run in parallel batches (independent queries)
  const [
    connections,
    pendingConnections,
    projects,
    organizations,
    themeCircles,
    projectMembers,
    orgMembers,
    themeParticipants,
    activityLog,
    dailySuggestions,
    presenceSessions,
    community,
    nearifyEventPresence,
    opportunityInterests,
    capabilityPackages,
    capabilityAttempts,
    myIntents,
    myCompletedTasks,
    nearifyMet,
  ] = await Promise.all([
    _safe('connections', () => supabase
      .from('connections')
      .select('from_user_id, to_user_id, status, created_at')
      .or(`from_user_id.eq.${communityId},to_user_id.eq.${communityId}`)
      .eq('status', 'accepted')
      .limit(500)
    ),
    _safe('pending_connections', () => supabase
      .from('connections')
      .select('from_user_id, to_user_id, status')
      .or(`from_user_id.eq.${communityId},to_user_id.eq.${communityId}`)
      .eq('status', 'pending')
      .limit(500)
    ),
    _safe('projects', () => supabase
      .from('projects')
      .select('id, title, description, tags, required_skills, status, view_count, upvote_count, bid_count, created_at, updated_at, theme_id, creator_id')
      .limit(300)
    ),
    _safe('organizations', () => supabase
      .from('organizations')
      .select('id, name, description, industry, follower_count, opportunity_count, created_at, updated_at')
      .limit(200)
    ),
    // Themes and theme circles were replaced by skills: the brief no longer
    // reads them (the tables and their history stay), so nothing it builds
    // names a theme or scores by theme participation.
    [],
    _safe('project_members', () => supabase
      .from('project_members')
      .select('project_id, user_id, role, joined_at')
      .is('left_at', null)
      .limit(1000)
    ),
    _safe('organization_members', () => supabase
      .from('organization_members')
      .select('organization_id, community_id, role, joined_at')
      .limit(1000)
    ),
    [],
    // activity_log is not read. It is a self-authored client log whose rows
    // have not been reliably bound to their author, so it must not change
    // momentum, ranking or eligibility.
    // Momentum uses recency and the entities' own counters only.
    [],
    _safe('daily_suggestions', () => supabase
      .from('daily_suggestions')
      .select('id, score, why, target_id, suggestion_type, source, created_at')
      .eq('source', communityId)
      .gte('created_at', new Date(now.getTime() - 7 * 86400000).toISOString())
      .order('score', { ascending: false })
      .limit(50)
    ),
    _safe('presence_sessions', () => supabase
      .from('presence_sessions')
      .select('user_id, expires_at')
      .limit(500)
    ),
    // Excludes members an admin has hidden from discovery -- People Worth
    // Knowing was the one recommendation surface still sourcing every row
    // unfiltered (search/matching/suggestions already apply this contract).
    _safe('community', () => supabase
      .from('community')
      .select('id, user_id, name, interests, skills, role, availability, bio, last_seen_at, updated_at, connection_count')
      .or('is_hidden.is.null,is_hidden.eq.false')
      .limit(500)
    ),
    // Nearify event presence: the member's own rows only. Read only while
    // the member's Nearify authorization is active (the same gate as
    // nearify-mobile-context.js): after revocation not even the member's own
    // retained presence is used. RLS also limits members to their own rows;
    // the community_id filter keeps it that way if a policy ever widens.
    // Other members' attendance is never used here.
    // With separate Nearify choices (20261207d) the member's own "share my
    // Nearify activity" choice decides; where the server cannot answer
    // that yet, the single authorization status decides, as before.
    _safe('nearify_event_presence', async () => {
      const parse = (value) => { try { return typeof value === 'string' ? JSON.parse(value) : value; } catch (_) { return null; } };
      const { data: permissions, error: permissionsError } = await supabase.rpc('get_nearify_permissions');
      const choices = permissionsError ? null : parse(permissions);
      let allowed;
      if (choices?.success) {
        allowed = choices.status === 'authorized' && choices.share_presence === true;
      } else {
        const { data: authorization, error: authorizationError } = await supabase.rpc('get_nearify_authorization_status');
        allowed = !authorizationError && parse(authorization)?.status === 'authorized';
      }
      if (!allowed) {
        return { data: null, error: { message: 'Nearify sharing is not on' } };
      }
      return supabase
        .from('nearify_event_presence')
        .select('community_id, nearify_event_id, event_name, status')
        .eq('community_id', communityId)
        .eq('status', 'joined')
        .limit(500);
    }),
    // Opportunities the member has already said they're interested in are
    // not new invitations. RLS shows a member only their own interest rows.
    _safe('opportunity_interests', () => supabase
      .from('opportunity_interests')
      .select('opportunity_id')
      .eq('community_id', communityId)
      .limit(500)
    ),
    // Capability Memory, read under the member's own permissions: packages
    // their authors shared with the community, plus the member's own. RLS
    // enforces the same rule; the filter keeps the request to what is used.
    // Only labelling columns are read (no steps, notes, costs or tools).
    _safe('capability_packages', () => supabase
      .from('capability_packages')
      .select('id, title, goal, summary, creator_id, project_id, permission_mode, evidence_status, updated_at')
      .or(`permission_mode.eq.community,creator_id.eq.${communityId}`)
      .order('updated_at', { ascending: false })
      .limit(200)
    ),
    // The member's own attempts only (status columns; no goal, notes, hours
    // or costs).
    _safe('capability_attempts', () => supabase
      .from('capability_attempts')
      .select('id, capability_id, member_id, project_id, task_ids, outcome_status, verification_status, updated_at')
      .eq('member_id', communityId)
      .order('updated_at', { ascending: false })
      .limit(50)
    ),
    // The member's own active needs and offers. The function returns only
    // the caller's rows; other members' intents are not readable here.
    _safe('community_intents', async () => {
      const { data, error } = await supabase.rpc('get_my_community_intents');
      return { data: data?.success && Array.isArray(data.intents) ? data.intents : [], error };
    }),
    // Tasks assigned to the member that their project marked done recently
    // (team-only RLS). Title only: no description or completion note.
    _safe('project_tasks_completed', () => supabase
      .from('project_tasks')
      .select('id, project_id, title, owner_id, completed_at')
      .eq('owner_id', communityId)
      .not('completed_at', 'is', null)
      .gte('completed_at', new Date(now.getTime() - COMPLETED_WORK_WINDOW_DAYS * 86400000).toISOString())
      .order('completed_at', { ascending: false })
      .limit(100)
    ),
    // People the member met at Nearify events recently, through People you
    // met's own function: the server applies both members' Nearify choices
    // (the member shares activity; the other person is authorized and
    // discoverable; hidden members only to connections) and returns nothing
    // otherwise. Only the person, event name and time are kept.
    _safe('nearify_met', async () => {
      const { data, error } = await supabase.rpc('get_nearify_event_peers');
      if (error) return { data: null, error };
      return { data: _flattenMet(data, now), error: null };
    }),
  ]);

  // Completion state of the tasks in the member's open Capability Memory
  // attempts (ids and completion time only; RLS limits rows to the team).
  const openAttemptTaskIds = [...new Set((capabilityAttempts || [])
    .filter(attempt => attempt?.outcome_status === 'planned' || attempt?.outcome_status === 'in_progress')
    .flatMap(attempt => Array.isArray(attempt.task_ids) ? attempt.task_ids.map(String) : []))].slice(0, 200);
  const attemptTasks = openAttemptTaskIds.length
    ? await _safe('project_tasks_for_attempts', () => supabase
      .from('project_tasks')
      .select('id, completed_at')
      .in('id', openAttemptTaskIds)
    )
    : [];

  const hpoe = await _fetchHpoe(_safe, supabase, userAuthId);

  // Opportunities: query public.opportunities directly (opportunities_with_org view does not exist).
  // Visibility: status=open, is_public=true, application_deadline null or in the future.
  let opportunities = [];
  try {
    const nowIso = now.toISOString();
    const { data: oppData, error: oppErr } = await supabase
      .from('opportunities')
      // The deployed schema has used both required_skills/type and skills/
      // opportunity_type.  Read the existing row shape and normalize below so
      // a schema variant cannot silently empty the canonical Reflection.
      .select('*')
      .eq('status', 'open')
      .or(`application_deadline.is.null,application_deadline.gt.${nowIso}`)
      .limit(200);
    if (!oppErr) {
      opportunities = (oppData || [])
        .filter(isEligiblePublicOpportunity)
        .map(row => {
          const rawSkills = row.skills || row.required_skills || [];
          return {
            ...row,
            skills: Array.isArray(rawSkills) ? rawSkills : String(rawSkills).split(/[,;]+/).map(value => value.trim()).filter(Boolean),
            opportunity_type: row.opportunity_type || row.type || null,
          };
        });
      usedSources.push('opportunities');
      console.debug('[brief] opportunities loaded:', opportunities.length, '— source: public.opportunities');
    } else {
      console.warn('[brief] opportunities query error:', oppErr.message);
    }
  } catch (err) {
    console.warn('[brief] opportunities fetch failed:', err.message);
  }

  return {
    connections,
    pendingConnections,
    projects,
    organizations,
    themeCircles,  // always empty: themes were replaced by skills
    projectMembers,
    orgMembers,
    themeParticipants,
    activityLog,
    dailySuggestions,
    presenceSessions,
    opportunities,
    community,
    nearifyEventPresence,
    opportunityInterests,
    capabilityPackages,
    capabilityAttempts,
    myIntents,
    myCompletedTasks,
    attemptTasks,
    hpoe,
    nearifyMet,
    usedSources,
  };
}

// People you met's result, flattened to the most recent meeting per person
// within MET_WINDOW_DAYS. Encounters already dismissed are excluded by the
// server. A meeting is a prompt for the member, not evidence about anyone.
const MET_WINDOW_DAYS = 7;

function _flattenMet(data, now) {
  let result = data;
  if (typeof result === 'string') {
    try { result = JSON.parse(result); } catch (_) { return []; }
  }
  if (!result?.success || !Array.isArray(result.events)) return [];
  const since = now.getTime() - MET_WINDOW_DAYS * 86400000;
  const latest = new Map();
  for (const event of result.events) {
    for (const peer of Array.isArray(event?.peers) ? event.peers : []) {
      if (!peer?.community_id) continue;
      const at = Date.parse(peer.occurred_at || event.occurred_at || '');
      if (!Number.isFinite(at) || at < since || at > now.getTime() + 86400000) continue;
      const id = String(peer.community_id);
      const existing = latest.get(id);
      if (!existing || at > existing.at) {
        latest.set(id, { communityId: id, eventName: String(event.event_name || '').trim() || null, at });
      }
    }
  }
  return [...latest.values()].map(({ communityId, eventName, at }) => ({ communityId, eventName, occurredAt: new Date(at).toISOString() }));
}

/**
 * HPOE voluntary collaboration, read only through its consent-checked
 * functions and only when the pilot is switched on in this page (the same
 * flags the collaboration panel uses). Nothing is read for members who have
 * not opted in, and nothing here invites anyone to opt in.
 */
async function _fetchHpoe(_safe, supabase, userAuthId) {
  const empty = { status: null, collaborations: [], outcomes: [], outcomesEnabled: false };
  const root = typeof window !== 'undefined' ? window : {};
  if (root.HPOECollaborationPilot !== true || !userAuthId) return empty;
  const statusRows = await _safe('hpoe_status', () => supabase.rpc('hpoe_status', { p_actor: userAuthId }));
  const status = Array.isArray(statusRows) ? statusRows[0] || null : statusRows || null;
  if (!status?.enrolled) return { ...empty, status };
  const collaborations = await _safe('hpoe_my_collaborations', () => supabase.rpc('hpoe_my_collaborations', { p_actor: userAuthId, p_offset: 0 }));
  const confirmedIds = (collaborations || []).filter(row => row?.jointly_confirmed === true).map(row => row.id).slice(0, 20);
  // Outcome prompts are shown only when outcomes are on and were read: a
  // failed read must not look like "no outcome yet".
  let outcomes = [];
  let outcomesEnabled = false;
  if (root.HPOEReusableOutcomes === true) {
    if (!confirmedIds.length) outcomesEnabled = true;
    else {
      const read = await _safe('hpoe_my_reusable_outcomes', async () => {
        const result = await supabase.rpc('hpoe_my_reusable_outcomes', { p_collaborations: confirmedIds });
        if (!result?.error && Array.isArray(result?.data)) outcomesEnabled = true;
        return result;
      });
      outcomes = Array.isArray(read) ? read : [];
    }
  }
  return { status, collaborations: collaborations || [], outcomes, outcomesEnabled };
}

// ================================================================
// SECTION BUILDERS
// ================================================================

// Some deployed opportunity schemas predate is_public. When the field exists,
// only an explicit true is public; null is never treated as public.
export function isEligiblePublicOpportunity(row) {
  if (!row || Object.prototype.hasOwnProperty.call(row, 'is_public')) {
    return row?.is_public === true;
  }
  return true;
}

/**
 * 1) signals_moving — what is moving in the network right now?
 */
function _buildSignalsMoving({ themeCircles, projects, opportunities, activityHitMap, now, windowDays, maxItems, userProfile }) {
  const candidates = [];
  const momentumCtx = { now, windowDays, activityHitMap };

  // Hot themes
  for (const t of themeCircles) {
    const refDate = t.updated_at || t.last_activity_at || t.created_at || null;
    if (!(activityHitMap[t.id] || (refDate && _daysSince(refDate, now) <= windowDays))) continue;
    const raw = _rawMomentum(t, momentumCtx);
    candidates.push({ entity: t, entityType: 'theme', raw, source: 'theme' });
  }

  // Recently active projects
  for (const p of projects) {
    if (!p.title) continue;
    const refDate = p.updated_at || p.last_activity_at || p.created_at || null;
    if (!(activityHitMap[p.id] || (refDate && _daysSince(refDate, now) <= windowDays))) continue;
    const raw = _rawMomentum(p, momentumCtx);
    candidates.push({ entity: p, entityType: 'project', raw, source: 'project' });
  }

  // Newly updated opportunities
  for (const o of opportunities) {
    const refDate = o.updated_at || o.last_activity_at || o.created_at || null;
    if (!(activityHitMap[o.id] || (refDate && _daysSince(refDate, now) <= windowDays))) continue;
    const raw = _rawMomentum(o, momentumCtx);
    candidates.push({ entity: o, entityType: 'opportunity', raw, source: 'opportunity' });
  }

  if (candidates.length === 0) return [];

  // Normalize momentum
  const normed = _normalize(candidates, c => c.raw);

  // Sort by normalized momentum, take top N
  const sorted = normed
    .sort((a, b) => b.normalizedScore - a.normalizedScore)
    .slice(0, maxItems);

  return sorted.map(c => {
    const { entity, entityType, normalizedScore } = c;
    const label = entity.title || entity.name || 'Untitled';

    const alignment = userProfile ? _alignmentScore(userProfile, entity) : 0;

    const activityHits = activityHitMap[entity.id] || 0;
    const recentDate = entity.updated_at || entity.last_activity_at || entity.created_at || null;
    const factors = [
      activityHits
        ? `${activityHits} activity event${activityHits === 1 ? '' : 's'} in the last ${windowDays} days`
        : (recentDate ? `Updated or created recently in the network` : `Current network activity proxy for ${entityType}`),
      `Type: ${entityType}`,
    ];
    if (entity.activity_score) {
      factors.push(`Activity score: ${entity.activity_score}`);
    }

    const why_key = registerWhy({
      label: 'signal',
      factors,
      keywords: _tokenize(label).slice(0, 5),
      signals: {
        momentum: normalizedScore,
        activityHits: activityHitMap[entity.id] || 0,
        activity_score: entity.activity_score || null,
      },
      scores: { momentum: normalizedScore, alignment },
    });

    const activityLabel = activityHits
      ? `Active in your network recently: "${_trunc(label, 55)}"`
      : `Recently updated: "${_trunc(label, 55)}"`;
    return {
      id: _itemId('signal', entityType, String(entity.id)),
      category: 'signal',
      headline: activityLabel,
      subhead: _trunc(entity.description, 80) || undefined,
      confidence: _clamp01(0.5 + normalizedScore * 0.45),
      score: normalizedScore,
      primary_refs: [{ nodeType: entityType, nodeId: String(entity.id), label }],
      why_key,
      created_at: new Date().toISOString(),
    };
  });
}

/**
 * 2) your_pattern — what patterns is the user exhibiting locally?
 */
function _buildYourPattern({ journey, maxItems, now }) {
  if (!journey.hasHistory) {
    // Journey data is device-local and has no meaningful account-level
    // observation until the user has actually explored the network.
    return [];
  }

  const items = [];

  // 1. Most visited node types
  if (journey.topNodeTypes.length > 0) {
    const top = journey.topNodeTypes[0];
    const why_key = registerWhy({
      label: 'pattern',
      factors: [`You've visited ${top.count} ${top.nodeType} nodes recently`],
      keywords: [top.nodeType],
      signals: { topNodeType: top.nodeType, count: top.count },
      scores: {},
    });
    items.push({
      id: _itemId('pattern', 'top_type', top.nodeType),
      category: 'pattern',
      headline: `You're consistently drawn to ${top.nodeType}s — ${top.count} visits in your recent window.`,
      confidence: 0.65,
      score: _clamp01(top.count / 20),
      primary_refs: [],
      why_key,
      created_at: new Date().toISOString(),
    });
  }

  // 2. Repeated nodes (strong intent signal)
  if (journey.repeatedNodes.length > 0) {
    const top = journey.repeatedNodes[0];
    const why_key = registerWhy({
      label: 'pattern',
      factors: [`You've revisited node "${top.nodeId}" ${top.count} times — strong intent signal`],
      keywords: [top.nodeType],
      signals: { nodeId: top.nodeId, count: top.count },
      scores: {},
    });
    items.push({
      id: _itemId('pattern', 'repeated', top.nodeId),
      category: 'pattern',
      headline: `You've returned to the same ${top.nodeType} ${top.count} times — a strong signal of interest.`,
      confidence: 0.7,
      score: _clamp01(top.count / 10),
      primary_refs: [{ nodeType: top.nodeType, nodeId: top.nodeId }],
      why_key,
      created_at: new Date().toISOString(),
    });
  }

  // 3. Activity shift
  for (const shift of journey.shifts.slice(0, 1)) {
    const direction = shift.direction === 'up' ? 'increasing' : 'decreasing';
    const why_key = registerWhy({
      label: 'pattern',
      factors: [`${shift.nodeType} engagement is ${direction}`, `Recent: ${shift.recentCount} vs Prior: ${shift.priorCount}`],
      keywords: [shift.nodeType],
      signals: shift,
      scores: {},
    });
    items.push({
      id: _itemId('pattern', 'shift', shift.nodeType, shift.direction),
      category: 'pattern',
      headline: `Your interest in ${shift.nodeType}s is ${direction} — ${shift.recentCount} recent vs ${shift.priorCount} prior visits.`,
      confidence: 0.6,
      score: 0.55,
      primary_refs: [],
      why_key,
      created_at: new Date().toISOString(),
    });
  }

  // 4. Saved nodes summary
  if (journey.savedRecent.length > 0) {
    const why_key = registerWhy({
      label: 'pattern',
      factors: [`You've saved ${journey.savedRecent.length} items recently`],
      keywords: [],
      signals: { savedCount: journey.savedRecent.length },
      scores: {},
    });
    items.push({
      id: _itemId('pattern', 'saved_count', String(journey.savedRecent.length)),
      category: 'pattern',
      headline: `You've bookmarked ${journey.savedRecent.length} item${journey.savedRecent.length > 1 ? 's' : ''} in this window — the engine is watching those clusters.`,
      confidence: 0.6,
      score: _clamp01(journey.savedRecent.length / 10),
      primary_refs: [],
      why_key,
      created_at: new Date().toISOString(),
    });
  }

  return items.slice(0, maxItems);
}

/**
 * 3) combination_opportunities — intersection insights (the key section)
 *
 * Finds combinations of (theme + opportunity/project + proximity)
 * that create unique decision-support value.
 */
function _buildCombinationOpportunities({
  userProfile,
  journey,
  themeCircles,
  projects,
  opportunities,
  dailySuggestions,
  memberships,
  activityHitMap,
  now,
  windowDays,
  maxItems,
}) {
  if (!userProfile) return [];

  const momentumCtx = { now, windowDays, activityHitMap };

  // Build intent signal set for intersection check
  const { savedIds, dismissedIds, repeatedNodes, visitedThemeIds } = journey;
  const dailySuggestionTargetIds = new Set((dailySuggestions || []).map(s => String(s.target_id)));

  // Candidate items: primarily opportunities, secondarily projects
  const candidates = [
    ...opportunities.map(o => ({ entity: o, entityType: 'opportunity' })),
    ...projects.filter(p => p.status !== 'archived').map(p => ({ entity: p, entityType: 'project' })),
  ];

  if (candidates.length === 0) {
    // No candidates — generate a theme-based combination
    if (themeCircles.length >= 2) {
      const [t1, t2] = themeCircles;
      const why_key = registerWhy({
        label: 'combo',
        factors: ['Two active themes share conceptual overlap', 'No opportunities loaded yet'],
        keywords: [..._tokenize(t1.title || ''), ..._tokenize(t2.title || '')].slice(0, 6),
        paths: [`theme:${t1.id} ↔ theme:${t2.id}`],
        signals: { t1_activity: t1.activity_score, t2_activity: t2.activity_score },
        scores: {},
      });
      return [{
        id: _itemId('combo', 'themes', t1.id, t2.id),
        category: 'combo',
        headline: `Two active themes — "${_trunc(t1.title, 35)}" and "${_trunc(t2.title, 35)}" — are converging.`,
        subhead: 'Explore the overlap for emerging opportunity.',
        confidence: 0.45,
        score: 0.45,
        primary_refs: [
          { nodeType: 'theme', nodeId: String(t1.id), label: t1.title },
          { nodeType: 'theme', nodeId: String(t2.id), label: t2.title },
        ],
        why_key,
        created_at: new Date().toISOString(),
      }];
    }
    return [];
  }

  // Score each candidate
  const scored = candidates.map(({ entity, entityType }) => {
    const rawMomentum   = _rawMomentum(entity, momentumCtx);
    const alignment     = _alignmentScore(userProfile, entity);
    const proximity     = _proximityScore(userProfile.id, entity, entityType, memberships);
    const scarcity      = _scarcityScore(entity, rawMomentum);

    // Intersection count: how many user-intent signals does this candidate match?
    let intersectionCount = 0;
    const entityIdStr = String(entity.id);

    if (savedIds.has(entityIdStr)) intersectionCount++;
    if (repeatedNodes.some(n => n.nodeId === entityIdStr)) intersectionCount++;
    if (dailySuggestionTargetIds.has(entityIdStr)) intersectionCount++;
    if (entity.theme_id && visitedThemeIds.includes(String(entity.theme_id))) intersectionCount++;
    if (entity.theme_id && memberships.userThemeIds.has(String(entity.theme_id))) intersectionCount++;
    if (!dismissedIds.has(entityIdStr) && alignment > 0.5) intersectionCount++;

    const { score, confidence } = _combinationScore({
      alignment,
      momentum: _clamp01(rawMomentum / 5),  // normalize raw momentum loosely for input
      proximity,
      scarcity,
      intersectionCount,
    });

    // Find associated theme name
    const relatedTheme = entity.theme_id
      ? themeCircles.find(t => String(t.id) === String(entity.theme_id))
      : null;

    // Build proximity path
    const pathParts = [`user:${userProfile.id}`];
    if (proximity >= 0.9) pathParts.push('direct_member');
    else if (proximity >= 0.5) pathParts.push('connected_person', '→', 'member');
    else if (relatedTheme && memberships.userThemeIds.has(String(entity.theme_id))) {
      pathParts.push(`shared_theme:${relatedTheme.title}`);
    }
    pathParts.push(`${entityType}:${entity.id}`);

    return {
      entity,
      entityType,
      alignment,
      momentum: _clamp01(rawMomentum / 5),
      proximity,
      scarcity,
      score,
      confidence,
      intersectionCount,
      relatedTheme,
      pathStr: pathParts.join(' → '),
      matchedKeywords: _tokenize([
        ...(userProfile.interests || []),
        userProfile.skills || '',
      ].join(' ')).filter(t => _tokenize([
        entity.title || entity.name || '',
        entity.description || '',
        ...(entity.tags || []),
        ...(entity.required_skills || entity.skills || []),
      ].join(' ')).includes(t)).slice(0, 6),
    };
  });

  // --- Intersection gate ---
  // Combination section requires genuine convergence: ≥2 intent signals.
  // Exception: score > 0.80 may pass with intersectionCount=1, but confidence
  // is further reduced and the why payload is flagged as low-intersection.
  const COMBO_MIN_INTERSECTION = 2;
  const COMBO_BYPASS_SCORE     = 0.80;

  const gated = scored
    .filter(s => !dismissedIds.has(String(s.entity.id)))
    .filter(s => s.intersectionCount >= COMBO_MIN_INTERSECTION || s.score > COMBO_BYPASS_SCORE);

  // Penalise bypass items: halve the confidence delta above the floor
  for (const s of gated) {
    if (s.intersectionCount < COMBO_MIN_INTERSECTION) {
      s.confidence = _clamp01(s.confidence * 0.55);
      s._bypassedGate = true;
    }
  }

  // Sort: intersection-gate-passing items first, then by combined credibility
  const sorted = gated
    .sort((a, b) => {
      const credA = a.confidence * 0.6 + a.score * 0.4;
      const credB = b.confidence * 0.6 + b.score * 0.4;
      return credB - credA;
    })
    .slice(0, maxItems);

  return sorted.map(s => {
    const { entity, entityType, alignment, momentum, proximity, scarcity, score, confidence, relatedTheme, pathStr, matchedKeywords, intersectionCount } = s;
    const label = entity.title || entity.name || 'Untitled';
    const themeLabel = relatedTheme?.title || null;

    // Generate intersection-focused headline referencing actual convergence paths.
    // Prefer describing WHAT is converging, not making a recommendation.
    let headline;
    const proxLabel = proximity >= 0.9 ? 'your membership'
      : proximity >= 0.5 ? 'your network'
      : null;

    if (themeLabel && proxLabel) {
      // Theme + proximity path — clearest intersection
      headline = `${proxLabel.charAt(0).toUpperCase() + proxLabel.slice(1)} + rising activity in "${_trunc(themeLabel, 28)}" converges on "${_trunc(label, 35)}" — leverage point.`;
    } else if (themeLabel && intersectionCount >= 2) {
      headline = `"${_trunc(themeLabel, 30)}" + ${intersectionCount} tracked signals point to "${_trunc(label, 38)}".`;
    } else if (proxLabel && intersectionCount >= 2) {
      headline = `${intersectionCount} separate threads via ${proxLabel} converge on "${_trunc(label, 42)}".`;
    } else if (intersectionCount >= 2) {
      headline = `${intersectionCount} signals you've been tracking converge on "${_trunc(label, 45)}".`;
    } else {
      // bypass gate item — score is very high but intersection is thin; be honest
      headline = `High-fit ${entityType} outside your current intersection window: "${_trunc(label, 40)}".`;
    }

    const factors = [
      `Intersection signals: ${intersectionCount} (threshold: ${COMBO_MIN_INTERSECTION})`,
      `Alignment: ${Math.round(alignment * 100)}%`,
      `Momentum: ${Math.round(momentum * 100)}%`,
      `Proximity: ${Math.round(proximity * 100)}%`,
      `Scarcity: ${Math.round(scarcity * 100)}%`,
    ];
    if (s._bypassedGate) factors.push(`Gate bypass: score ${score.toFixed(2)} > ${COMBO_BYPASS_SCORE} threshold`);
    if (relatedTheme) factors.push(`Related theme: "${relatedTheme.title}"`);
    if (matchedKeywords.length) factors.push(`Matched keywords: ${matchedKeywords.join(', ')}`);

    const why_key = registerWhy({
      label: 'combo',
      factors,
      keywords: matchedKeywords,
      paths: [pathStr],
      signals: {
        activityHits: activityHitMap[entity.id] || 0,
        theme_activity_score: relatedTheme?.activity_score || null,
        intersectionCount,
        gateBypassed: s._bypassedGate || false,
      },
      scores: { alignment, momentum, proximity, scarcity, score, confidence },
    });

    const refs = [{ nodeType: entityType, nodeId: String(entity.id), label }];
    if (relatedTheme) refs.push({ nodeType: 'theme', nodeId: String(relatedTheme.id), label: relatedTheme.title });

    return {
      id: _itemId('combo', entityType, String(entity.id)),
      category: 'combo',
      headline,
      subhead: _trunc(entity.description, 80) || undefined,
      confidence,
      score,
      primary_refs: refs,
      why_key,
      created_at: new Date().toISOString(),
    };
  });
}

/**
 * Relationship-evidence-backed people recommendations.  The graph snapshot
 * already contains community and membership data, so this reuses that
 * deterministic evidence instead of introducing a second people ranker or
 * additional queries.
 */
function _buildPeopleWorthKnowing({ userProfile, community, projects, organizations, memberships, myIntents = [], nearifyMet = [], now = new Date(), maxItems }) {
  if (!userProfile || !Array.isArray(community)) return [];
  const projectById = new Map((projects || []).map(project => [String(project.id), project]));
  const organizationById = new Map((organizations || []).map(org => [String(org.id), org]));
  const activeContext = window.SynapseContext?.get?.() || null;
  const weights = {
    met_at_event: 6,
    answers_your_request: 3,
    active_context: 5,
    opportunity_reason: 5,
    shared_project: 5,
    mutual_connections: 4,
    shared_organization: 4,
    shared_skill: 2,
    shared_theme: 2,
  };

  // Nearify co-presence ("You're both at X") is not a reason: it would rest
  // on another member's attendance, which Nearify does not share (Nearify
  // review, 2026-12-07). Only the member's own presence is read above.
  //
  // Meeting someone is (met_at_event): an encounter both members' Nearify
  // choices allow the member to see, from People you met, in the last
  // MET_WINDOW_DAYS days. It prompts a follow-up; it is not a relationship,
  // a capability or consent to connect, and Connect still sends an ordinary
  // request the other person must accept.
  const metById = new Map((nearifyMet || []).map(met => [String(met.communityId), met]));
  // The member's own open requests ("looking for ..."), to say when someone
  // they met lists it as a skill. Others' requests are never read.
  const openRequests = (myIntents || [])
    .filter(intent => intent?.intent_type === 'seeking' && communityIntentEvidence(intent, { viewerId: userProfile.id, now }))
    .map(intent => String(intent.subject_label || '').trim())
    .filter(Boolean);

  // Stable identity for the current user: the canonical community record id
  // plus (when present) the auth user_id it's linked to. A duplicate/legacy
  // community row for the same human can carry a different `id` while
  // sharing the same `user_id`, so matching on id alone lets self slip
  // through eligibility — match on both.
  const userId = String(userProfile.id);
  const userAuthId = userProfile.user_id != null ? String(userProfile.user_id) : null;

  const candidates = [];
  for (const person of community) {
    if (!person?.id) continue;
    const personId = String(person.id);
    const personAuthId = person.user_id != null ? String(person.user_id) : null;
    const isSelf = personId === userId || (userAuthId != null && personAuthId === userAuthId);
    if (isSelf) continue;
    // A request already waits between you (either direction): it is answered
    // or awaited, not an introduction.
    if (memberships.pendingCommunityIds?.has(personId)) continue;
    const sharedProjectIds = [...(memberships.userProjectIds || [])]
      .filter(projectId => memberships.projectMemberIds.get(projectId)?.has(personId));
    const sharedOrgIds = [...(memberships.userOrgIds || [])]
      .filter(orgId => memberships.orgMemberIds.get(orgId)?.has(personId));
    const sharedProjects = sharedProjectIds.map(id => projectById.get(id)).filter(Boolean);
    const sharedOrganizations = sharedOrgIds.map(id => organizationById.get(id)).filter(Boolean);
    const connectionStatus = memberships.connectedCommunityIds.has(personId) ? 'accepted' : null;

    const evidence = getRelationshipEvidence({
      currentUserProfile: userProfile,
      personProfile: person,
      connectionStatus,
      mutualConnections: [],
      sharedProjects,
      sharedOrganizations,
      activeContext,
    });
    const meaningful = (evidence?.reasons || []).filter(reason =>
      Object.prototype.hasOwnProperty.call(weights, reason.category)
    );
    const met = metById.get(personId);
    if (met) {
      meaningful.push({
        category: 'met_at_event',
        label: 'Met at an event',
        detail: met.eventName ? `You met at ${met.eventName}` : 'You met at a recent event',
        evidence: nearifyEncounterEvidence(met, { viewerId: userId }),
      });
      for (const request of openRequests) {
        const skill = _listedPhrases(person.skills).find(phrase => _phraseMatches(_tokenize(request), phrase));
        if (!skill) continue;
        meaningful.push({
          category: 'answers_your_request',
          label: 'Lists what you asked for',
          detail: `Lists ${_trunc(skill, 30)}, which you asked for (not verified)`,
          evidence: listedSkillEvidence(person, skill),
        });
        break;
      }
    }


    if (!meaningful.length) continue;
    // Teammates whose only evidence is the project you share already work
    // together: nothing new to suggest.
    if (sharedProjects.length && meaningful.every(reason => reason.category === 'shared_project')) continue;
    // Existing relationships stay (the reasons can still be useful) but are
    // marked, so no surface offers them as a new introduction.
    const relationship = connectionStatus === 'accepted' ? 'connected' : sharedProjects.length ? 'teammate' : null;

    // Surface the highest-weight reasons first (e.g. a live shared event
    // ahead of a static shared skill), so the explanation leads with the
    // most compelling/time-sensitive evidence.
    meaningful.sort((a, b) => (weights[b.category] || 0) - (weights[a.category] || 0));

    const score = meaningful.reduce((sum, reason) => sum + (weights[reason.category] || 0), 0);
    const summaries = meaningful.slice(0, 2).map(reason => {
      if (reason.category === 'shared_skill') {
        const skills = String(reason.detail || '').split(',').map(value => value.trim()).filter(Boolean);
        return skills.length ? `${skills.length} shared skill${skills.length === 1 ? '' : 's'}` : 'Shared skills';
      }
      return String(reason.detail || reason.label || '').trim();
    }).filter(Boolean);
    // Strangers are "First L."; connections and teammates already know them.
    const label = _shownName(person.name || person.full_name || person.username, !!relationship, 'Community member');
    const why_key = registerWhy({
      label: 'person',
      factors: meaningful.map(reason => `${reason.label || reason.category}: ${reason.detail || 'supported relationship evidence'}`),
      keywords: _tokenize([label, person.role, person.skills, person.interests].flat().join(' ')).slice(0, 8),
      paths: meaningful.map(reason => reason.category),
      signals: { evidenceCount: meaningful.length, directConnection: connectionStatus === 'accepted' },
      scores: { evidence: _clamp01(score / 10) },
    });
    if (relationship) summaries.unshift(relationship === 'connected' ? 'Already connected' : 'Already working together');
    candidates.push({
      id: _itemId('person', personId),
      category: 'person',
      relationship,
      headline: label,
      subhead: summaries.join(' · '),
      // The same evidence as the subhead, labelled, so Home can say which
      // kind of reason it is ("Shared interest: …").
      reasons: meaningful.slice(0, 2).map(reason => ({ category: reason.category, label: reason.label || null, detail: reason.detail || null, ...(reason.evidence ? { evidence: reason.evidence } : {}) })),
      confidence: _clamp01(0.45 + Math.min(score, 10) * 0.05),
      score,
      primary_refs: [{ nodeType: 'person', nodeId: personId, label }],
      why_key,
      created_at: new Date().toISOString(),
      // Canonical identity for dedup below; stripped before returning.
      _dedupeKey: personAuthId || personId,
    });
  }

  // A duplicate community row for the same real person (same auth user_id,
  // different community id) can independently pass eligibility above and
  // generate a second candidate. Collapse those to one card, keeping the
  // strongest-evidence (highest score) representation.
  const bestByIdentity = new Map();
  for (const candidate of candidates) {
    const existing = bestByIdentity.get(candidate._dedupeKey);
    if (!existing || candidate.score > existing.score) {
      bestByIdentity.set(candidate._dedupeKey, candidate);
    }
  }

  return [...bestByIdentity.values()]
    .map(({ _dedupeKey, ...candidate }) => candidate)
    // New introductions before people the member already knows.
    .sort((a, b) => Number(!!a.relationship) - Number(!!b.relationship) || b.score - a.score || a.headline.localeCompare(b.headline))
    .slice(0, maxItems);
}

// Home's "Ways to join in" shows only invitations with a reason about the
// member: terms they listed themselves (skills, interests) or people they
// know. Recent activity alone is not a reason.
function _listedTermMatches(userProfile, entityText) {
  const listed = new Set(_tokenize([userProfile?.skills, userProfile?.interests].flat().filter(Boolean).join(' ')));
  if (!listed.size) return [];
  return [...new Set(_tokenize(entityText))].filter(term => listed.has(term));
}

// The skills a project or opportunity lists as needed, as Home shows them
// (the community list and the member's matches use the same rule).
function _listedNeeds(value) {
  return (Array.isArray(value) ? value : []).map(skill => String(skill).trim()).filter(Boolean).slice(0, 3);
}

function _connectedCount(memberships, ids) {
  let count = 0;
  for (const id of ids) if (memberships?.connectedCommunityIds?.has(String(id))) count++;
  return count;
}

function _opportunityInvitationReason({ opp, orgLabel, matchedKeywords, memberships }) {
  const reasons = [];
  if (matchedKeywords.length) reasons.push(`Matches what you listed: ${matchedKeywords.slice(0, 3).join(', ')}`);
  const orgId = opp.organization_id ? String(opp.organization_id) : null;
  if (orgId && memberships?.userOrgIds?.has(orgId)) reasons.push(`From ${orgLabel || 'an organization'} you belong to`);
  else if (orgId && _connectedCount(memberships, memberships?.orgMemberIds?.get(orgId) || [])) reasons.push(`Someone you’re connected to is at ${orgLabel || 'this organization'}`);
  if (opp.theme_id && memberships?.userThemeIds?.has(String(opp.theme_id))) reasons.push('Part of a theme you’re in');
  return reasons.length ? reasons.slice(0, 2).join(' · ') : null;
}

/**
 * 4b) projects_for_you — projects the member could join.
 *
 * Open to collaborators (the open statuses in project-semantics.js), not
 * created or joined by the member or waiting on their request, and with a
 * reason about them: terms they listed, or someone they're connected to on
 * the team.
 */
const _JOINABLE_PROJECT_STATUSES = new Set(['active', 'in-progress', 'open', 'recruiting']);

function _buildProjectsForYou({ userProfile, projects, memberships, maxItems }) {
  if (!userProfile?.id || !Array.isArray(projects)) return [];
  const me = String(userProfile.id);

  const scored = projects.map(project => {
    if (!project?.id || !project.title) return null;
    const id = String(project.id);
    if (!_JOINABLE_PROJECT_STATUSES.has(project.status)) return null;
    if (project.creator_id != null && String(project.creator_id) === me) return null;
    // A member, or a request to join already waiting.
    if (memberships?.userProjectIds?.has(id)) return null;

    const terms = _listedTermMatches(userProfile, [
      project.title, project.description, ...(project.tags || []), ...(project.required_skills || []),
    ].filter(Boolean).join(' '));
    const team = new Set(memberships?.projectTeamIds?.get(id) || []);
    if (project.creator_id != null) team.add(String(project.creator_id));
    const connected = _connectedCount(memberships, team);
    if (!terms.length && !connected) return null;

    const reasons = [];
    if (terms.length) reasons.push(`Matches what you listed: ${terms.slice(0, 3).join(', ')}`);
    if (connected) reasons.push(connected === 1 ? 'Someone you’re connected to is on this project' : `${connected} people you’re connected to are on this project`);
    const score = _clamp01(Math.min(terms.length, 3) / 3 * 0.6 + (connected ? 0.4 : 0));
    return { project, terms, connected, reasons, score };
  }).filter(Boolean);

  return scored
    .sort((a, b) => b.score - a.score || String(a.project.title).localeCompare(String(b.project.title)))
    .slice(0, maxItems)
    .map(({ project, terms, connected, reasons, score }) => {
      const label = project.title;
      const why_key = registerWhy({
        label: 'project',
        factors: [
          terms.length ? `Matches your listed skills or interests: ${terms.join(', ')}` : null,
          connected ? `Connections on the team: ${connected}` : null,
          `Status: ${project.status}`,
        ].filter(Boolean),
        keywords: terms.slice(0, 5),
        paths: [],
        signals: { connected },
        scores: { score },
      });
      return {
        id: _itemId('project', String(project.id)),
        category: 'project',
        headline: `"${_trunc(label, 55)}" could use you.`,
        subhead: reasons[0],
        invitation_reason: reasons.join(' · '),
        // What the project lists as needed, as the community list gives it,
        // so Home can say which of them the member lists ("You list Python").
        needs: _listedNeeds(project.required_skills),
        confidence: _clamp01(0.4 + score * 0.55),
        score,
        primary_refs: [{ nodeType: 'project', nodeId: String(project.id), label }],
        why_key,
        created_at: new Date().toISOString(),
      };
    });
}

/**
 * 4d) capability_evidence — what Capability Memory records, labelled.
 *
 * Two kinds of item, both built through evidence-adapter.js so each carries
 * its evidence level, source, permission basis, visibility and expiry:
 *   - the member's own attempts (at most 2): what they tried and whether the
 *     result is self-reported or verified by the package's author
 *   - shared playbooks (capability packages) that match terms the member
 *     listed, labelled by the package's own evidence status
 * A package is evidence about a method, not about its author; a match on
 * listed terms is a declared-interest match, not a capability claim. Other
 * members' attempts and private packages never appear here.
 */
const CAPABILITY_ATTEMPT_ITEMS = 2;

function _attemptTasksAllDone(attempt, attemptTasks) {
  if (attempt?.outcome_status !== 'planned' && attempt?.outcome_status !== 'in_progress') return false;
  const taskIds = Array.isArray(attempt.task_ids) ? attempt.task_ids.map(String) : [];
  if (!taskIds.length) return false;
  const done = new Set((attemptTasks || []).filter(task => task?.id && task.completed_at).map(task => String(task.id)));
  return taskIds.every(id => done.has(id));
}

const _ATTEMPT_COPY = {
  planned:       (title) => ({ headline: `You planned to try "${title}".`, subhead: 'Not started · self-reported' }),
  in_progress:   (title) => ({ headline: `You're trying "${title}".`, subhead: 'In progress · self-reported' }),
  not_succeeded: (title) => ({ headline: `You tried "${title}"; it didn't work out this time.`, subhead: 'Self-reported result' }),
};

function _attemptCopy(attempt, title) {
  const outcome = attempt.outcome_status;
  const verification = attempt.verification_status;
  if (verification === 'rejected') {
    return { headline: `Your result with "${title}" was not confirmed.`, subhead: "The playbook's author did not verify it" };
  }
  if (outcome === 'succeeded') {
    return verification === 'verified'
      ? { headline: `Your success with "${title}" was verified.`, subhead: "Verified by the playbook's author" }
      : { headline: `You reported success with "${title}".`, subhead: "Self-reported · not yet verified by the playbook's author" };
  }
  return (_ATTEMPT_COPY[outcome] || _ATTEMPT_COPY.planned)(title);
}

function _buildCapabilityEvidence({ userProfile, capabilityPackages, capabilityAttempts, attemptTasks, community, projects, maxItems }) {
  if (!userProfile?.id) return [];
  const me = String(userProfile.id);
  const projectTitles = new Map((projects || []).filter(project => project?.id).map(project => [String(project.id), project.title || null]));
  const projectRef = (projectId) => (projectId ? [{ nodeType: 'project', nodeId: String(projectId), label: projectTitles.get(String(projectId)) || null }] : []);
  const visiblePackages = new Map();
  for (const pkg of capabilityPackages || []) {
    const evidence = capabilityPackageEvidence(pkg, { viewerId: me });
    if (evidence) visiblePackages.set(String(pkg.id), { pkg, evidence });
  }
  const memberNames = new Map((community || []).filter(person => person?.id).map(person => [String(person.id), person.name]));
  const createdAt = new Date().toISOString();
  const items = [];

  // Own attempts: newest first, one per package.
  const triedPackageIds = new Set();
  for (const attempt of capabilityAttempts || []) {
    const evidence = capabilityAttemptEvidence(attempt, { viewerId: me });
    if (!evidence) continue;
    const packageId = String(attempt.capability_id);
    if (triedPackageIds.has(packageId)) continue;
    triedPackageIds.add(packageId);
    const visible = visiblePackages.get(packageId);
    if (!visible) continue; // the package is no longer visible to the member
    // An open attempt whose tasks are all done is shown once, in
    // completed_work ("Record how it went"), not here as well.
    if (_attemptTasksAllDone(attempt, attemptTasks)) continue;
    if (items.length >= CAPABILITY_ATTEMPT_ITEMS) continue;
    const title = _trunc(visible.pkg.title, 48);
    const { headline, subhead } = _attemptCopy(attempt, title);
    const why_key = registerWhy({
      label: 'capability_attempt',
      factors: [
        `Evidence level: ${evidence.level.replace(/_/g, ' ')}`,
        `Outcome: ${evidence.provenance.outcomeStatus.replace(/_/g, ' ')}`,
        `Verification: ${evidence.provenance.verificationStatus.replace(/_/g, ' ')}`,
        'Source: your Capability Memory attempt',
        'Visible to you and the playbook\'s author',
      ],
      keywords: [],
      paths: ['capability_memory'],
      signals: { level: evidence.level },
      scores: {},
    });
    items.push({
      id: _itemId('capability_attempt', String(attempt.id)),
      category: 'capability_attempt',
      headline,
      subhead,
      evidence,
      confidence: 1,
      score: 1 + evidenceRank(evidence.level),
      primary_refs: projectRef(attempt.project_id),
      why_key,
      created_at: createdAt,
    });
  }

  // Shared playbooks that match what the member listed, strongest evidence
  // first. Never the member's own packages or ones they already tried.
  const suggestions = [];
  for (const [packageId, { pkg, evidence }] of visiblePackages) {
    if (evidence.permissionBasis !== 'shared_by_author') continue;
    if (triedPackageIds.has(packageId)) continue;
    const terms = _listedTermMatches(userProfile, [pkg.title, pkg.goal, pkg.summary].filter(Boolean).join(' '));
    if (!terms.length) continue;
    suggestions.push({ pkg, evidence, terms });
  }
  suggestions.sort((a, b) =>
    evidenceRank(b.evidence.level) - evidenceRank(a.evidence.level)
    || b.terms.length - a.terms.length
    || String(a.pkg.title).localeCompare(String(b.pkg.title)));

  for (const { pkg, evidence, terms } of suggestions) {
    if (items.length >= maxItems) break;
    const evidenceLabel = PACKAGE_EVIDENCE_LABEL[evidence.level] || PACKAGE_EVIDENCE_LABEL.declared;
    const author = memberNames.get(String(pkg.creator_id)) || 'a member';
    const why_key = registerWhy({
      label: 'capability_package',
      factors: [
        `Matches what you listed: ${terms.join(', ')}`,
        `Evidence: ${evidenceLabel} (about the playbook, not about any person)`,
        `Shared with the community by ${author}`,
        'Source: Capability Memory',
      ],
      keywords: terms.slice(0, 5),
      paths: ['capability_memory'],
      signals: { level: evidence.level },
      scores: {},
    });
    items.push({
      id: _itemId('capability_package', String(pkg.id)),
      category: 'capability_package',
      headline: `A shared playbook may help: "${_trunc(pkg.title, 50)}"`,
      subhead: `${evidenceLabel} · Matches what you listed: ${terms.slice(0, 3).join(', ')}`,
      evidence,
      confidence: _clamp01(0.3 + evidenceRank(evidence.level) * 0.1),
      score: evidenceRank(evidence.level) + Math.min(terms.length, 3) / 3,
      primary_refs: projectRef(pkg.project_id),
      why_key,
      created_at: createdAt,
    });
  }
  return items.slice(0, maxItems);
}

/**
 * 4e) needs_and_offers — the member's own stated needs and offers, matched
 * against things the brief already reads under their permissions:
 *   seeking  -> members who list that skill (declared, not verified) and
 *               shared playbooks (Capability Memory)
 *   offering -> open projects and opportunities that list it as a need
 * Only the member's own intents are used (get_my_community_intents); an
 * intent's expiry is carried into the item and expired intents are dropped.
 * A listed skill is a declaration, never presented as capability.
 */
// "First L." for members the viewer is not connected to, as search,
// Explore and the profile preview show them; full names only for accepted
// connections (and, where noted, teammates).
function _shownName(rawName, knowsThem, fallback = 'A member') {
  const full = String(rawName || '').trim();
  if (!full) return fallback;
  if (knowsThem) return full;
  // The last word that starts with a letter, so "Riley (fixture)" or
  // "Dana Cruz (she/her)" still reads as a name.
  const parts = full.split(/\s+/).filter(Boolean);
  const last = parts.slice(1).reverse().find(part => /^\p{L}/u.test(part));
  return last ? `${parts[0]} ${last[0].toUpperCase()}.` : parts[0];
}

const NEEDS_MATCH_NAMES = 2;

function _listedPhrases(value) {
  if (!value) return [];
  const list = Array.isArray(value) ? value : String(value).split(/[,;|\n]+/);
  return list.map(item => String(item || '').trim()).filter(Boolean);
}

// A phrase matches a subject when one's meaningful words all appear in the
// other ("Product design" matches "product design", "UX and product design").
function _phraseMatches(subjectTokens, phrase) {
  const phraseTokens = _tokenize(phrase);
  if (!subjectTokens.length || !phraseTokens.length) return false;
  const words = new Set(phraseTokens);
  const subject = new Set(subjectTokens);
  return subjectTokens.every(token => words.has(token)) || phraseTokens.every(token => subject.has(token));
}

function _textContains(subjectTokens, text) {
  if (!subjectTokens.length) return false;
  const words = new Set(_tokenize(text));
  return subjectTokens.every(token => words.has(token));
}

function _buildNeedsAndOffers({ userProfile, myIntents, community, projects, opportunities, capabilityPackages, memberships, now = new Date(), maxItems }) {
  if (!userProfile?.id || !Array.isArray(myIntents) || !myIntents.length) return [];
  const me = String(userProfile.id);
  const myAuth = userProfile.user_id != null ? String(userProfile.user_id) : null;
  const createdAt = new Date().toISOString();
  const items = [];

  for (const intent of myIntents) {
    const evidence = communityIntentEvidence(intent, { viewerId: me, now });
    if (!evidence) continue;
    const label = String(intent.subject_label || '').trim();
    const subjectTokens = _tokenize(label);
    if (!subjectTokens.length) continue;
    const matches = [];

    if (intent.intent_type === 'seeking') {
      for (const person of community || []) {
        if (!person?.id || String(person.id) === me || (myAuth && String(person.user_id) === myAuth)) continue;
        const skill = _listedPhrases(person.skills).find(phrase => _phraseMatches(subjectTokens, phrase));
        if (!skill) continue;
        const connected = !!memberships?.connectedCommunityIds?.has(String(person.id));
        matches.push({ type: 'person', id: String(person.id), label: _shownName(person.name, connected), evidence: listedSkillEvidence(person, skill),
          connected });
      }
      matches.sort((a, b) => Number(b.connected) - Number(a.connected) || a.label.localeCompare(b.label));
      for (const pkg of capabilityPackages || []) {
        const pkgEvidence = capabilityPackageEvidence(pkg, { viewerId: me });
        if (!pkgEvidence || pkgEvidence.permissionBasis !== 'shared_by_author') continue;
        if (!_textContains(subjectTokens, [pkg.title, pkg.goal, pkg.summary].filter(Boolean).join(' '))) continue;
        matches.push({ type: 'capability_package', id: String(pkg.id), label: pkg.title, evidence: pkgEvidence });
      }
    } else {
      for (const project of projects || []) {
        if (!project?.id || !project.title || !_JOINABLE_PROJECT_STATUSES.has(project.status)) continue;
        if (project.creator_id != null && String(project.creator_id) === me) continue;
        if (memberships?.userProjectIds?.has(String(project.id))) continue;
        const need = _listedPhrases(project.required_skills).find(phrase => _phraseMatches(subjectTokens, phrase))
          || (_textContains(subjectTokens, [project.title, project.description].filter(Boolean).join(' ')) ? label : null);
        if (!need) continue;
        matches.push({ type: 'project', id: String(project.id), label: project.title, evidence: statedNeedEvidence(project, { table: 'projects', need }) });
      }
      for (const opp of opportunities || []) {
        if (!opp?.id || !opp.title) continue;
        if (opp.posted_by != null && String(opp.posted_by) === me) continue;
        if (opp.organization_id && memberships?.userManagedOrgIds?.has(String(opp.organization_id))) continue;
        const need = _listedPhrases(opp.skills).find(phrase => _phraseMatches(subjectTokens, phrase))
          || (_textContains(subjectTokens, [opp.title, opp.description].filter(Boolean).join(' ')) ? label : null);
        if (!need) continue;
        matches.push({ type: 'opportunity', id: String(opp.id), label: opp.title, evidence: statedNeedEvidence(opp, { table: 'opportunities', need }) });
      }
    }
    if (!matches.length) continue;

    const people = matches.filter(m => m.type === 'person');
    const parts = [];
    if (people.length) {
      const names = people.slice(0, NEEDS_MATCH_NAMES).map(m => m.label);
      const more = people.length - names.length;
      parts.push(`${names.join(', ')}${more > 0 ? ` and ${more} more` : ''} list${people.length === 1 ? 's' : ''} it as a skill (not verified)`);
    }
    const pkg = matches.find(m => m.type === 'capability_package');
    if (pkg) parts.push(`Shared playbook: "${_trunc(pkg.label, 40)}" (${PACKAGE_EVIDENCE_LABEL[pkg.evidence.level] || PACKAGE_EVIDENCE_LABEL.declared})`);
    const project = matches.find(m => m.type === 'project');
    if (project) parts.push(`Project that lists it: "${_trunc(project.label, 40)}"`);
    const opp = matches.find(m => m.type === 'opportunity');
    if (opp) parts.push(`Open opportunity: "${_trunc(opp.label, 40)}"`);
    if (evidence.expiresAt) parts.push(`Your ${intent.intent_type === 'seeking' ? 'request' : 'offer'} is open until ${String(evidence.expiresAt).slice(0, 10)}`);

    const top = matches.find(m => m.type === 'person' || m.type === 'project' || m.type === 'opportunity');
    const why_key = registerWhy({
      label: intent.intent_type === 'seeking' ? 'stated_need' : 'stated_offer',
      factors: [
        `You said: ${intent.intent_type === 'seeking' ? 'looking for' : 'can help with'} ${label}`,
        ...matches.slice(0, 4).map(m => `${m.label}: ${m.evidence.kind.replace(/_/g, ' ')} (${m.evidence.level.replace(/_/g, ' ')})`),
        'Uses only your own request or offer; others’ requests are not read',
        evidence.expiresAt ? `Expires: ${evidence.expiresAt}` : 'No expiry set',
      ],
      keywords: subjectTokens.slice(0, 5),
      paths: ['community_intents'],
      signals: { matches: matches.length },
      scores: {},
    });
    items.push({
      id: _itemId(evidence.kind, String(intent.id)),
      category: evidence.kind,
      headline: intent.intent_type === 'seeking' ? `You're looking for ${_trunc(label, 50)}.` : `You offered to help with ${_trunc(label, 45)}.`,
      subhead: parts.slice(0, 2).join(' · '),
      evidence,
      matches: matches.slice(0, 6).map(({ type, id, label: matchLabel, evidence: matchEvidence }) => ({ type, id, label: matchLabel, evidence: matchEvidence })),
      expires_at: evidence.expiresAt,
      confidence: 0.5,
      score: matches.length,
      primary_refs: top ? [{ nodeType: top.type, nodeId: top.id, label: top.label }] : [],
      why_key,
      created_at: createdAt,
    });
  }
  return items.sort((a, b) => b.score - a.score).slice(0, maxItems);
}

/**
 * 4f) completed_work — work the member's projects marked done.
 *   - an open Capability Memory attempt whose tasks are all done: a prompt
 *     to record how it went (closing the loop the attempt started)
 *   - per project, tasks assigned to the member and marked done in the last
 *     COMPLETED_WORK_WINDOW_DAYS days
 * Source: project_tasks only (completed_at is set by the database). A
 * completed task is "completed" evidence recorded by the team, never a
 * verified contribution; activity_log is never used.
 */
const COMPLETED_WORK_WINDOW_DAYS = 30;

function _buildCompletedWork({ userProfile, myCompletedTasks, attemptTasks, capabilityAttempts, capabilityPackages, projects, maxItems }) {
  if (!userProfile?.id) return [];
  const me = String(userProfile.id);
  const projectTitles = new Map((projects || []).filter(project => project?.id).map(project => [String(project.id), project.title || null]));
  const createdAt = new Date().toISOString();
  const items = [];

  // 1. Attempts ready for an outcome.
  const packageTitles = new Map();
  for (const pkg of capabilityPackages || []) {
    if (capabilityPackageEvidence(pkg, { viewerId: me })) packageTitles.set(String(pkg.id), pkg.title);
  }
  const seenPackages = new Set();
  for (const attempt of capabilityAttempts || []) {
    const evidence = capabilityAttemptEvidence(attempt, { viewerId: me });
    if (!evidence) continue;
    if (attempt.outcome_status !== 'planned' && attempt.outcome_status !== 'in_progress') continue;
    if (!_attemptTasksAllDone(attempt, attemptTasks)) continue;
    const taskIds = attempt.task_ids.map(String);
    const packageId = String(attempt.capability_id);
    const title = packageTitles.get(packageId);
    if (!title || seenPackages.has(packageId)) continue;
    seenPackages.add(packageId);
    const why_key = registerWhy({
      label: 'capability_attempt_ready',
      factors: [
        `All ${taskIds.length} task${taskIds.length === 1 ? '' : 's'} from this attempt are marked done on the project`,
        'Your attempt is still open in Capability Memory (self-reported)',
        'Recording the outcome is how a playbook gains evidence',
      ],
      keywords: [],
      paths: ['capability_memory', 'project_tasks'],
      signals: { tasks: taskIds.length },
      scores: {},
    });
    items.push({
      id: _itemId('capability_attempt_ready', String(attempt.id)),
      category: 'capability_attempt_ready',
      headline: `Every task from "${_trunc(title, 45)}" is done. Record how it went.`,
      subhead: `${taskIds.length} task${taskIds.length === 1 ? '' : 's'} marked done · your result stays self-reported until the playbook's author verifies it`,
      evidence,
      confidence: 1,
      score: 10,
      primary_refs: attempt.project_id ? [{ nodeType: 'project', nodeId: String(attempt.project_id), label: projectTitles.get(String(attempt.project_id)) || null }] : [],
      why_key,
      created_at: createdAt,
    });
  }

  // 2. Completed tasks assigned to the member, grouped by project.
  const byProject = new Map();
  for (const task of myCompletedTasks || []) {
    const evidence = completedTaskEvidence(task, { viewerId: me });
    if (!evidence || task.project_id == null) continue;
    const key = String(task.project_id);
    if (!byProject.has(key)) byProject.set(key, []);
    byProject.get(key).push({ task, evidence });
  }
  const groups = [...byProject.entries()]
    .map(([projectId, rows]) => ({ projectId, rows: rows.sort((a, b) => String(b.task.completed_at).localeCompare(String(a.task.completed_at))) }))
    .sort((a, b) => b.rows.length - a.rows.length || String(b.rows[0].task.completed_at).localeCompare(String(a.rows[0].task.completed_at)));
  for (const { projectId, rows } of groups) {
    const projectTitle = projectTitles.get(projectId);
    const count = rows.length;
    const where = projectTitle ? `on "${_trunc(projectTitle, 45)}"` : 'on a project';
    const why_key = registerWhy({
      label: 'completed_work',
      factors: [
        `${count} task${count === 1 ? '' : 's'} assigned to you marked done in the last ${COMPLETED_WORK_WINDOW_DAYS} days`,
        'Source: the project’s task list (completion time set by the database)',
        'Any project team member can mark a task done, so this is not independent verification',
        'Visible to the project team',
      ],
      keywords: [],
      paths: ['project_tasks'],
      signals: { completed: count },
      scores: {},
    });
    items.push({
      id: _itemId('completed_work', projectId),
      category: 'completed_work',
      headline: `You finished ${count} task${count === 1 ? '' : 's'} ${where} in the last ${COMPLETED_WORK_WINDOW_DAYS} days.`,
      subhead: `Latest: "${_trunc(rows[0].task.title || 'a task', 50)}" · marked done on the project's task list`,
      evidence: rows[0].evidence,
      supporting_evidence: rows.slice(1, 10).map(row => row.evidence),
      confidence: 1,
      score: count,
      primary_refs: [{ nodeType: 'project', nodeId: projectId, label: projectTitle || null }],
      why_key,
      created_at: createdAt,
    });
  }
  return items.slice(0, maxItems);
}

/**
 * 4g) collaboration — the member's own HPOE collaborations (pair-private),
 * one item per collaboration at its current stage, each with the one next
 * step and an action that opens that collaboration on Home:
 *   invited (incoming)            -> review the invitation
 *   accepted                      -> record that you started
 *   started, you have not confirmed -> confirm the first action
 *   started, you confirmed         -> waiting for your collaborator
 *   both confirmed, no outcome     -> record what came out of it
 *   outcome proposed by the other  -> confirm the outcome
 *   outcome proposed by you        -> waiting for your collaborator
 *   outcome confirmed by both      -> done (bilateral confirmation)
 * Built only from the consent-checked HPOE functions (see _fetchHpoe).
 * Never aggregated, never in the community summary, never about anyone
 * other than the member and their collaborator; outcome descriptions are
 * never copied into the brief.
 */
function _hpoeRecipeTitle(key) {
  const title = typeof window !== 'undefined' ? window.HPOECollaboration?.recipeTitle?.(key) : null;
  return title || 'a collaboration idea';
}

// The outcome to act on for one collaboration: a confirmed one, else the
// first proposal.
function _hpoeOutcomeFor(outcomes, collaborationId) {
  const rows = (outcomes || []).filter(outcome => outcome?.proposal_id && String(outcome.collaboration_id) === String(collaborationId));
  return rows.find(outcome => outcome.confirmed === true) || rows[0] || null;
}

function _buildCollaboration({ userProfile, hpoe, community, maxItems }) {
  if (!userProfile?.id || !hpoe?.status?.enrolled) return [];
  const me = String(userProfile.id);
  const canAct = hpoe.status.eligible === true;
  const outcomesEnabled = hpoe.outcomesEnabled === true;
  const names = new Map((community || []).filter(person => person?.id).map(person => [String(person.id), person.name]));
  const createdAt = new Date().toISOString();
  const items = [];
  const why = (factors, level) => registerWhy({
    label: 'collaboration',
    factors: [...factors, 'Source: your voluntary collaboration (HPOE pilot)', 'Visible only to you and your collaborator'],
    keywords: [],
    paths: ['hpoe'],
    signals: { level },
    scores: {},
  });
  // focus: which existing control the collaboration panel focuses: 'propose'
  // (the outcome description), 'confirm' (Confirm outcome) or 'reuse' (Report
  // reuse). Without it, the collaboration's heading.
  const open = (row, label, focus = null) => (canAct ? { type: 'hpoe_open', collaborationId: String(row.id), label, ...(focus ? { focus } : {}) } : null);

  for (const row of hpoe.collaborations || []) {
    if (!row?.id) continue;
    const title = _trunc(_hpoeRecipeTitle(row.recipe), 45);
    const peerName = row.peer_profile_id != null ? names.get(String(row.peer_profile_id)) || null : null;
    const withPeer = peerName ? `With ${peerName} · ` : '';
    const refs = row.peer_profile_id != null ? [{ nodeType: 'person', nodeId: String(row.peer_profile_id), label: peerName }] : [];
    const push = (stage, fields) => items.push({
      id: _itemId(`collaboration_${stage}`, String(row.id)),
      category: `collaboration_${stage}`,
      stage,
      collaboration_id: String(row.id),
      collaboration_title: title,
      // Peer identity follows the existing invitation anonymity rule.
      collaboration_peer: stage === 'invitation' ? null : peerName,
      confidence: 1,
      created_at: createdAt,
      ...fields,
    });

    if (row.phase === 'invited') {
      if (row.incoming !== true) continue; // your own sent invitation needs nothing from you
      push('invitation', {
        headline: `A connection invited you to explore "${title}".`,
        subhead: 'Review it to accept or decline · accepting opens contact with them',
        evidence: null,
        provenance: { source: 'hpoe', sourceTable: 'hpoe_collaboration', sourceId: String(row.id), permissionBasis: 'hpoe_pilot_opt_in', visibility: 'you_and_collaborator', expiresAt: null },
        action: open(row, 'Review invitation'),
        score: 6,
        primary_refs: [], // nobody is named before the invitation is accepted
        why_key: why(['You were invited by a connection who also opted in'], null),
      });
      continue;
    }

    const evidence = hpoeCollaborationEvidence(row, { viewerId: me });
    if (!evidence) continue; // declined or unknown stages need nothing

    if (row.phase === 'accepted') {
      push('start', {
        headline: `You both agreed to explore "${title}". When you begin, record that you started.`,
        subhead: `${withPeer}agreed, not started yet`,
        evidence,
        action: open(row, 'Record that we started'),
        score: 5,
        primary_refs: refs,
        why_key: why(['You and your collaborator both accepted', 'Nobody has recorded starting yet'], evidence.level),
      });
    } else if (row.phase === 'started' && row.jointly_confirmed !== true && row.own_confirmed !== true) {
      push('confirm', {
        headline: `When the first action of "${title}" is done, confirm it.`,
        subhead: `${withPeer}it counts once you both confirm`,
        evidence,
        action: open(row, 'Confirm the first action'),
        score: 4,
        primary_refs: refs,
        why_key: why(['You both started this collaboration', 'You have not confirmed the first action yet'], evidence.level),
      });
    } else if (row.phase === 'started' && row.jointly_confirmed !== true) {
      push('waiting', {
        headline: `You confirmed the first action of "${title}".`,
        subhead: `${withPeer}waiting for ${peerName || 'your collaborator'} to confirm too`,
        evidence,
        action: null,
        score: 1,
        primary_refs: refs,
        why_key: why(['You confirmed the first action', 'Your collaborator has not confirmed yet'], evidence.level),
      });
    } else if (row.jointly_confirmed === true) {
      const outcome = outcomesEnabled ? _hpoeOutcomeFor(hpoe.outcomes, row.id) : null;
      const outcomeEvidence = outcome ? hpoeOutcomeEvidence(outcome, { viewerId: me }) : null;
      const both = `You${peerName ? ` and ${peerName}` : ' and your collaborator'} both confirmed the first action of "${_trunc(title, 40)}".`;
      const base = { evidence, primary_refs: refs, supporting_evidence: outcomeEvidence ? [outcomeEvidence] : [] };
      if (outcomesEnabled && !outcome) {
        push('outcome', {
          ...base,
          headline: both,
          subhead: 'Next: record what came out of it, a reusable asset or a capability you practiced',
          action: open(row, 'Record what came out of it', 'propose'),
          score: 3,
          why_key: why(['Each of you confirmed the first action separately', 'No outcome has been recorded yet'], evidence.level),
        });
      } else if (outcome && outcome.confirmed !== true && outcome.own_proposal !== true) {
        push('outcome_confirm', {
          ...base,
          headline: `${peerName || 'Your collaborator'} proposed an outcome of "${_trunc(title, 40)}". Confirm it if you agree.`,
          subhead: 'An outcome counts once you both confirm it',
          action: open(row, 'Review the outcome', 'confirm'),
          // Someone is waiting on you: ranked just after an invitation and
          // above your own next steps, so the section's cap keeps it.
          score: 5.5,
          why_key: why(['Your collaborator proposed a reusable outcome', 'You have not confirmed it yet'], outcomeEvidence?.level || evidence.level),
        });
      } else if (outcome && outcome.confirmed !== true) {
        push('outcome_waiting', {
          ...base,
          headline: `You proposed an outcome of "${_trunc(title, 40)}".`,
          subhead: `Waiting for ${peerName || 'your collaborator'} to confirm it`,
          action: null,
          score: 1,
          why_key: why(['You proposed a reusable outcome', 'Your collaborator has not confirmed it yet'], outcomeEvidence?.level || evidence.level),
        });
      } else if (outcome && outcome.own_reuse !== true) {
        // Confirmed by both: each of you reports reusing it, separately.
        push('reuse', {
          ...base,
          headline: `You${peerName ? ` and ${peerName}` : ' and your collaborator'} confirmed an outcome of "${_trunc(title, 40)}".`,
          subhead: `Confirmed outcome: ${String(outcome.kind || 'recorded').replace(/_/g, ' ')} · report it when you use it in a follow-up`,
          action: open(row, 'Report that you reused it', 'reuse'),
          score: 0.8,
          why_key: why(['You both confirmed this outcome', 'You have not reported reusing it yet'], outcomeEvidence?.level || evidence.level),
        });
      } else if (outcome && outcome.joint_reuse !== true) {
        push('reuse_waiting', {
          ...base,
          headline: `You reported reusing the outcome of "${_trunc(title, 40)}".`,
          subhead: `Waiting for ${peerName || 'your collaborator'} to report reusing it too`,
          action: null,
          score: 0.6,
          why_key: why(['You both confirmed this outcome', 'You reported reusing it'], outcomeEvidence?.level || evidence.level),
        });
      } else {
        push('confirmed', {
          ...base,
          headline: both,
          subhead: outcome
            ? `Confirmed outcome: ${String(outcome.kind || 'recorded').replace(/_/g, ' ')} · both reported reusing it`
            : 'Confirmed by both of you',
          action: null,
          score: 0.5,
          why_key: why(['Each of you confirmed the first action separately', outcome ? 'You both confirmed a reusable outcome' : null].filter(Boolean), evidence.level),
        });
      }
    }
  }
  return items.sort((a, b) => b.score - a.score).slice(0, maxItems);
}

/**
 * 4c) community — what is open in the community, for everyone (Home's
 * "Happening in the community"). Not personalized and not ranked by
 * popularity: built only from rows the graph already read under the member's
 * own permissions, newest (or closing soonest) first, and only with the
 * counts and deadlines those rows carry.
 *
 *   projects       projects open to collaborators ('open', 'recruiting'),
 *                  never the member's own, joined or requested ones, with
 *                  what they say about themselves and how many are on them
 *   opportunities  public, open, not past their deadline; never the
 *                  member's own or their managed organization's, with their
 *                  own description, type and listed skills when they have them
 *   skills         skills listed by at least COMMUNITY_SKILL_MIN_MEMBERS
 *                  visible members (hidden members are already excluded
 *                  by the community query), so no chip points at one person
 */
const _COMMUNITY_OPEN_PROJECT_STATUSES = new Set(['open', 'recruiting']);
const COMMUNITY_SKILL_MIN_MEMBERS = 5;
// What a project or opportunity says about itself, as its owner wrote it:
// whitespace collapsed and at most about two lines. Nothing when it is
// missing or only repeats the title.
function _communityAbout(description, title) {
  const text = String(description || '').replace(/\s+/g, ' ').trim();
  if (!text || text.toLowerCase() === String(title || '').trim().toLowerCase()) return null;
  if (text.length <= 160) return text;
  const cut = text.slice(0, 160);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 120)).replace(/[\s,;:.\-–—]+$/, '')}…`;
}

function _buildCommunityOpen({ userProfile, projects, opportunities, organizations, community, memberships, now }) {
  const me = userProfile?.id != null ? String(userProfile.id) : null;
  const myAuth = userProfile?.user_id != null ? String(userProfile.user_id) : null;
  const time = value => { const t = new Date(value || 0).getTime(); return Number.isFinite(t) ? t : 0; };
  const newestFirst = (a, b) => time(b.created_at) - time(a.created_at);
  const nowMs = (now instanceof Date ? now : new Date()).getTime();

  const openProjects = (projects || [])
    .filter(project => project?.id && project.title && _COMMUNITY_OPEN_PROJECT_STATUSES.has(project.status))
    .filter(project => !(me && String(project.creator_id) === me) && !memberships?.userProjectIds?.has(String(project.id)))
    .sort(newestFirst)
    .map(project => ({
      id: String(project.id),
      title: project.title,
      needs: _listedNeeds(project.required_skills),
      about: _communityAbout(project.description, project.title),
      // The people on it: its creator and accepted members (a pending
      // request is not), from the membership rows the brief already read.
      people: new Set([...(project.creator_id != null ? [String(project.creator_id)] : []), ...(memberships?.projectTeamIds?.get(String(project.id)) || [])]).size,
    }));

  const orgNames = new Map((organizations || []).map(org => [String(org.id), org.name]));
  const deadline = opp => (opp.application_deadline ? time(opp.application_deadline) : Infinity);
  const openOpportunities = (opportunities || [])
    .filter(opp => opp?.id && opp.title)
    .filter(opp => !(me && String(opp.posted_by) === me) && !(opp.organization_id && memberships?.userManagedOrgIds?.has(String(opp.organization_id))))
    .filter(opp => deadline(opp) > nowMs)
    .sort((a, b) => deadline(a) - deadline(b) || newestFirst(a, b))
    .map(opp => ({
      id: String(opp.id),
      title: opp.title,
      organization: opp.organization_id ? orgNames.get(String(opp.organization_id)) || null : null,
      deadline: opp.application_deadline || null,
      about: _communityAbout(opp.description, opp.title),
      kind: opp.opportunity_type ? String(opp.opportunity_type).trim() || null : null,
      needs: _listedNeeds(opp.skills),
    }));

  // Distinct members per skill, the member themselves not counted.
  const members = new Map();
  const labels = new Map();
  for (const person of community || []) {
    if (!person?.id || String(person.id) === me || (myAuth && String(person.user_id) === myAuth)) continue;
    const identity = String(person.user_id ?? person.id);
    const raw = Array.isArray(person.skills) ? person.skills : typeof person.skills === 'string' ? person.skills.split(',') : [];
    for (const value of raw) {
      const label = String(value || '').trim();
      if (!label) continue;
      const key = label.toLowerCase();
      if (!members.has(key)) { members.set(key, new Set()); labels.set(key, label); }
      members.get(key).add(identity);
    }
  }
  const skills = [...members.entries()]
    .filter(([, ids]) => ids.size >= COMMUNITY_SKILL_MIN_MEMBERS)
    .sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0]))
    .map(([key]) => ({ key, label: labels.get(key) }));

  return { projects: openProjects.slice(0, 6), opportunities: openOpportunities.slice(0, 6), skills: skills.slice(0, 8) };
}

/**
 * 5) opportunities_for_you — top opportunities matching user profile.
 */
function _buildOpportunitiesForYou({ userProfile, opportunities, opportunityInterests = [], memberships, activityHitMap, now, windowDays, maxItems }) {
  if (!userProfile || opportunities.length === 0) return [];

  const momentumCtx = { now, windowDays, activityHitMap };
  const interested = new Set((opportunityInterests || []).map(row => String(row.opportunity_id)));

  const scored = opportunities.map(opp => {
    // Not an invitation: something the member posted, that an organization
    // they run posted, or that they already said they're interested in.
    if (opp.posted_by != null && String(opp.posted_by) === String(userProfile.id)) return null;
    if (opp.organization_id && memberships?.userManagedOrgIds?.has(String(opp.organization_id))) return null;
    if (interested.has(String(opp.id))) return null;

    const rawMomentum = _rawMomentum(opp, momentumCtx);
    const alignment   = _alignmentScore(userProfile, opp);
    const proximity   = _proximityScore(userProfile.id, opp, 'opportunity', memberships);

    const score = _clamp01(alignment * 0.45 + _clamp01(rawMomentum / 5) * 0.30 + proximity * 0.25);

    const matchedKeywords = _tokenize([
      ...(userProfile.interests || []),
      userProfile.skills || '',
    ].join(' ')).filter(t => _tokenize([
      opp.title || '',
      opp.description || '',
      ...(opp.skills || []),
    ].join(' ')).includes(t)).slice(0, 5);

    const bucket = _mapAvailability(userProfile.availability || '');
    const avMatch = _availabilityMatch(bucket, opp.commitment || '');

    const hasSkillEvidence = matchedKeywords.length > 0;
    const hasNetworkEvidence = proximity >= 0.4;
    if (!hasSkillEvidence && !hasNetworkEvidence && alignment < 0.35) return null;
    return { opp, alignment, proximity, rawMomentum, score, matchedKeywords, avMatch, hasSkillEvidence, hasNetworkEvidence };
  });

  const sorted = scored
    .filter(Boolean)
    .sort((a, b) => b.score - a.score)
    .slice(0, maxItems);

  return sorted.map(({ opp, alignment, proximity, rawMomentum, score, matchedKeywords, avMatch, hasSkillEvidence, hasNetworkEvidence }) => {
    const label = opp.title || 'Untitled Opportunity';
    const orgLabel = opp.organization_name || null;

    const factors = [
      `Alignment: ${Math.round(alignment * 100)}%`,
      `Proximity: ${Math.round(proximity * 100)}%`,
    ];
    if (matchedKeywords.length) factors.push(`Skills match: ${matchedKeywords.join(', ')}`);
    if (avMatch > 0.7 && userProfile.availability) factors.push('Stated commitment appears compatible');
    if (orgLabel) factors.push(`Organization: ${orgLabel}`);

    const why_key = registerWhy({
      label: 'opportunity',
      factors,
      keywords: matchedKeywords,
      paths: [],
      signals: { activityHits: activityHitMap[opp.id] || 0 },
      scores: { alignment, proximity, momentum: _clamp01(rawMomentum / 5), score },
    });

    const refs = [{ nodeType: 'opportunity', nodeId: String(opp.id), label }];
    if (orgLabel) refs.push({ nodeType: 'org', nodeId: String(opp.organization_id), label: orgLabel });

    return {
      id: _itemId('opportunity', String(opp.id)),
      category: 'opportunity',
      invitation_reason: _opportunityInvitationReason({ opp, orgLabel, matchedKeywords, memberships }),
      // What the opportunity lists as needed, as the community list gives it.
      needs: _listedNeeds(opp.skills),
      available_until: opp.application_deadline || null,
      headline: hasSkillEvidence
        ? `"${_trunc(label, 55)}" matches your skills: ${matchedKeywords.slice(0, 3).join(', ')}.`
        : `"${_trunc(label, 55)}" is connected to your network.`,
      subhead: orgLabel ? `via ${orgLabel}` : _trunc(opp.description, 70),
      confidence: _clamp01(0.4 + score * 0.55),
      score,
      primary_refs: refs,
      why_key,
      created_at: new Date().toISOString(),
    };
  });
}

/**
 * 5) blind_spots — high-momentum areas with low user engagement.
 */
function _buildBlindSpots({ userProfile, themeCircles, opportunities, journey, memberships, activityHitMap, now, windowDays, maxItems }) {
  const momentumCtx = { now, windowDays, activityHitMap };
  const { visitedThemeIds } = journey;
  const maxBlindSpots = Math.min(maxItems, 3);

  const candidates = [];

  // High-momentum themes the user hasn't visited
  for (const t of themeCircles) {
    if (visitedThemeIds.includes(String(t.id))) continue;
    if (memberships.userThemeIds.has(String(t.id))) continue;

    const rawMomentum = _rawMomentum(t, momentumCtx);
    const alignment   = userProfile ? _alignmentScore(userProfile, t) : 0;
    const momentum    = _clamp01(rawMomentum / 5);

    if (momentum < 0.3) continue;   // not moving enough to be a blind spot

    candidates.push({ entity: t, entityType: 'theme', momentum, alignment, score: momentum * 0.6 + alignment * 0.4 });
  }

  // Aligned opportunities with low proximity (expand network signal)
  for (const opp of opportunities) {
    const alignment = userProfile ? _alignmentScore(userProfile, opp) : 0;
    if (alignment < 0.35) continue;

    const proximity = _proximityScore(userProfile?.id, opp, 'opportunity', memberships);
    if (proximity > 0.4) continue;  // already in proximity — not a blind spot

    const rawMomentum = _rawMomentum(opp, momentumCtx);
    const momentum = _clamp01(rawMomentum / 5);

    candidates.push({
      entity: opp,
      entityType: 'opportunity',
      momentum,
      alignment,
      proximity,
      score: alignment * 0.5 + momentum * 0.3 + (1 - proximity) * 0.2,
    });
  }

  if (candidates.length === 0) return [];

  const normed = _normalize(candidates, c => c.score);
  const sorted = normed.sort((a, b) => b.normalizedScore - a.normalizedScore).slice(0, maxBlindSpots);

  return sorted.map(c => {
    const { entity, entityType, momentum, alignment, normalizedScore } = c;
    const label = entity.title || entity.name || 'Untitled';

    const factors = [
      `High momentum (${Math.round(momentum * 100)}%) but not in your current view`,
      entityType === 'theme' ? 'Theme not in your visit history' : 'Opportunity outside your current proximity',
    ];
    if (alignment > 0) factors.push(`Profile alignment: ${Math.round(alignment * 100)}%`);

    const why_key = registerWhy({
      label: 'blindspot',
      factors,
      keywords: _tokenize(label).slice(0, 5),
      paths: [],
      signals: { momentum, alignment, activityHits: activityHitMap[entity.id] || 0 },
      scores: { momentum, alignment, normalizedScore },
    });

    return {
      id: _itemId('blindspot', entityType, String(entity.id)),
      category: 'blindspot',
      headline: `A ${entityType} is gaining traction outside your current view: "${_trunc(label, 50)}".`,
      subhead: entityType === 'opportunity' ? 'Expanding your network could open this path.' : 'You haven\'t engaged with this theme yet.',
      confidence: _clamp01(0.4 + normalizedScore * 0.4),
      score: normalizedScore,
      primary_refs: [{ nodeType: entityType, nodeId: String(entity.id), label }],
      why_key,
      created_at: new Date().toISOString(),
    };
  });
}

// ================================================================
// MAIN ENTRY POINT
// ================================================================

/**
 * Generate the Daily Intelligence Brief for the current user.
 *
 * @param {Object} opts
 * @param {string}  opts.userAuthId   — supabase auth.uid()
 * @param {Date}    [opts.now]        — override current time (testing)
 * @param {number}  [opts.windowDays] — look-back window (default 14)
 * @param {number}  [opts.maxItems]   — max items per section (default 5)
 * @param {boolean} [opts.debug]      — enable verbose console logging
 * @returns {Promise<Brief>}
 */
export async function generateDailyBrief({
  userAuthId,
  now = new Date(),
  windowDays = 14,
  maxItems = 5,
  debug = false,
} = {}) {
  const t0 = Date.now();
  _runSelfTests(debug);

  const supabase = window.supabase;
  if (!supabase) throw new Error('[IE] window.supabase is not available');
  if (!userAuthId) throw new Error('[IE] userAuthId is required');

  if (debug) console.log('[IE] Fetching user profile…');
  const userProfile = await _fetchUserProfileByAuthId(supabase, userAuthId);
  if (!userProfile) throw new Error('[IE] No community profile found for this auth user');

  const communityId = userProfile.id;
  if (debug) console.log('[IE] Community id:', communityId);

  if (debug) console.log('[IE] Fetching core graph…');
  const graph = await _fetchCoreGraph(supabase, { communityId, userAuthId, windowDays, now, debug });

  // Build supporting data structures
  const memberships = _buildMembershipMaps({
    communityId,
    connections:       graph.connections,
    pendingConnections: graph.pendingConnections,
    projectMembers:    graph.projectMembers,
    orgMembers:        graph.orgMembers,
    themeParticipants: graph.themeParticipants,
  });

  const activityHitMap = _buildActivityHitMap(graph.activityLog);
  const { networkAwakeScore, activeUserIds } = _processPresence(graph.presenceSessions, now);

  // Get local journey snapshot
  const journey = getJourneySnapshot({ days: windowDays });

  if (debug) {
    console.log('[IE] Graph stats:', {
      connections: graph.connections.length,
      projects: graph.projects.length,
      opportunities: graph.opportunities.length,
      themes: graph.themeCircles.length,
      activityLog: graph.activityLog.length,
      dailySuggestions: graph.dailySuggestions.length,
      presence: graph.presenceSessions.length,
      networkAwakeScore: networkAwakeScore.toFixed(2),
      journeyHasHistory: journey.hasHistory,
    });
  }

  const sectionCtx = {
    userProfile,
    journey,
    themeCircles:    graph.themeCircles,
    projects:        graph.projects,
    opportunities:   graph.opportunities,
    organizations:   graph.organizations,
    community:       graph.community,
    dailySuggestions: graph.dailySuggestions,
    nearifyEventPresence: graph.nearifyEventPresence,
    opportunityInterests: graph.opportunityInterests,
    capabilityPackages: graph.capabilityPackages,
    capabilityAttempts: graph.capabilityAttempts,
    myIntents:       graph.myIntents,
    myCompletedTasks: graph.myCompletedTasks,
    attemptTasks:    graph.attemptTasks,
    hpoe:            graph.hpoe,
    nearifyMet:      graph.nearifyMet,
    memberships,
    activityHitMap,
    now,
    windowDays,
    maxItems,
  };

  // Build all sections
  const sections = {
    signals_moving:             _buildSignalsMoving(sectionCtx),
    your_pattern:               _buildYourPattern(sectionCtx),
    people_worth_knowing:       _buildPeopleWorthKnowing(sectionCtx),
    opportunities_for_you:      _buildOpportunitiesForYou(sectionCtx),
    projects_for_you:           _buildProjectsForYou(sectionCtx),
    capability_evidence:        _buildCapabilityEvidence(sectionCtx),
    needs_and_offers:           _buildNeedsAndOffers(sectionCtx),
    completed_work:             _buildCompletedWork(sectionCtx),
    collaboration:              _buildCollaboration(sectionCtx),
  };

  const elapsed = Date.now() - t0;
  if (debug) {
    console.log(`[IE] Brief generated in ${elapsed}ms`);
    for (const [k, v] of Object.entries(sections)) {
      console.log(`  ${k}: ${v.length} items`);
    }
  }

  return {
    generated_at: now.toISOString(),
    user: {
      community_id:  userProfile.id,
      user_id:       userProfile.user_id,
      name:          userProfile.name,
      role:          userProfile.role,
      availability:  userProfile.availability,
      interests:     userProfile.interests,
      skills:        userProfile.skills,
    },
    meta: {
      windowDays,
      elapsed_ms: elapsed,
      networkAwakeScore,
      used_sources: graph.usedSources,
    },
    sections,
    community: _buildCommunityOpen(sectionCtx),
  };
}

// Re-export helpers that callers may need without extra imports
export { getWhy, registerWhy };

// Test-only export of the People Worth Knowing builder, so regression
// coverage exercises the real self-exclusion/dedupe logic instead of
// re-implementing it. Not used by any production call path.
export { _buildPeopleWorthKnowing as __testBuildPeopleWorthKnowing };
// Test-only exports of the invitation builders behind Home's "Ways to join in".
export { _buildProjectsForYou as __testBuildProjectsForYou, _buildOpportunitiesForYou as __testBuildOpportunitiesForYou, _buildMembershipMaps as __testBuildMembershipMaps };
// Test-only export of Home's "Happening in the community" builder.
export { _buildCommunityOpen as __testBuildCommunityOpen, COMMUNITY_SKILL_MIN_MEMBERS };
// Test-only export of the Capability Memory evidence builder.
export { _buildCapabilityEvidence as __testBuildCapabilityEvidence, _buildNeedsAndOffers as __testBuildNeedsAndOffers, _buildCompletedWork as __testBuildCompletedWork, _buildCollaboration as __testBuildCollaboration };
