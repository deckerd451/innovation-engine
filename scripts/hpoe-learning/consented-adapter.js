'use strict';

// Consumer side of the AGREED v1 (target-only) consented experience contract
// (docs/HPOE_EXPERIENCE_DATA_CONTRACT.md). Pure function: no network, no
// database. It converts consent-filtered snapshot rows into learning
// episodes and refuses anything outside the contract.
//
// mode 'synthetic-fixture' produces provenance 'synthetic' for tests.
// mode 'consented-real' requires an operator HMAC key and a consent version,
// and is intended only for an operator environment outside this repository.

const { createHmac } = require('node:crypto');
const { sha256 } = require('./common');

const RECIPES = { garden: 'community-garden', workshop: 'coding-workshop', 'resource-guide': 'resource-guide' };
// Target-only v1: no source facts (followOnOf removed), no evaluation arm
// until withdrawal accounting is agreed and implemented.
const ROW_KEYS = new Set(['collaborationRef', 'createdAt', 'acceptedAt', 'recipe', 'phase', 'initiatorRef', 'inviteeRef', 'initiatorConfirmed',
  'inviteeConfirmed', 'strategyVersion', 'plannerVersion', 'outcome', 'authorizedPredecessor', 'consent', 'previouslyConnected']);
const OUTCOME_KEYS = new Set(['kind', 'confirmed', 'proposerIsInitiator', 'confirmedAt', 'initiatorReportedReuse', 'inviteeReportedReuse', 'initiatorReuseAt', 'inviteeReuseAt']);
const CONSENT_KEYS = new Set(['version', 'grantedAt', 'expiresAt']);
// Strict versioned pseudonyms produced in the database (agreed with Work).
const PSEUDONYM = { person: /^hpv1_person_[0-9a-f]{64}$/, collab: /^hpv1_collab_[0-9a-f]{64}$/ };
// Any UUID-like value, however formatted (hyphens, braces, urn prefix, bare hex).
const looksLikeRawId = ref => /^(?:urn:uuid:)?\{?[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}\}?$/i.test(String(ref).trim());

function hasForbiddenKey(value) {
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value).some(([key, child]) => /description|name|email|message|text|profile|source|synthetic|designated/i.test(key) || hasForbiddenKey(child));
}

// Unknown or nested content is refused, not ignored.
function strictShape(row) {
  if (row.outcome !== null && row.outcome !== undefined) {
    if (typeof row.outcome !== 'object' || Object.keys(row.outcome).some(k => !OUTCOME_KEYS.has(k))) return false;
    if (Object.values(row.outcome).some(v => v && typeof v === 'object')) return false;
  }
  if (!row.consent || typeof row.consent !== 'object' || Object.keys(row.consent).some(k => k !== 'initiator' && k !== 'invitee')) return false;
  for (const side of ['initiator', 'invitee']) {
    const c = row.consent[side];
    if (c && (typeof c !== 'object' || Object.keys(c).some(k => !CONSENT_KEYS.has(k)))) return false;
  }
  if (row.authorizedPredecessor !== undefined && typeof row.authorizedPredecessor !== 'boolean') return false;
  return true;
}

function consentValid(record, { at, now, version }) {
  if (!record) return false;
  const granted = Date.parse(record.grantedAt), expires = Date.parse(record.expiresAt);
  return record.version === version && granted <= at && at <= now && expires > now;
}

