#!/usr/bin/env node
'use strict';

// Consumer side of the AGREED v1 (target-only) consented experience contract, on fixtures.

const assert = require('node:assert/strict');
const { episodesFromSnapshot } = require('../hpoe-learning/consented-adapter');
const { ExperienceMemory } = require('../hpoe-learning/experience-memory');
const { analyze } = require('../hpoe-learning/patterns');

const now = '2026-11-28T00:00:00Z';
const consent = { version: 'v1', grantedAt: '2026-10-01T00:00:00Z', expiresAt: '2027-10-01T00:00:00Z' };
const row = (id, overrides = {}) => ({
  collaborationRef: 'fixture-collab-' + id, createdAt: '2026-11-01T00:00:00Z', recipe: 'garden', phase: 'started',
  initiatorRef: 'fixture-member-a' + id, inviteeRef: 'fixture-member-b' + id, initiatorConfirmed: true, inviteeConfirmed: true,
  strategyVersion: 'compose-baseline@b1b17e39968f', plannerVersion: 'abc123def456',
  outcome: { kind: 'asset', confirmed: true, proposerIsInitiator: true, initiatorReportedReuse: true, inviteeReportedReuse: true },
  authorizedPredecessor: false, consent: { initiator: consent, invitee: consent }, ...overrides
});
const options = { mode: 'synthetic-fixture', consentVersion: 'v1', now };

// Happy path: joint reuse is the only route to an independent outcome.
const { episodes, excluded } = episodesFromSnapshot([
  row(1),
  row(2, { outcome: { kind: 'capability', confirmed: true, proposerIsInitiator: false, initiatorReportedReuse: true, inviteeReportedReuse: false } }),
  row(3, { outcome: null }),
  row(4, { phase: 'declined', initiatorConfirmed: false, inviteeConfirmed: false, outcome: null }),
  row(5, { strategyVersion: null, plannerVersion: null, authorizedPredecessor: true })
], options);
assert.deepEqual(excluded, { missingConsent: 0, invalidRow: 0, forbiddenContent: 0 });
assert.equal(episodes.length, 5);
assert.deepEqual(episodes[0].participants.map(p => p.confirmation), ['independent', 'independent']);
assert.deepEqual(episodes[1].participants.map(p => p.confirmation), ['self', 'none'], 'one-sided reuse is only a self-report');
assert.equal(episodes[2].stages.outcomeConfirmed, false);
assert.equal(episodes[3].stages.accepted, false);
assert.equal(episodes[3].participants[1].accepted, false);
assert.equal(episodes[4].strategyVersion, 'unattributed@legacy');
assert.equal(episodes[0].features.authorizedPredecessor, false);
assert.equal(episodes[4].features.authorizedPredecessor, true);
// Regression (Work review of #412 at 08ebec7): a row whose initiator and
// invitee are the same person is rejected before any record is created, so it
// cannot produce two "independent" confirmations, end to end through memory.
const selfRow = (id, extra = {}) => row(id, { initiatorRef: 'fixture-member-same' + id, inviteeRef: 'fixture-member-same' + id, ...extra });
const selfResult = episodesFromSnapshot([selfRow(90), selfRow(91, { outcome: { kind: 'asset', confirmed: true, proposerIsInitiator: false, initiatorReportedReuse: true, inviteeReportedReuse: false } }), row(92)], options);
assert.equal(selfResult.excluded.invalidRow, 2, 'same-person rows rejected');
assert.deepEqual(selfResult.episodes.map(e => e.id), [episodesFromSnapshot([row(92)], options).episodes[0].id], 'only the distinct-person row remains');
assert.ok(selfResult.episodes.every(e => new Set(e.participants.map(p => p.ref)).size === e.participants.length), 'participants are distinct people');
const e2eMemory = new ExperienceMemory({ minCohort: 2 });
assert.equal(e2eMemory.record(selfResult.episodes).accepted, 1);
const stored = e2eMemory.query({ provenance: 'synthetic', now });
const independent = stored.flatMap(e => e.participants).filter(p => p.confirmation === 'independent').length;
assert.equal(independent, 2, 'only the genuine pair contributes independent confirmations');
assert.ok(stored.every(e => new Set(e.participants.map(p => p.ref)).size === e.participants.length));

