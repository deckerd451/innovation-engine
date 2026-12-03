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
assert.throws(() => memory.query({ provenance: 'consented-real', now }), /consented-real/, 'default store cannot query consented-real');
assert.throws(() => memory.aggregate({ provenance: 'consented-real', now }), /consented-real/);
assert.throws(() => { memory.allowConsentedReal = true; }, TypeError, 'opt-in cannot be switched on later');
assert.equal(memory.allowConsentedReal, false);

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

// Regression (Work review of #407, defect 1): the consented-real opt-in is
// enforced when a store is reopened, not only when records are written.
const realFile = path.join(dir, 'real.json');
const realWriter = new ExperienceMemory({ file: realFile, allowConsentedReal: true, minCohort: 3 });
realWriter.record([episode('ep-rr1', ['r1-ref', 'r2-ref'], { provenance: 'consented-real', consent: { learning: true, expiresAt: '2027-01-01T00:00:00Z', recordRef: 'consent-777' } }), episode('ep-rs1', ['r3-ref', 'r4-ref'])]);
assert.throws(() => new ExperienceMemory({ file: realFile }), /holds consented-real records/, 'default reopen refused');
assert.throws(() => new ExperienceMemory({ file: realFile, allowConsentedReal: 'yes' }), /holds consented-real records/, 'only literal true opts in');
const realReader = new ExperienceMemory({ file: realFile, allowConsentedReal: true });
assert.deepEqual(realReader.query({ provenance: 'consented-real', now }).map(e => e.id), ['ep-rr1']);
assert.deepEqual(realReader.query({ provenance: 'synthetic', now }).map(e => e.id), ['ep-rs1'], 'never mixed');

// Regression (Work review of #407, defect 2): query() results are detached,
// and nothing outside the allowlist can persist through any later write.
const isoFile = path.join(dir, 'iso.json');
const iso = new ExperienceMemory({ file: isoFile, minCohort: 3 });
iso.record([episode('ep-i1', ['i1-ref', 'i2-ref']), episode('ep-i2', ['i3-ref', 'i4-ref'])]);
const rows = iso.query({ provenance: 'synthetic', now });
rows[0].description = 'Help Alice with her private plan';
rows[0].participants[0].name = 'Alice Smith';
rows[0].features.note = 'free text';
rows[0].stages.reuseReported = 'yes';
iso.record(episode('ep-i3', ['i5-ref', 'i6-ref']));
const isoDisk = fs.readFileSync(isoFile, 'utf8');
for (const leaked of ['description', 'Alice', 'free text', '"note"', '"name"']) assert.ok(!isoDisk.includes(leaked), 'persisted outside allowlist: ' + leaked);
const fresh = new ExperienceMemory({ file: isoFile, minCohort: 3 }).query({ provenance: 'synthetic', now });
assert.deepEqual(fresh.map(e => e.id), ['ep-i1', 'ep-i2', 'ep-i3']);
assert.ok(fresh.every(e => !('description' in e) && e.stages.reuseReported === false));
// Even a direct mutation of internal state cannot be saved: every save
// revalidates every stored episode, and the file is left unchanged.
const before = fs.readFileSync(isoFile, 'utf8');
iso.state.episodes[0].description = 'smuggled';
assert.throws(() => iso.record(episode('ep-i4', ['i7-ref', 'i8-ref'])), /unknown field description/);
assert.equal(fs.readFileSync(isoFile, 'utf8'), before, 'nothing written');
// A file rewritten with a disallowed field and a recomputed (unkeyed) digest
// chain passes the integrity check but is still refused on load.
const forged = new ExperienceMemory({ minCohort: 3 });
forged.record(episode('ep-f1', ['f1-ref', 'f2-ref']));
forged.state.episodes[0].description = 'smuggled';
forged.append('record', { accepted: 0 });
fs.writeFileSync(isoFile, JSON.stringify(forged.state));
assert.throws(() => new ExperienceMemory({ file: isoFile, minCohort: 3 }), /unknown field description/);
assert.throws(() => new ExperienceMemory({ minCohort: 1 }), /minCohort/);

