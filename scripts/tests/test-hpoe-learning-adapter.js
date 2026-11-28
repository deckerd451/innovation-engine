#!/usr/bin/env node
'use strict';

// Consumer side of the PROPOSED consented experience contract, on fixtures.

const assert = require('node:assert/strict');
const { episodesFromSnapshot } = require('../hpoe-learning/consented-adapter');
const { ExperienceMemory } = require('../hpoe-learning/experience-memory');
const { analyze } = require('../hpoe-learning/patterns');

const now = '2026-11-28T00:00:00Z';
const consent = { version: 'v1', grantedAt: '2026-10-01T00:00:00Z', expiresAt: '2027-10-01T00:00:00Z' };
const row = (id, overrides = {}) => ({
  collaborationRef: 'fixture-collab-' + id, createdAt: '2026-11-01T00:00:00Z', recipe: 'garden', phase: 'started',
  initiatorRef: 'fixture-member-a' + id, inviteeRef: 'fixture-member-b' + id, initiatorConfirmed: true, inviteeConfirmed: true,
  strategyVersion: 'compose-baseline@b1b17e39968f', evaluationArm: 'control',
  outcome: { kind: 'asset', confirmed: true, proposerIsInitiator: true, initiatorReportedReuse: true, inviteeReportedReuse: true },
  followOnOf: null, consent: { initiator: consent, invitee: consent }, ...overrides
});
const options = { mode: 'synthetic-fixture', consentVersion: 'v1', now };

// Happy path: joint reuse is the only route to an independent outcome.
const { episodes, excluded } = episodesFromSnapshot([
  row(1),
  row(2, { outcome: { kind: 'capability', confirmed: true, proposerIsInitiator: false, initiatorReportedReuse: true, inviteeReportedReuse: false } }),
  row(3, { outcome: null }),
  row(4, { phase: 'declined', initiatorConfirmed: false, inviteeConfirmed: false, outcome: null }),
  row(5, { strategyVersion: null, evaluationArm: null })
], options);
assert.deepEqual(excluded, { missingConsent: 0, invalidRow: 0, forbiddenContent: 0 });
assert.equal(episodes.length, 5);
assert.deepEqual(episodes[0].participants.map(p => p.confirmation), ['independent', 'independent']);
assert.deepEqual(episodes[1].participants.map(p => p.confirmation), ['self', 'none'], 'one-sided reuse is only a self-report');
assert.equal(episodes[2].stages.outcomeConfirmed, false);
assert.equal(episodes[3].stages.accepted, false);
assert.equal(episodes[3].participants[1].accepted, false);
assert.equal(episodes[4].strategyVersion, 'unattributed@legacy');
assert.equal(episodes[0].features.evaluationArm, 'control');
assert.ok(episodes.every(e => e.provenance === 'synthetic'));
for (const e of episodes) for (const p of e.participants) assert.match(p.ref, /^u-[a-f0-9]{24}$/);
assert.ok(!JSON.stringify(episodes).includes('member-a1'), 'raw refs never emitted');
// Fixture mode refuses anything that is not an explicit fixture reference.
assert.equal(episodesFromSnapshot([row(6, { initiatorRef: '123e4567-e89b-12d3-a456-426614174000' })], options).excluded.invalidRow, 1);
assert.equal(episodesFromSnapshot([row(7, { initiatorRef: 'member-a7' })], options).excluded.invalidRow, 1);

// Episodes satisfy the memory's validation and pattern recognition's outcome.
const memory = new ExperienceMemory({ minCohort: 1 });
assert.equal(memory.record(episodes).accepted, 5);
assert.equal(analyze(memory.query({ provenance: 'synthetic', now }), { minSupport: 1 }).length > 0, true);

// Endpoint timing uses the contract's timestamps.
const timed = (days) => row(40 + days, { acceptedAt: '2026-11-01T00:00:00Z', outcome: { kind: 'asset', confirmed: true, proposerIsInitiator: true,
  initiatorReportedReuse: true, inviteeReportedReuse: true, initiatorReuseAt: '2026-11-05T00:00:00Z', inviteeReuseAt: new Date(Date.parse('2026-11-01T00:00:00Z') + days * 86400000).toISOString() } });
const [within, late] = episodesFromSnapshot([timed(20), timed(40)], options).episodes;
assert.equal(within.features.jointReuseWithin30Days, true);
assert.equal(late.features.jointReuseWithin30Days, false);
assert.equal('jointReuseWithin30Days' in episodes[0].features, false, 'not computed without timestamps');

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

// Real mode needs an operator key and refuses raw UUIDs (export must be pseudonymized).
assert.throws(() => episodesFromSnapshot([row(30)], { ...options, mode: 'consented-real' }), /HMAC key/);
const key = 'operator-key-'.padEnd(40, 'x');
for (const rawId of ['123e4567-e89b-12d3-a456-426614174000', '123e4567e89b12d3a456426614174000', '{123e4567-e89b-12d3-a456-426614174000}', 'urn:uuid:123e4567-e89b-12d3-a456-426614174000']) {
  assert.equal(episodesFromSnapshot([row(31, { initiatorRef: rawId })], { ...options, mode: 'consented-real', key }).excluded.invalidRow, 1, rawId);
}
const real = episodesFromSnapshot([row(32)], { ...options, mode: 'consented-real', key }).episodes[0];
assert.equal(real.provenance, 'consented-real');
assert.match(real.consent.recordRef, /^consent-v1$/);
// The default memory refuses real experience; only an explicitly enabled store accepts it.
assert.throws(() => new ExperienceMemory().record(real), /reviewed production adapter/);
assert.equal(new ExperienceMemory({ allowConsentedReal: true }).record(real).accepted, 1);
// Different keys give unlinkable pseudonyms.
const other = episodesFromSnapshot([row(32)], { ...options, mode: 'consented-real', key: key.replace('x', 'y') }).episodes[0];
assert.notEqual(other.participants[0].ref, real.participants[0].ref);

console.log('HPOE consented adapter pair-consent, content, pseudonym and provenance checks passed');