// Target-only and no arms in v1: source facts and evaluation arms are refused.
assert.equal(episodesFromSnapshot([row(8, { followOnOf: { sourceConfirmed: true } })], options).excluded.invalidRow + episodesFromSnapshot([row(8, { followOnOf: { sourceConfirmed: true } })], options).excluded.forbiddenContent, 1);
assert.equal(episodesFromSnapshot([row(9, { evaluationArm: 'control' })], options).excluded.invalidRow, 1);
// Unknown or nested content inside allowed objects is refused.
assert.equal(episodesFromSnapshot([row(10, { outcome: { kind: 'asset', confirmed: true, extra: 1 } })], options).excluded.invalidRow, 1);
assert.equal(episodesFromSnapshot([row(11, { outcome: { kind: 'asset', confirmed: { nested: true } } })], options).excluded.invalidRow, 1);
assert.equal(episodesFromSnapshot([row(12, { consent: { initiator: { ...consent, note: 'x' }, invitee: consent } })], options).excluded.invalidRow, 1);
assert.equal(episodesFromSnapshot([row(13, { authorizedPredecessor: 'yes' })], options).excluded.invalidRow, 1);
assert.equal(episodesFromSnapshot([{ ...row(14), designatedSynthetic: true }], options).excluded.forbiddenContent, 1);
assert.ok(episodes.every(e => e.provenance === 'synthetic'));
for (const e of episodes) for (const p of e.participants) assert.match(p.ref, /^u-[a-f0-9]{24}$/);
assert.ok(!JSON.stringify(episodes).includes('member-a1'), 'raw refs never emitted');
// Fixture mode refuses anything that is not an explicit fixture reference.
assert.equal(episodesFromSnapshot([row(6, { initiatorRef: '123e4567-e89b-12d3-a456-426614174000' })], options).excluded.invalidRow, 1);
assert.equal(episodesFromSnapshot([row(7, { initiatorRef: 'member-a7' })], options).excluded.invalidRow, 1);

// Episodes satisfy the memory's validation and pattern recognition's outcome.
const memory = new ExperienceMemory({ minCohort: 2 });
assert.equal(memory.record(episodes).accepted, 5);
assert.equal(analyze(memory.query({ provenance: 'synthetic', now }), { minSupport: 1 }).length > 0, true);

// Endpoint timing uses the contract's timestamps.
const timed = (days) => row(40 + days, { acceptedAt: '2026-11-01T00:00:00Z', outcome: { kind: 'asset', confirmed: true, proposerIsInitiator: true,
  initiatorReportedReuse: true, inviteeReportedReuse: true, initiatorReuseAt: '2026-11-05T00:00:00Z', inviteeReuseAt: new Date(Date.parse('2026-11-01T00:00:00Z') + days * 86400000).toISOString() } });
const [within, late] = episodesFromSnapshot([timed(20), timed(40)], { ...options, now: '2026-12-15T00:00:00Z' }).episodes;
assert.equal(within.features.jointReuseWithin30Days, true);
assert.equal(late.features.jointReuseWithin30Days, false);
assert.equal('jointReuseWithin30Days' in episodes[0].features, false, 'not computed without timestamps');

const missingTimestamp = timed(20);
missingTimestamp.outcome.inviteeReuseAt = null;
const missingFlag = timed(20);
missingFlag.outcome.inviteeReportedReuse = false;
assert.equal('jointReuseWithin30Days' in episodesFromSnapshot([missingTimestamp], options).episodes[0].features, false);
assert.equal('jointReuseWithin30Days' in episodesFromSnapshot([timed(40)], options).episodes[0].features, false);
assert.equal(episodesFromSnapshot([missingFlag], options).episodes[0].features.jointReuseWithin30Days, false);
assert.equal(episodesFromSnapshot([row(80, { createdAt: '2027-01-01T00:00:00Z' })], options).excluded.invalidRow, 1);

