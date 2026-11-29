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
