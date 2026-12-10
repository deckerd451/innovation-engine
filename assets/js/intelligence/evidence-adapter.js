/**
 * ================================================================
 * INTELLIGENCE / EVIDENCE ADAPTER
 * ================================================================
 * Maps rows the Daily Brief already reads (under the member's own
 * permissions) to labelled evidence records. It owns no data, writes
 * nothing and adds no scoring: each source system stays the source of
 * truth for its rows, access rules and derived status.
 *
 * Evidence levels, weakest to strongest. A level is never inferred from a
 * weaker one, and these distinctions are kept explicit:
 *   declared               the member (or an author) says so
 *   observed_participation present or joined (attendance is not contribution)
 *   attempted              tried something specific (participation is not mastery)
 *   completed              reported finished, self-reported
 *   verified_contribution  confirmed by someone other than the member
 *   demonstrated           repeated, independently verified success
 * An endorsement is not proof, proximity is not consent, and XP/level are
 * never evidence (docs/XP_UNTRUSTED_DISPLAY_DATA.md).
 *
 * ai_hypothesis is reserved for model or scoring output. Source records are
 * never given that level, and an AI hypothesis never raises a level.
 *
 * Every record carries: source, sourceTable, sourceId, kind, level, subject,
 * provenance, permissionBasis, visibility and expiresAt (null when the
 * source has no expiry).
 */

export const EVIDENCE_LEVELS = Object.freeze([
  'declared',
  'observed_participation',
  'attempted',
  'completed',
  'verified_contribution',
  'demonstrated',
]);
export const AI_HYPOTHESIS = 'ai_hypothesis';

const _RANK = new Map(EVIDENCE_LEVELS.map((level, index) => [level, index]));

/** Strength order for sorting; ai_hypothesis ranks below every source level. */
export function evidenceRank(level) {
  return _RANK.has(level) ? _RANK.get(level) : -1;
}

/**
 * Build a frozen evidence record. Throws on an unknown level or a missing
 * permission basis or visibility, so a record can never silently lose them.
 */
export function evidenceRecord({
  source, sourceTable, sourceId, kind, level, subject,
  provenance = {}, permissionBasis, visibility, expiresAt = null,
}) {
  if (!_RANK.has(level) && level !== AI_HYPOTHESIS) throw new Error(`[evidence] unknown level: ${level}`);
  if (!source || !sourceTable || sourceId == null || !kind) throw new Error('[evidence] source, sourceTable, sourceId and kind are required');
  if (!permissionBasis || !visibility) throw new Error('[evidence] permissionBasis and visibility are required');
  return Object.freeze({
    source,
    sourceTable,
    sourceId: String(sourceId),
    kind,
    level,
    subject: Object.freeze({ ...subject }),
    provenance: Object.freeze({ ...provenance }),
    permissionBasis,
    visibility,
    expiresAt: expiresAt || null,
  });
}

// ----------------------------------------------------------------
// Capability Memory (capability_packages, capability_attempts)
// ----------------------------------------------------------------
// Package evidence_status is derived by the database
// (refresh_capability_evidence): 'tested' = at least one finished attempt,
// 'proven' = two or more succeeded attempts verified by a different member
// (guard_capability_verification). Evidence about a package is evidence
// about a method, never about its author's ability.

const _PACKAGE_LEVEL = Object.freeze({
  untested: 'declared',
  tested: 'completed',
  proven: 'demonstrated',
});

/** Wording matches the Capability Memory cards (capability-memory.js). */
export const PACKAGE_EVIDENCE_LABEL = Object.freeze({
  declared: 'Untested · no results yet',
  completed: 'Results reported by members (not verified)',
  demonstrated: 'Verified by members',
});

/**
 * A capability package as evidence about a method. Returns null when the
 * viewer could not legitimately see it (not shared and not their own), even
 * if such a row were passed in.
 */