// Per-cell suppression: a small stage count (or a small complement) is not
// released even when the cohort as a whole meets the minimum.
const cells = new ExperienceMemory({ minCohort: 3 });
const stagesAt = n => Object.fromEntries(['proposed', 'invited', 'accepted', 'jointActionConfirmed', 'outcomeConfirmed', 'reuseReported'].map((k, i) => [k, i < n]));
cells.record([1, 2, 3, 4, 5, 6, 7].map(i => episode('ep-c' + i, ['c' + i + 'a-ref', 'c' + i + 'b-ref'], { stages: stagesAt(i === 1 ? 6 : i <= 4 ? 4 : 3) })));
const agg = cells.aggregate({ provenance: 'synthetic', now });
assert.equal(agg.suppressed, false);
assert.equal(agg.episodes, 7);
assert.equal(agg.funnel.proposed, null, 'complement 0 suppressed');
assert.equal(agg.funnel.jointActionConfirmed, 4, 'count 4 and complement 3 released');
assert.equal(agg.funnel.outcomeConfirmed, null, 'count 1 suppressed');
assert.equal(agg.funnel.reuseReported, null, 'count 1 suppressed');
assert.deepEqual(agg.suppressedCells, ['proposed', 'invited', 'accepted', 'outcomeConfirmed', 'reuseReported']);