// Pair consent: either member lacking valid consent excludes the episode.
const lacking = [
  row(10, { consent: { initiator: consent } }),
  row(11, { consent: { initiator: consent, invitee: { ...consent, version: 'v0' } } }),
  row(12, { consent: { initiator: consent, invitee: { ...consent, expiresAt: '2026-11-15T00:00:00Z' } } }),
  row(13, { consent: { initiator: { ...consent, grantedAt: '2026-11-10T00:00:00Z' }, invitee: consent } })  // granted after the proposal
];
assert.equal(episodesFromSnapshot(lacking, options).excluded.missingConsent, 4);

// Content and contract violations are refused.
const bad = episodesFromSnapshot([
  row(20, { outcome: { kind: 'asset', confirmed: true, description: 'Private checklist text' } }),
  { ...row(21), profileId: 'x' },
  row(22, { recipe: 'unknown' }),
  { ...row(23), extra: 1 }
], options);
assert.deepEqual(bad.excluded, { missingConsent: 0, invalidRow: 2, forbiddenContent: 2 });

// Real mode: agreed snapshot object with one snapshotAt, strict versioned
// pseudonyms produced in the database, and a separate study key.
const hex = c => c.repeat(64);
const realRow = (id, overrides = {}) => row(id, { collaborationRef: 'hpv1_collab_' + hex(String(id % 10)), initiatorRef: 'hpv1_person_' + hex('a'),
  inviteeRef: 'hpv1_person_' + hex('b'), ...overrides });
const key = 'study-key-'.padEnd(40, 'x');
const snapshot = rows => ({ snapshotAt: now, rows });
assert.throws(() => episodesFromSnapshot(snapshot([realRow(30)]), { ...options, mode: 'consented-real' }), /HMAC key/);
assert.throws(() => episodesFromSnapshot([realRow(30)], { ...options, mode: 'consented-real', key }), /snapshotAt/);
for (const bad of ['123e4567-e89b-12d3-a456-426614174000', '123e4567e89b12d3a456426614174000', '{123e4567-e89b-12d3-a456-426614174000}',
  'urn:uuid:123e4567-e89b-12d3-a456-426614174000', 'fixture-member', 'hpv2_person_' + hex('a'), 'hpv1_collab_' + hex('a'), 'hpv1_person_' + hex('A')]) {
  assert.equal(episodesFromSnapshot(snapshot([realRow(31, { initiatorRef: bad })]), { ...options, mode: 'consented-real', key }).excluded.invalidRow, 1, bad);
}
// The same-person check also applies to pre-pseudonymized consented-real rows.
const realSelf = realRow(34);
realSelf.inviteeRef = realSelf.initiatorRef;
assert.equal(episodesFromSnapshot(snapshot([realSelf]), { ...options, mode: 'consented-real', key }).excluded.invalidRow, 1, 'same-person real row rejected');
const real = episodesFromSnapshot(snapshot([realRow(32)]), { ...options, mode: 'consented-real', key }).episodes[0];
assert.equal(real.provenance, 'consented-real');
assert.match(real.consent.recordRef, /^consent-v1$/);
// The default memory refuses real experience; only an explicitly enabled store accepts it.
assert.throws(() => new ExperienceMemory().record(real), /reviewed production adapter/);
assert.equal(new ExperienceMemory({ allowConsentedReal: true }).record(real).accepted, 1);
// Different study keys give unlinkable second-level pseudonyms.
const other = episodesFromSnapshot(snapshot([realRow(32)]), { ...options, mode: 'consented-real', key: key.replace('x', 'y') }).episodes[0];
assert.notEqual(other.participants[0].ref, real.participants[0].ref);
// The snapshot time, not the caller's clock, decides consent validity.
const expired = episodesFromSnapshot({ snapshotAt: '2027-12-01T00:00:00Z', rows: [realRow(33)] }, { ...options, mode: 'consented-real', key, now: '2026-01-01T00:00:00Z' });
assert.equal(expired.excluded.missingConsent, 1);

console.log('HPOE consented adapter pair-consent, content, pseudonym and provenance checks passed');