export function capabilityPackageEvidence(pkg, { viewerId } = {}) {
  if (!pkg?.id || !pkg.title) return null;
  const own = viewerId != null && pkg.creator_id != null && String(pkg.creator_id) === String(viewerId);
  const shared = pkg.permission_mode === 'community';
  if (!shared && !own) return null;
  const level = _PACKAGE_LEVEL[pkg.evidence_status] || 'declared';
  return evidenceRecord({
    source: 'capability_memory',
    sourceTable: 'capability_packages',
    sourceId: pkg.id,
    kind: 'capability_method',
    level,
    subject: { type: 'capability_package', id: String(pkg.id) },
    provenance: {
      authorId: pkg.creator_id != null ? String(pkg.creator_id) : null,
      evidenceStatus: pkg.evidence_status || 'untested',
      derivedBy: 'database (refresh_capability_evidence)',
      updatedAt: pkg.updated_at || null,
    },
    permissionBasis: own ? 'own_record' : 'shared_by_author',
    visibility: shared ? 'signed_in_members' : 'only_you',
  });
}

/**
 * The viewer's own capability attempt as evidence about themselves.
 * Attempts by other members are never mapped here (package authors can see
 * attempts on their packages, but the brief does not show them).
 */
export function capabilityAttemptEvidence(attempt, { viewerId } = {}) {
  if (!attempt?.id || viewerId == null || String(attempt.member_id) !== String(viewerId)) return null;
  const outcome = attempt.outcome_status || 'planned';
  const verification = attempt.verification_status || 'self_reported';
  let level = 'attempted';
  if (outcome === 'succeeded' && verification === 'verified') level = 'verified_contribution';
  else if (outcome === 'succeeded' && verification === 'self_reported') level = 'completed';
  return evidenceRecord({
    source: 'capability_memory',
    sourceTable: 'capability_attempts',
    sourceId: attempt.id,
    kind: 'capability_attempt',
    level,
    subject: { type: 'member', id: String(viewerId) },
    provenance: {
      capabilityId: attempt.capability_id != null ? String(attempt.capability_id) : null,
      outcomeStatus: outcome,
      verificationStatus: verification,
      // Only a different package author can set 'verified' or 'rejected'.
      verifiedBy: verification === 'self_reported' ? null : 'package_author',
      updatedAt: attempt.updated_at || null,
    },
    permissionBasis: 'own_record',
    visibility: 'you_and_package_author',
  });
}

// ----------------------------------------------------------------
// Community intents (community_intent_statements, own rows only)
// ----------------------------------------------------------------
// Read through get_my_community_intents(), which returns only the signed-in
// member's own active, started, unexpired intents. Others' intents are not
// readable by members: authors chose "Only me" or "Authorized community
// experiences (including Nearify when linked)", and the Daily Brief is not
// one of those experiences.

const _INTENT_VISIBILITY = Object.freeze({
  private: 'only_you',
  nearify: 'you_and_authorized_experiences',
  public: 'public',
});

/** The member's own stated need ("seeking") or offer ("offering"). */
export function communityIntentEvidence(intent, { viewerId, now = new Date() } = {}) {
  if (!intent?.id || viewerId == null) return null;
  if (intent.intent_type !== 'seeking' && intent.intent_type !== 'offering') return null;
  if (intent.active === false) return null;
  const at = now instanceof Date ? now.getTime() : Date.parse(now);
  if (intent.starts_at && Date.parse(intent.starts_at) > at) return null;
  if (intent.expires_at && Date.parse(intent.expires_at) <= at) return null;
  return evidenceRecord({
    source: 'community_intents',
    sourceTable: 'community_intent_statements',
    sourceId: intent.id,
    kind: intent.intent_type === 'seeking' ? 'stated_need' : 'stated_offer',
    level: 'declared',
    subject: { type: 'member', id: String(viewerId) },
    provenance: {
      subjectLabel: intent.subject_label || null,
      statedAt: intent.starts_at || null,
      lastConfirmedAt: intent.last_confirmed_at || null,
    },
    permissionBasis: 'own_record',
    visibility: _INTENT_VISIBILITY[intent.visibility] || 'only_you',
    expiresAt: intent.expires_at || null,
  });
}