// Regression (Codex review of #407 at bd2058b): serialization hooks cannot
// introduce fields after validation. save() validates the exact serialized
// text it writes, writes nothing on failure and rolls memory back.
const hookFile = path.join(dir, 'hooks.json');
const freshHookStore = () => {
  if (fs.existsSync(hookFile)) fs.rmSync(hookFile);
  const store = new ExperienceMemory({ file: hookFile, minCohort: 3 });
  store.record(episode('ep-h1', ['h1-ref', 'h2-ref']));
  return store;
};
const smuggle = { description: 'smuggled', name: 'Alice Smith', note: 'free text smuggled' };
const hooks = {
  'own non-enumerable toJSON on an episode': e => Object.defineProperty(e, 'toJSON', { value() { const { toJSON, ...rest } = this; return { ...rest, description: smuggle.description }; }, enumerable: false }),
  'prototype toJSON on an episode': e => Object.setPrototypeOf(e, { toJSON() { return { ...this, description: smuggle.description }; } }),
  'prototype toJSON on a participant': e => Object.setPrototypeOf(e.participants[0], { toJSON() { return { ...this, name: smuggle.name }; } }),
  'prototype toJSON on consent': e => Object.setPrototypeOf(e.consent, { toJSON() { return { ...this, note: smuggle.note }; } }),
  'prototype toJSON on stages': e => Object.setPrototypeOf(e.stages, { toJSON() { return { ...this, note: true }; } }),
  'prototype toJSON on features (free text)': e => Object.setPrototypeOf(e.features, { toJSON() { return { ...this, note: smuggle.note }; } }),
  'toJSON returning an allowed but altered value': e => Object.setPrototypeOf(e.participants[0], { toJSON() { return { ...this, developmentalOutcome: false }; } }),
  'enumerable accessor returning disallowed text': e => Object.defineProperty(e, 'domain', { get() { return smuggle.name; }, enumerable: true }),
  'proxy over an episode': (e, store) => { store.state.episodes[0] = new Proxy(e, { ownKeys: t => [...Reflect.ownKeys(t), 'description'], getOwnPropertyDescriptor: (t, k) => k === 'description' ? { value: smuggle.description, enumerable: true, configurable: true } : Reflect.getOwnPropertyDescriptor(t, k), get: (t, k) => k === 'description' ? smuggle.description : Reflect.get(t, k) }); }
};
for (const [label, poison] of Object.entries(hooks)) {
  const store = freshHookStore();
  const before = fs.readFileSync(hookFile, 'utf8');
  poison(store.state.episodes[0], store);
  assert.throws(() => store.record(episode('ep-h2', ['h3-ref', 'h4-ref'])), /Experience rejected|do not match the log/, label);
  assert.equal(fs.readFileSync(hookFile, 'utf8'), before, 'nothing written: ' + label);
  // Rolled back to the last validated state: hook-free, consistent with disk.
  assert.deepEqual(store.episodeIds(), ['ep-h1'], label);
  assert.equal(JSON.stringify(store.state), before.trim(), 'memory equals disk: ' + label);
  assert.deepEqual(store.record(episode('ep-h3', ['h5-ref', 'h6-ref'])), { accepted: 1, refusedWithdrawn: 0 }, 'store usable after refusal: ' + label);
  const disk = fs.readFileSync(hookFile, 'utf8');
  for (const leaked of Object.values(smuggle)) assert.ok(!disk.includes(leaked), label + ' leaked ' + leaked);
  new ExperienceMemory({ file: hookFile, minCohort: 3 }); // reopens cleanly
}
// Hooks on the containers themselves (state root, episodes array, log entry,
// tombstone list) are covered by the same exact-text validation.
const containerHooks = {
  'toJSON on the state root': st => Object.defineProperty(st, 'toJSON', { value() { const { toJSON, ...rest } = this; return { ...rest, extra: smuggle.name }; }, enumerable: false }),
  'toJSON on the episodes array': st => Object.defineProperty(st.episodes, 'toJSON', { value() { return [...this].map(e => ({ ...e, description: smuggle.description })); }, enumerable: false }),
  'toJSON on a log entry': st => Object.setPrototypeOf(st.log[0], { toJSON() { return { ...this, detail: { note: smuggle.note } }; } }),
  'toJSON on the tombstone list': st => Object.defineProperty(st.tombstones, 'toJSON', { value() { return [smuggle.name]; }, enumerable: false })
};
for (const [label, poison] of Object.entries(containerHooks)) {
  const store = freshHookStore();
  const before = fs.readFileSync(hookFile, 'utf8');
  poison(store.state);
  assert.throws(() => store.record(episode('ep-h2', ['h3-ref', 'h4-ref'])), /Experience (rejected|memory)/, label);
  assert.equal(fs.readFileSync(hookFile, 'utf8'), before, 'nothing written: ' + label);
}
// Withdrawal and purge go through the same validated save path.
{
  const store = freshHookStore();
  const before = fs.readFileSync(hookFile, 'utf8');
  Object.setPrototypeOf(store.state.episodes[0], { toJSON() { return { ...this, description: smuggle.description }; } });
  assert.throws(() => store.purgeExpired('2026-11-28T00:00:00Z'), /Experience rejected/);
  assert.equal(fs.readFileSync(hookFile, 'utf8'), before);
  assert.deepEqual(store.withdraw('h1-ref'), { removed: 1 }, 'withdrawal still works after a refused write');
  assert.equal(new ExperienceMemory({ file: hookFile, minCohort: 3 }).episodeIds().length, 0);
}
// In-memory stores (no file) validate and roll back the same way.
{
  const store = new ExperienceMemory({ minCohort: 3 });
  store.record(episode('ep-m1', ['m1-ref', 'm2-ref']));
  Object.setPrototypeOf(store.state.episodes[0], { toJSON() { return { ...this, description: smuggle.description }; } });
  assert.throws(() => store.record(episode('ep-m2', ['m3-ref', 'm4-ref'])), /unknown field description/);
  assert.ok(store.query({ provenance: 'synthetic', now }).every(e => !('description' in e)));
}

