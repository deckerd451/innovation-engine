#!/usr/bin/env node
'use strict';

// Experiential memory: allowlisted fields, pseudonyms, consent, withdrawal,
// expiry, provenance separation, cohort suppression and tamper detection.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ExperienceMemory } = require('../hpoe-learning/experience-memory');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hpoe-memory-'));
const file = path.join(dir, 'memory.json');
const now = Date.parse('2026-11-28T00:00:00Z');

const episode = (id, refs, overrides = {}) => ({
  id, recordedAt: '2026-11-27T00:00:00Z', provenance: 'synthetic', domain: 'community-garden', strategyVersion: 'compose-baseline@abc123',
  features: { teamSize: refs.length, learnerIncluded: false, held: false },
  stages: { proposed: true, invited: true, accepted: true, jointActionConfirmed: true, outcomeConfirmed: true, reuseReported: false },
  participants: refs.map(ref => ({ ref, role: 'contributor', invited: true, accepted: true, developmentalOutcome: true, confirmation: 'independent' })),
  consent: { learning: true, expiresAt: '2027-01-01T00:00:00Z' },
  ...overrides
});

const memory = new ExperienceMemory({ file, minCohort: 3 });
assert.deepEqual(memory.record([episode('ep-one', ['alice-ref', 'bob-ref']), episode('ep-two', ['bob-ref', 'cara-ref']), episode('ep-three', ['dan-ref', 'eve-ref'])]),
  { accepted: 3, refusedWithdrawn: 0 });

// Raw participant references and free text never reach disk.
const disk = fs.readFileSync(file, 'utf8');
for (const raw of ['alice-ref', 'bob-ref', 'cara-ref']) assert.ok(!disk.includes(raw), 'raw ref stored: ' + raw);

// Rejected inputs.
const rejects = [
  episode('ep-text', ['x-ref'], { features: { description: 'Help Alice with her private garden plan' } }),
  episode('ep-extra', ['x-ref'], { email: 'someone@example.org' }),
  episode('ep-funnel', ['x-ref'], { stages: { proposed: true, invited: false, accepted: true } }),
  episode('ep-consent', ['x-ref'], { consent: { learning: false, expiresAt: '2027-01-01T00:00:00Z' } }),
  episode('ep-real', ['x-ref'], { provenance: 'consented-real' }),
  episode('ep-nonvoluntary', ['x-ref'], { participants: [{ ref: 'x-ref', role: 'contributor', invited: true, accepted: false, developmentalOutcome: true, confirmation: 'independent' }] }),
  episode('ep-uninvited', ['x-ref'], { participants: [{ ref: 'x-ref', role: 'contributor', invited: false, accepted: true, developmentalOutcome: false, confirmation: 'none' }] }),
  episode('Ep Bad Id', ['x-ref']),
  episode('ep-name', ['Alice Smith']),
  episode('ep-consent-note', ['x-ref'], { consent: { learning: true, expiresAt: '2027-01-01T00:00:00Z', note: 'Jane Doe, 12 Elm St' } })
];
for (const bad of rejects) assert.throws(() => memory.record(bad), /Experience rejected/, bad.id);
assert.throws(() => memory.record(episode('ep-one', ['z-ref'])), /duplicate/);

// Cohort suppression and provenance separation.
assert.equal(memory.aggregate({ provenance: 'synthetic', now }).episodes, 3);
assert.equal(memory.aggregate({ provenance: 'synthetic', now, domain: 'adult-education' }).suppressed, true);
assert.throws(() => memory.query({ now }), /single provenance/);
assert.equal(memory.query({ provenance: 'consented-real', now }).length, 0);

// Withdrawal removes every episode involving the participant, persists, and
// blocks re-import of that participant.
assert.deepEqual(memory.withdraw('bob-ref'), { removed: 2 });
const reloaded = new ExperienceMemory({ file, minCohort: 3 });
assert.deepEqual(reloaded.query({ provenance: 'synthetic', now }).map(e => e.id), ['ep-three']);
assert.deepEqual(reloaded.record(episode('ep-four', ['bob-ref', 'fay-ref'])), { accepted: 0, refusedWithdrawn: 1 });
assert.equal(reloaded.aggregate({ provenance: 'synthetic', now }).suppressed, true, 'suppressed after withdrawal');

// Expired consent is excluded from queries and physically purged.
reloaded.record(episode('ep-expiring', ['gus-ref', 'hal-ref'], { consent: { learning: true, expiresAt: '2026-12-01T00:00:00Z' } }));
assert.equal(reloaded.query({ provenance: 'synthetic', now }).length, 2);
assert.equal(reloaded.query({ provenance: 'synthetic', now: '2026-12-02T00:00:00Z' }).length, 1);
assert.deepEqual(reloaded.purgeExpired('2026-12-02T00:00:00Z'), { removed: 1 });

// Real data is accepted only by an explicitly enabled store, with a consent
// record, and never mixed into synthetic queries.
const realStore = new ExperienceMemory({ allowConsentedReal: true });
assert.throws(() => realStore.record(episode('ep-r1', ['m-ref', 'n-ref'], { provenance: 'consented-real' })), /recordRef/);
realStore.record(episode('ep-r2', ['m-ref', 'n-ref'], { provenance: 'consented-real', consent: { learning: true, expiresAt: '2027-01-01T00:00:00Z', recordRef: 'consent-123' } }));
realStore.record(episode('ep-s1', ['m-ref', 'o-ref']));
assert.deepEqual(realStore.query({ provenance: 'synthetic', now }).map(e => e.id), ['ep-s1']);
assert.deepEqual(realStore.query({ provenance: 'consented-real', now }).map(e => e.id), ['ep-r2']);

// Tampering with stored contents or the log is detected on load.
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
data.episodes[0].participants[0].developmentalOutcome = false;
fs.writeFileSync(file, JSON.stringify(data));
assert.throws(() => new ExperienceMemory({ file }), /do not match the log/);
data.episodes[0].participants[0].developmentalOutcome = true;
data.log[0].detail.accepted = 99;
fs.writeFileSync(file, JSON.stringify(data));
assert.throws(() => new ExperienceMemory({ file }), /chain is broken/);

data.log[0].detail.accepted = 3;
// Changing the salt (which would undo withdrawal tombstones) is detected.
data.salt = '0'.repeat(32);
fs.writeFileSync(file, JSON.stringify(data));
assert.throws(() => new ExperienceMemory({ file }), /broken|do not match/);
// An emptied log is refused, even with emptied contents.
fs.writeFileSync(file, JSON.stringify({ ...data, episodes: [], tombstones: [], log: [] }));
assert.throws(() => new ExperienceMemory({ file }), /no log/);

// With an integrity key, a log recomputed without the key is refused.
const keyed = path.join(dir, 'keyed.json');
new ExperienceMemory({ file: keyed, integrityKey: 'operator-held-key' }).record(episode('ep-k', ['k1-ref', 'k2-ref']));
assert.equal(new ExperienceMemory({ file: keyed, integrityKey: 'operator-held-key' }).query({ provenance: 'synthetic', now }).length, 1);
assert.throws(() => new ExperienceMemory({ file: keyed }), /chain is broken/);

fs.rmSync(dir, { recursive: true, force: true });
console.log('HPOE experiential memory privacy, consent, withdrawal and integrity checks passed');