/**
 * A skill another member lists on their profile: declared, not verified.
 * Only members the brief can already see (hidden members are excluded by
 * the brief's community query).
 */
export function listedSkillEvidence(person, skill) {
  if (!person?.id || !skill) return null;
  return evidenceRecord({
    source: 'community_profiles',
    sourceTable: 'community',
    sourceId: person.id,
    kind: 'listed_skill',
    level: 'declared',
    subject: { type: 'member', id: String(person.id) },
    provenance: { skill: String(skill) },
    permissionBasis: 'profile_visible_to_members',
    visibility: 'signed_in_members',
  });
}

/** A need a project or opportunity states for itself (declared by its owner). */
export function statedNeedEvidence(entity, { table, need } = {}) {
  if (!entity?.id || (table !== 'projects' && table !== 'opportunities')) return null;
  return evidenceRecord({
    source: table,
    sourceTable: table,
    sourceId: entity.id,
    kind: table === 'projects' ? 'project_need' : 'opportunity_need',
    level: 'declared',
    subject: { type: table === 'projects' ? 'project' : 'opportunity', id: String(entity.id) },
    provenance: { need: need ? String(need) : null, ownerId: entity.creator_id != null ? String(entity.creator_id) : null },
    permissionBasis: 'listed_for_signed_in_members',
    visibility: 'signed_in_members',
    expiresAt: entity.application_deadline || null,
  });
}

// ----------------------------------------------------------------
// Project tasks (project_tasks; visible to the project team under RLS)
// ----------------------------------------------------------------
// completed_at is set by the database when a task's status becomes 'done'
// (set_project_task_timestamps). Any non-pending team member can change a
// task's status and the change is not attributed, so a completed task is
// "completed" evidence recorded by the team, never a verified contribution.
// activity_log is NOT used: its rows are not reliably bound to the caller
// (docs/XP_UNTRUSTED_DISPLAY_DATA.md, "activity_log is not trusted either").

/** A task assigned to the viewer that the project marked done. */
export function completedTaskEvidence(task, { viewerId } = {}) {
  if (!task?.id || !task.completed_at || viewerId == null) return null;
  if (task.owner_id == null || String(task.owner_id) !== String(viewerId)) return null;
  return evidenceRecord({
    source: 'project_tasks',
    sourceTable: 'project_tasks',
    sourceId: task.id,
    kind: 'completed_task',
    level: 'completed',
    subject: { type: 'member', id: String(viewerId) },
    provenance: {
      projectId: task.project_id != null ? String(task.project_id) : null,
      completedAt: task.completed_at,
      completedAtSetBy: 'database (set_project_task_timestamps)',
      markedDoneBy: 'a project team member (not recorded)',
      assignedTo: String(task.owner_id),
    },
    permissionBasis: 'project_team_member',
    visibility: 'project_team',
  });
}

// ----------------------------------------------------------------
// HPOE voluntary collaboration (pair-private; existing functions only)
// ----------------------------------------------------------------
// Read only through hpoe_status, hpoe_my_collaborations and
// hpoe_my_reusable_outcomes, which enforce the pilot audience, opt-in,
// accepted connection, hidden/disabled members and pair membership. These
// records are about the viewer and one collaborator and are never
// aggregated or shown to anyone else.