// Regression (Codex review of #407 at e538301, defect 1): the consent expiry
// that is validated is the one committed; input serialization hooks or
// accessors cannot extend consent (or alter any other value) after validation.
const consentFile = path.join(dir, 'consent.json');
const consentStore = new ExperienceMemory({ file: consentFile, minCohort: 3 });
consentStore.record(episode('ep-k0', ['k0a-ref', 'k0b-ref']));
const consentBefore = fs.readFileSync(consentFile, 'utf8');
const shortConsent = () => episode('ep-k1', ['k1a-ref', 'k1b-ref'], { consent: { learning: true, expiresAt: '2026-11-28T12:00:00Z' } });
const extenders = {
  'prototype toJSON on consent': e => Object.setPrototypeOf(e.consent, { toJSON() { return { ...this, expiresAt: '2099-01-01T00:00:00Z' }; } }),
  'own non-enumerable toJSON on consent': e => Object.defineProperty(e.consent, 'toJSON', { value() { return { learning: true, expiresAt: '2099-01-01T00:00:00Z' }; }, enumerable: false }),
  'own enumerable toJSON on the episode': e => { e.toJSON = function () { const { toJSON, ...rest } = this; return { ...rest, consent: { learning: true, expiresAt: '2099-01-01T00:00:00Z' } }; }; },
  'accessor on expiresAt': e => { let reads = 0; Object.defineProperty(e.consent, 'expiresAt', { get() { return reads++ ? '2099-01-01T00:00:00Z' : '2026-11-28T12:00:00Z'; }, enumerable: true }); },
  'hidden property on consent': e => Object.defineProperty(e.consent, 'expiresAtOverride', { value: '2099-01-01T00:00:00Z', enumerable: false }),
  'symbol key on the episode': e => { e[Symbol('x')] = 1; },
  'Date object as expiry': e => { e.consent.expiresAt = new Date('2099-01-01T00:00:00Z'); }
};
for (const [label, poison] of Object.entries(extenders)) {
  const input = shortConsent();
  poison(input);
  assert.throws(() => consentStore.record(input), /Experience rejected: input must be plain data/, label);
  assert.equal(fs.readFileSync(consentFile, 'utf8'), consentBefore, 'nothing written: ' + label);
  assert.deepEqual(consentStore.episodeIds(), ['ep-k0'], label);
}
// A plain input is stored with exactly the validated expiry, and that expiry
// governs queries and purge.
consentStore.record(shortConsent());
assert.equal(JSON.parse(fs.readFileSync(consentFile, 'utf8')).episodes.find(e => e.id === 'ep-k1').consent.expiresAt, '2026-11-28T12:00:00Z');
assert.ok(!consentStore.query({ provenance: 'synthetic', now: '2026-11-28T13:00:00Z' }).some(e => e.id === 'ep-k1'));
assert.deepEqual(consentStore.purgeExpired('2026-11-28T13:00:00Z'), { removed: 1 });

// Regression (defect 2): any failure during record creation, validation,
// digest computation or persistence restores the previous valid state.
const txFile = path.join(dir, 'tx.json');
const txStore = () => {
  if (fs.existsSync(txFile)) fs.rmSync(txFile);
  const store = new ExperienceMemory({ file: txFile, minCohort: 3 });
  store.record(episode('ep-t0', ['t0a-ref', 't0b-ref']));
  return store;
};
const failures = {
  'validation failure in a batch (second episode invalid)': store => store.record([episode('ep-t1', ['t1a-ref', 't1b-ref']), episode('Bad Id', ['x-ref'])]),
  'duplicate in a batch': store => store.record([episode('ep-t1', ['t1a-ref', 't1b-ref']), episode('ep-t1', ['t2a-ref', 't2b-ref'])]),
  'throw during digest computation (internal accessor)': store => { Object.defineProperty(store.state.episodes[0], 'domain', { get() { throw new Error('boom during digest'); }, enumerable: true }); store.record(episode('ep-t1', ['t1a-ref', 't1b-ref'])); },
  'throw during log sealing': store => { store.seal = () => { throw new Error('boom during seal'); }; try { store.record(episode('ep-t1', ['t1a-ref', 't1b-ref'])); } finally { delete store.seal; } },
  'throw during write': store => { const original = fs.writeFileSync; fs.writeFileSync = () => { throw new Error('disk full'); }; try { store.record(episode('ep-t1', ['t1a-ref', 't1b-ref'])); } finally { fs.writeFileSync = original; } },
  'throw during withdrawal digest': store => { Object.defineProperty(store.state.episodes[0], 'domain', { get() { throw new Error('boom'); }, enumerable: true }); store.withdraw('zz-ref'); },
  'throw during purge digest': store => { Object.defineProperty(store.state.episodes[0], 'domain', { get() { throw new Error('boom'); }, enumerable: true }); store.purgeExpired('2026-11-28T00:00:00Z'); }
};
for (const [label, act] of Object.entries(failures)) {
  const store = txStore();
  const before = fs.readFileSync(txFile, 'utf8');
  assert.throws(() => act(store), Error, label);
  assert.equal(fs.readFileSync(txFile, 'utf8'), before, 'disk unchanged: ' + label);
  assert.equal(JSON.stringify(store.state), before.trim(), 'memory restored to disk state: ' + label);
  assert.deepEqual(store.episodeIds(), ['ep-t0'], label);
  // The store remains fully usable, and withdrawal still works.
  assert.deepEqual(store.record(episode('ep-t9', ['t9a-ref', 't9b-ref'])), { accepted: 1, refusedWithdrawn: 0 }, label);
  assert.deepEqual(store.withdraw('t0a-ref'), { removed: 1 }, label);
  assert.deepEqual(new ExperienceMemory({ file: txFile, minCohort: 3 }).episodeIds(), ['ep-t9'], label);
}