// Accepts either an array of rows (fixtures) or { snapshotAt, rows }. Real
// mode requires the agreed snapshot object: one snapshot time per extract.
function episodesFromSnapshot(input, { mode, key, consentVersion, now }) {
  const rows = Array.isArray(input) ? input : input?.rows;
  if (mode === 'consented-real') {
    if (Array.isArray(input) || !Number.isFinite(Date.parse(input?.snapshotAt))) throw new TypeError('consented-real requires a snapshot object with one snapshotAt');
    now = input.snapshotAt;
  }
  if (mode !== 'synthetic-fixture' && mode !== 'consented-real') throw new TypeError('Unknown adapter mode');
  if (mode === 'consented-real' && (typeof key !== 'string' || key.length < 32)) throw new TypeError('consented-real requires an operator HMAC key of at least 32 characters');
  if (!consentVersion) throw new TypeError('consentVersion required');
  const at = typeof now === 'number' ? now : Date.parse(now);
  if (!Number.isFinite(at)) throw new TypeError('now required');
  const pseudonym = ref => {
    if (typeof ref !== 'string' || !ref) throw new TypeError('missing reference');
    const raw = mode === 'consented-real' ? createHmac('sha256', key).update(ref).digest('hex') : sha256('fixture:' + ref);
    return 'u-' + raw.slice(0, 24);
  };
  const report = { episodes: [], excluded: { missingConsent: 0, invalidRow: 0, forbiddenContent: 0 } };
  for (const row of Array.isArray(rows) ? rows : []) {
    if (hasForbiddenKey(row)) { report.excluded.forbiddenContent++; continue; }
    if (!row || Object.keys(row).some(name => !ROW_KEYS.has(name)) || !strictShape(row) || !RECIPES[row.recipe] ||
        !['invited', 'accepted', 'started', 'declined'].includes(row.phase) || !Number.isFinite(Date.parse(row.createdAt)) || Date.parse(row.createdAt) > at) {
      report.excluded.invalidRow++; continue;
    }
    const refs = [row.initiatorRef, row.inviteeRef, row.collaborationRef];
    // Real snapshots must already be pseudonymized in the database; a raw ID
    // indicates a misconfigured export. Fixture mode accepts only explicit
    // fixture references, so real IDs can never be labelled synthetic.
    if (refs.some(ref => typeof ref !== 'string' || looksLikeRawId(ref)) ||
        (mode === 'synthetic-fixture' && refs.some(ref => !/^fixture-[a-z0-9-]{1,60}$/.test(ref))) ||
        (mode === 'consented-real' && !(PSEUDONYM.person.test(row.initiatorRef) && PSEUDONYM.person.test(row.inviteeRef) && PSEUDONYM.collab.test(row.collaborationRef)))) {
      report.excluded.invalidRow++; continue;
    }
    // Distinct-person evidence (Work review of #412 at 08ebec7): an initiator
    // and invitee who are the same person would turn one person's reports into
    // two "independent" confirmations. Such rows are invalid and rejected
    // before any record is created or confirmation attributed.
    if (row.initiatorRef === row.inviteeRef || pseudonym(row.initiatorRef) === pseudonym(row.inviteeRef)) {
      report.excluded.invalidRow++; continue;
    }
    const created = Date.parse(row.createdAt);
    const consentOptions = { at: created, now: at, version: consentVersion };
    if (!consentValid(row.consent?.initiator, consentOptions) || !consentValid(row.consent?.invitee, consentOptions)) {
      report.excluded.missingConsent++; continue;
    }
    const outcome = row.outcome && typeof row.outcome === 'object' ? row.outcome : null;
    const confirmed = outcome?.confirmed === true;
    const reuse = [outcome?.initiatorReportedReuse === true, outcome?.inviteeReportedReuse === true];
    const accepted = row.phase === 'accepted' || row.phase === 'started';
    const joint = row.initiatorConfirmed === true && row.inviteeConfirmed === true && row.phase === 'started';
    const participants = [row.initiatorRef, row.inviteeRef].map((ref, i) => {
      const developmentalOutcome = accepted && joint && confirmed && reuse[i];
      return {
        ref: pseudonym(ref), role: 'contributor', invited: true, accepted: i === 0 ? true : accepted, developmentalOutcome,
        confirmation: developmentalOutcome ? (reuse[0] && reuse[1] ? 'independent' : 'self') : 'none'
      };
    });
    const earliestExpiry = Math.min(Date.parse(row.consent.initiator.expiresAt), Date.parse(row.consent.invitee.expiresAt));
    const strategyVersion = typeof row.strategyVersion === 'string' && /^[a-z0-9][a-z0-9.@-]{2,95}$/.test(row.strategyVersion)
      ? row.strategyVersion : 'unattributed@legacy';
    const features = { authorizedPredecessor: row.authorizedPredecessor === true };
    if (typeof row.previouslyConnected === 'boolean') features.previouslyConnected = row.previouslyConnected;
    // Primary endpoint timing: joint reuse within 30 days of acceptance. Only
    // computed when the contract's timestamps are present.
    const acceptedAt = Date.parse(row.acceptedAt);
    const reuseTimes = [Date.parse(outcome?.initiatorReuseAt), Date.parse(outcome?.inviteeReuseAt)];
    if (accepted && acceptedAt >= created && acceptedAt <= at &&
        reuseTimes.every(time => time >= acceptedAt && time <= at)) {
      features.jointReuseWithin30Days = joint && confirmed && reuse.every(Boolean) &&
        reuseTimes.every(time => time - acceptedAt <= 30 * 86400000);
    }
    report.episodes.push({
      id: 'ep-' + pseudonym(row.collaborationRef).slice(2),
      recordedAt: new Date(created).toISOString(),
      provenance: mode === 'consented-real' ? 'consented-real' : 'synthetic',
      domain: RECIPES[row.recipe], strategyVersion, features,
      stages: { proposed: true, invited: true, accepted, jointActionConfirmed: accepted && joint,
        outcomeConfirmed: accepted && joint && confirmed, reuseReported: accepted && joint && confirmed && (reuse[0] || reuse[1]) },
      participants,
      consent: { learning: true, expiresAt: new Date(earliestExpiry).toISOString(),
        ...(mode === 'consented-real' ? { recordRef: 'consent-' + consentVersion.replace(/[^a-z0-9-]/gi, '').toLowerCase() } : {}) }
    });
  }
  return report;
}

module.exports = { episodesFromSnapshot, RECIPES, PSEUDONYM };