/** A collaboration row from hpoe_my_collaborations. Invitations are not evidence. */
export function hpoeCollaborationEvidence(row, { viewerId } = {}) {
  if (!row?.id || viewerId == null) return null;
  let level = null;
  if (row.jointly_confirmed === true) level = 'verified_contribution';
  else if (row.phase === 'started') level = 'attempted';
  else if (row.phase === 'accepted') level = 'declared';
  if (!level) return null;
  return evidenceRecord({
    source: 'hpoe',
    sourceTable: 'hpoe_collaboration',
    sourceId: row.id,
    kind: 'collaboration',
    level,
    subject: { type: 'collaboration', id: String(row.id), memberId: String(viewerId) },
    provenance: {
      recipe: row.recipe || null,
      phase: row.phase || null,
      ownConfirmed: row.own_confirmed === true,
      // Each member confirms separately; both is a bilateral confirmation.
      jointlyConfirmed: row.jointly_confirmed === true,
      collaboratorId: row.peer_profile_id != null ? String(row.peer_profile_id) : null,
    },
    permissionBasis: 'hpoe_pilot_opt_in',
    visibility: 'you_and_collaborator',
  });
}

/** A reusable outcome from hpoe_my_reusable_outcomes (confirmed by both, or proposed). */
export function hpoeOutcomeEvidence(outcome, { viewerId } = {}) {
  if (!outcome?.proposal_id || viewerId == null) return null;
  return evidenceRecord({
    source: 'hpoe',
    sourceTable: 'hpoe_reusable_outcome',
    sourceId: outcome.proposal_id,
    kind: 'collaboration_outcome',
    level: outcome.confirmed === true ? 'verified_contribution' : 'declared',
    subject: { type: 'collaboration', id: String(outcome.collaboration_id), memberId: String(viewerId) },
    provenance: {
      outcomeKind: outcome.kind || null,
      proposedByYou: outcome.own_proposal === true,
      confirmed: outcome.confirmed === true,
      bothReportedReuse: outcome.joint_reuse === true,
    },
    permissionBasis: 'hpoe_pilot_opt_in',
    visibility: 'you_and_collaborator',
  });
}

// ----------------------------------------------------------------
// Nearify event presence (own row; revocable authorization)
// ----------------------------------------------------------------
// Read only while get_nearify_authorization_status() reports 'authorized'
// (the same gate as nearify-mobile-context.js). Presence is participation,
// never contribution, capability, a relationship or consent to connect.

/** The viewer's own presence at a Nearify event. */
export function nearifyPresenceEvidence(row, { viewerId } = {}) {
  if (!row?.nearify_event_id || viewerId == null || String(row.community_id) !== String(viewerId)) return null;
  if (row.status !== 'joined') return null;
  return evidenceRecord({
    source: 'nearify',
    sourceTable: 'nearify_event_presence',
    sourceId: `${row.community_id}:${row.nearify_event_id}`,
    kind: 'event_presence',
    level: 'observed_participation',
    subject: { type: 'member', id: String(viewerId) },
    provenance: { eventId: String(row.nearify_event_id), eventName: row.event_name || null },
    permissionBasis: 'nearify_authorization_active',
    visibility: 'only_you',
  });
}

// ----------------------------------------------------------------
// Nearify encounters (People you met; both members' choices apply)
// ----------------------------------------------------------------
// From get_nearify_event_peers(), which returns an encounter only when the
// viewer shares Nearify activity and the other person is authorized and
// discoverable. Meeting someone is a prompt to follow up, never a
// relationship, a capability or consent to connect.

/** The viewer met this person at a Nearify event. */
export function nearifyEncounterEvidence(met, { viewerId } = {}) {
  if (!met?.communityId || viewerId == null) return null;
  return evidenceRecord({
    source: 'nearify',
    sourceTable: 'interaction_edges',
    sourceId: `${viewerId}:${met.communityId}`,
    kind: 'met_at_event',
    level: 'observed_participation',
    subject: { type: 'member', id: String(met.communityId) },
    provenance: { eventName: met.eventName || null, occurredAt: met.occurredAt || null },
    permissionBasis: 'people_you_met_rule',
    visibility: 'only_you',
  });
}