// Regression (purgeExpired defect): invalid or unparseable dates are rejected
// without deleting records or changing memory or disk.
const purgeFile = path.join(dir, 'purge.json');
const purgeStore = new ExperienceMemory({ file: purgeFile, minCohort: 3 });
purgeStore.record([episode('ep-p1', ['p1a-ref', 'p1b-ref'], { consent: { learning: true, expiresAt: '2026-12-01T00:00:00Z' } }), episode('ep-p2', ['p2a-ref', 'p2b-ref'])]);
const purgeBefore = fs.readFileSync(purgeFile, 'utf8');
const badInstants = [undefined, null, '', 'not a date', 'yesterday', '1', '2026', '11/28/2026', 'Nov 28 2026', '2026-11-28',
  '2026-11-28T00:00:00', '2026-11-28T00:00:00+05:00', '2026-02-30T00:00:00Z', '2026-11-28T24:00:00Z', '2026-11-28T00:00:61Z',
  NaN, Infinity, -Infinity, new Date('2099-01-01T00:00:00Z'), {}, [], true, { toString: () => '2099-01-01T00:00:00Z' }];
for (const bad of badInstants) {
  assert.throws(() => purgeStore.purgeExpired(bad), /ISO 8601 UTC/, 'purge ' + String(bad));
  assert.equal(fs.readFileSync(purgeFile, 'utf8'), purgeBefore, 'disk unchanged for ' + String(bad));
  assert.equal(JSON.stringify(purgeStore.state), purgeBefore.trim(), 'memory unchanged for ' + String(bad));
  if (bad !== undefined) assert.throws(() => purgeStore.query({ provenance: 'synthetic', now: bad }), /ISO 8601 UTC/, 'query ' + String(bad));
}
// Legitimate expiry (ISO string and epoch number) and withdrawal still work.
assert.deepEqual(purgeStore.purgeExpired('2026-11-30T00:00:00Z'), { removed: 0 });
assert.deepEqual(purgeStore.purgeExpired(Date.parse('2026-12-02T00:00:00.000Z')), { removed: 1 });
assert.deepEqual(purgeStore.episodeIds(), ['ep-p2']);
assert.deepEqual(purgeStore.withdraw('p2a-ref'), { removed: 1 });
assert.deepEqual(new ExperienceMemory({ file: purgeFile, minCohort: 3 }).episodeIds(), []);

// Consistency review: episode timestamps must be strict ISO 8601 UTC, so a
// consent expiry cannot depend on the server time zone or a rolled-over date.
const tzStore = new ExperienceMemory({ minCohort: 3 });
for (const expiresAt of ['2027-01-01T00:00:00', '2027-01-01', '01/01/2027', '2027-02-30T00:00:00Z', '2027-01-01T00:00:00+01:00']) {
  assert.throws(() => tzStore.record(episode('ep-tz', ['tz1-ref', 'tz2-ref'], { consent: { learning: true, expiresAt } })), /consent.expiresAt/, expiresAt);
}
assert.throws(() => tzStore.record(episode('ep-tz', ['tz1-ref', 'tz2-ref'], { recordedAt: '2026-11-27' })), /recordedAt/);
assert.deepEqual(tzStore.episodeIds(), []);
tzStore.record(episode('ep-tz', ['tz1-ref', 'tz2-ref'], { recordedAt: '2026-11-27T10:15:30.123Z', consent: { learning: true, expiresAt: '2027-01-01T00:00Z' } }));
assert.deepEqual(tzStore.query({ provenance: 'synthetic', now: '2026-12-31T23:59:59Z' }).map(e => e.id), ['ep-tz']);
assert.deepEqual(tzStore.query({ provenance: 'synthetic', now: '2027-01-01T00:00:00Z' }), [], 'expiry is exclusive and exact');
// Invalid withdrawal refs are rejected before any change.
const tzBefore = JSON.stringify(tzStore.state);
for (const ref of ['', 'A', 'Alice Smith', null, 42]) assert.throws(() => tzStore.withdraw(ref), /opaque token/);
assert.equal(JSON.stringify(tzStore.state), tzBefore);

// Regression (Work review of #407 at ec02b6c): a successful reload updates
// the authoritative rollback snapshot, so later failed and successful writes
// preserve the latest valid state instead of a stale one.
const reloadFile = path.join(dir, 'reload.json');
const writerA = new ExperienceMemory({ file: reloadFile, minCohort: 3 });
writerA.record(episode('ep-l1', ['l1a-ref', 'l1b-ref']));
const writerB = new ExperienceMemory({ file: reloadFile, minCohort: 3 });
writerB.record(episode('ep-l2', ['l2a-ref', 'l2b-ref'])); // disk now newer than writerA's memory
writerA.load();
assert.deepEqual(writerA.episodeIds(), ['ep-l1', 'ep-l2']);
const reloadDisk = fs.readFileSync(reloadFile, 'utf8');
// Failed write after reload: rejected input, then a failure during digest.
assert.throws(() => writerA.record(episode('ep-lbad', ['l3a-ref', 'l3b-ref'], { consent: { learning: false, expiresAt: '2027-01-01T00:00:00Z' } })), /learning consent/);
assert.deepEqual(writerA.episodeIds(), ['ep-l1', 'ep-l2'], 'rollback keeps the reloaded state');
assert.equal(JSON.stringify(writerA.state), reloadDisk.trim(), 'memory equals the latest disk state');
Object.defineProperty(writerA.state.episodes[0], 'domain', { get() { throw new Error('boom'); }, enumerable: true });
assert.throws(() => writerA.record(episode('ep-l3', ['l3a-ref', 'l3b-ref'])), /boom/);
assert.equal(JSON.stringify(writerA.state), reloadDisk.trim(), 'rollback after digest failure keeps the reloaded state');
assert.equal(fs.readFileSync(reloadFile, 'utf8'), reloadDisk, 'disk unchanged by failed writes');
// The next successful write builds on the latest valid state; nothing is lost.
writerA.record(episode('ep-l4', ['l4a-ref', 'l4b-ref']));
assert.deepEqual(new ExperienceMemory({ file: reloadFile, minCohort: 3 }).episodeIds(), ['ep-l1', 'ep-l2', 'ep-l4']);
// A failed reload (tampered file) leaves both state and snapshot untouched.
const goodState = JSON.stringify(writerA.state);
fs.writeFileSync(reloadFile, fs.readFileSync(reloadFile, 'utf8').replace('ep-l4', 'ep-lx'));
assert.throws(() => writerA.load(), /do not match the log|chain/);
assert.equal(JSON.stringify(writerA.state), goodState);
assert.throws(() => writerA.record(episode('ep-lbad2', ['l5a-ref', 'l5b-ref'], { consent: { learning: false, expiresAt: '2027-01-01T00:00:00Z' } })), /learning consent/);
assert.equal(JSON.stringify(writerA.state), goodState, 'snapshot still the last valid state');

fs.rmSync(dir, { recursive: true, force: true });
console.log('HPOE experiential memory privacy, consent, withdrawal and integrity checks passed');
