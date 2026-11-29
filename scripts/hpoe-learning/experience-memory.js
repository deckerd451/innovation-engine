'use strict';

// Persistent, permission-aware experiential memory for orchestration episodes.
//
// Privacy model (offline module; production storage would need RLS and a
// reviewed migration, which this module deliberately does not provide):
// - Only allowlisted structured fields are stored. Free text is rejected, so
//   objective descriptions, names and messages can never enter the memory.
// - Participant references are salted-hash pseudonyms; raw refs are not kept.
// - Every episode carries a learning-consent record and an expiry. Queries
//   return only episodes whose consent is valid at the query time.
// - Withdrawal removes every episode involving the participant and keeps only
//   a salted-hash tombstone, so the same participant cannot be re-imported.
// - Synthetic and consented-real provenance are never mixed in one query, and
//   consented-real records are refused unless the caller opts in explicitly
//   (no caller in this repository does). The opt-in is enforced on every
//   path: record(), query()/aggregate(), and reopening a store from disk, which
//   is refused if the file holds consented-real records (Work review of #407).
// - query() returns detached copies, and every save validates the exact
//   serialized text it writes (after all toJSON/accessor transformations)
//   against the allowlist, so a field outside it can never persist (Work and
//   Codex reviews of #407).
// - Aggregates are suppressed below a minimum cohort, and so is every funnel
//   cell (and its complement) below the minimum, so a small count cannot be
//   read from an otherwise large cohort. Per-query suppression does not stop
//   differencing across overlapping queries; real-mode use needs a reviewed
//   release process (see docs).

const fs = require('node:fs');
const path = require('node:path');
const { randomBytes, createHmac } = require('node:crypto');
const { sha256, digest, canonical } = require('./common');

const SCHEMA = 'hpoe-experience-memory/v1';
const PROVENANCE = new Set(['synthetic', 'consented-real']);
const ROLES = new Set(['contributor', 'learner']);
const CONFIRMATION = new Set(['independent', 'self', 'none']);
const STAGES = ['proposed', 'invited', 'accepted', 'jointActionConfirmed', 'outcomeConfirmed', 'reuseReported'];
const EPISODE_KEYS = new Set(['id', 'recordedAt', 'provenance', 'domain', 'strategyVersion', 'features', 'stages', 'participants', 'consent']);
const CONSENT_KEYS = new Set(['learning', 'expiresAt', 'recordRef']);
const STATE_KEYS = new Set(['schema', 'salt', 'episodes', 'tombstones', 'log']);
const LOG_KEYS = new Set(['action', 'detail', 'previous', 'stateDigest', 'hash']);
const PARTICIPANT_KEYS = new Set(['ref', 'role', 'invited', 'accepted', 'developmentalOutcome', 'confirmation']);
const TOKEN = /^[a-z0-9][a-z0-9-]{2,63}$/;
const REAL_REFUSED = 'consented-real experience requires an explicitly enabled, reviewed production adapter';
const detach = value => JSON.parse(JSON.stringify(value));
const VERSION = /^[a-z0-9][a-z0-9.@-]{2,95}$/;

function fail(message) { throw new TypeError('Experience rejected: ' + message); }

// Strict instants (consistency review of #407): an ISO 8601 UTC timestamp
// with an explicit Z (as produced by toISOString), or a finite epoch number.
// Lenient Date.parse formats are refused because they can be read in local
// time (so a consent expiry would depend on the server's time zone) or roll
// over invalid dates (2026-02-30 -> March 2).
const ISO_UTC = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?Z$/;
function instant(value, label) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const m = ISO_UTC.exec(value);
    const ms = m ? Date.parse(value) : NaN;
    if (Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 16) === m[1] + '-' + m[2] + '-' + m[3] + 'T' + m[4] + ':' + m[5] && (m[6] === undefined || Number(m[6]) < 60)) return ms;
  }
  return fail(label + ' must be an ISO 8601 UTC timestamp (or epoch milliseconds)');
}

// Deep copy of caller input that accepts only plain JSON data: primitives,
// arrays and plain objects whose own properties are ordinary enumerable data
// properties. toJSON hooks (own or inherited), accessors, symbols, custom
// prototypes and non-finite numbers are refused, so the value validated is the
// value serialized and stored.
function plainData(value, depth = 0) {
  if (depth > 8) fail('input nested too deeply');
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') { if (!Number.isFinite(value)) fail('non-finite number'); return value; }
  if (typeof value !== 'object') fail('input must be plain data');
  const isArray = Array.isArray(value);
  const proto = Object.getPrototypeOf(value);
  if (isArray ? proto !== Array.prototype : (proto !== Object.prototype && proto !== null)) fail('input must be plain data (custom prototype)');
  if ('toJSON' in value) fail('input must be plain data (serialization hook)');
  const out = isArray ? [] : {};
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key === 'symbol') fail('input must be plain data (symbol key)');
    if (isArray && key === 'length') continue;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!('value' in descriptor) || !descriptor.enumerable) fail('input must be plain data (accessor or hidden property ' + key + ')');
    out[key] = plainData(descriptor.value, depth + 1);
  }
  return out;
}

function validateFeatures(features) {
  if (!features || typeof features !== 'object' || Array.isArray(features)) fail('features must be an object');
  const keys = Object.keys(features);
  if (keys.length > 32) fail('too many features');
  for (const key of keys) {
    if (!/^[a-zA-Z][a-zA-Z0-9]{0,39}$/.test(key)) fail('invalid feature name ' + key);
    const value = features[key];
    const ok = typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value)) ||
      (typeof value === 'string' && /^[a-z0-9-]{1,32}$/.test(value)); // enum-like tokens only
    if (!ok) fail('feature ' + key + ' must be boolean, finite number or short token');
  }
}

function validateEpisode(episode, { allowConsentedReal }) {
  if (!episode || typeof episode !== 'object') fail('not an object');
  for (const key of Object.keys(episode)) if (!EPISODE_KEYS.has(key)) fail('unknown field ' + key);
  if (!TOKEN.test(episode.id || '')) fail('id must be an opaque token');
  if (!PROVENANCE.has(episode.provenance)) fail('unknown provenance');
  if (episode.provenance === 'consented-real' && allowConsentedReal !== true) {
    fail(REAL_REFUSED);
  }
  if (!TOKEN.test(episode.domain || '')) fail('domain must be a token');
  if (!VERSION.test(episode.strategyVersion || '')) fail('strategyVersion must be a version token');
  if (typeof episode.recordedAt !== 'string') fail('recordedAt must be a date');
  instant(episode.recordedAt, 'recordedAt');
  validateFeatures(episode.features);
  const stages = episode.stages;
  if (!stages || typeof stages !== 'object') fail('stages required');
  for (const key of Object.keys(stages)) if (!STAGES.includes(key) || typeof stages[key] !== 'boolean') fail('invalid stage ' + key);
  // Stages are a funnel: a later stage cannot be true without the earlier one.
  for (let i = 1; i < STAGES.length; i++) {
    if (stages[STAGES[i]] && !stages[STAGES[i - 1]]) fail('stage ' + STAGES[i] + ' without ' + STAGES[i - 1]);
  }
  const consent = episode.consent;
  if (!consent || consent.learning !== true) fail('learning consent is required');
  for (const key of Object.keys(consent)) if (!CONSENT_KEYS.has(key)) fail('unknown consent field ' + key);
  if (typeof consent.expiresAt !== 'string') fail('consent.expiresAt required');
  instant(consent.expiresAt, 'consent.expiresAt');
  // Validate recordRef whenever present (Codex review on #407); require it only for real data.
  if (consent.recordRef !== undefined && (typeof consent.recordRef !== 'string' || !TOKEN.test(consent.recordRef))) fail('consent.recordRef must be an opaque token');
  if (episode.provenance === 'consented-real' && consent.recordRef === undefined) fail('consent.recordRef required for real data');
  if (!Array.isArray(episode.participants) || episode.participants.length > 50) fail('participants must be an array of at most 50');
  for (const person of episode.participants) {
    for (const key of Object.keys(person || {})) if (!PARTICIPANT_KEYS.has(key)) fail('unknown participant field ' + key);
    if (!TOKEN.test(person.ref || '')) fail('participant ref must be an opaque token');
    if (!ROLES.has(person.role)) fail('invalid role');
    for (const flag of ['invited', 'accepted', 'developmentalOutcome']) if (typeof person[flag] !== 'boolean') fail(flag + ' must be boolean');
    if (person.accepted && !person.invited) fail('accepted without invitation');
    if (!CONFIRMATION.has(person.confirmation)) fail('invalid confirmation');
    if (person.developmentalOutcome && !person.accepted) fail('outcome without voluntary acceptance');
  }
}

class ExperienceMemory {
  // integrityKey (optional, kept outside the repository) turns the log into an
  // HMAC chain, detecting deliberate tampering rather than only corruption.
  constructor({ file, allowConsentedReal = false, minCohort = 10, integrityKey } = {}) {
    this.file = file || null;
    this.integrityKey = integrityKey || null;
    // Fixed at construction: the opt-in cannot be switched on afterwards.
    Object.defineProperty(this, 'allowConsentedReal', { value: allowConsentedReal === true, writable: false, enumerable: true, configurable: false });
    if (!Number.isInteger(minCohort) || minCohort < 2) throw new TypeError('minCohort must be an integer >= 2');
    this.minCohort = minCohort;
    this.state = { schema: SCHEMA, salt: randomBytes(16).toString('hex'), episodes: [], tombstones: [], log: [] };
    if (this.file && fs.existsSync(this.file)) this.load();
    else this.append('create', {});
    this.lastGood = JSON.stringify(this.state);
  }

  seal(text) { return this.integrityKey ? createHmac('sha256', this.integrityKey).update(text).digest('hex') : sha256(text); }

  // The salt is covered: changing it would silently undo withdrawals.
  contentDigest(state = this.state) { return digest({ salt: state.salt, episodes: state.episodes, tombstones: state.tombstones }); }

  pseudonym(ref) { return sha256(this.state.salt + ':' + ref).slice(0, 24); }

  // Structural, allowlist and integrity checks on plain parsed JSON. Used on
  // load and on the exact serialized form before every save.
  verifyData(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Experience memory is not an object');
    if (data.schema !== SCHEMA) throw new Error('Unsupported experience memory schema');
    for (const key of Object.keys(data)) if (!STATE_KEYS.has(key)) throw new Error('Experience memory has unknown field ' + key);
    if (typeof data.salt !== 'string' || !/^[0-9a-f]{32}$/.test(data.salt)) throw new Error('Experience memory salt is invalid');
    if (!Array.isArray(data.episodes) || !Array.isArray(data.tombstones) || !Array.isArray(data.log)) throw new Error('Experience memory structure is invalid');
    if (data.tombstones.some(t => typeof t !== 'string' || !/^[0-9a-f]{24}$/.test(t))) throw new Error('Experience memory tombstone is invalid');
    // Integrity: the log is a hash chain over every mutation.
    let previous = 'genesis';
    for (const entry of data.log) {
      if (!entry || typeof entry !== 'object' || Object.keys(entry).some(k => !LOG_KEYS.has(k))) throw new Error('Experience memory log entry has unknown fields');
      if (!entry.detail || typeof entry.detail !== 'object' || Array.isArray(entry.detail) ||
        Object.entries(entry.detail).some(([k, v]) => !/^[a-zA-Z]{1,40}$/.test(k) || !Number.isFinite(v))) throw new Error('Experience memory log detail must hold counts only');
      const { hash, ...rest } = entry;
      if (rest.previous !== previous || this.seal(canonical(rest)) !== hash) throw new Error('Experience memory log chain is broken');
      previous = hash;
    }
    if (!data.log.length) throw new Error('Experience memory has no log');
    if (data.log[data.log.length - 1].stateDigest !== this.contentDigest(data)) {
      throw new Error('Experience memory contents do not match the log');
    }
  }

  load() {
    const data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    this.verifyData(data);
    // Reopening is gated like recording: a store holding consented-real
    // records cannot be opened without the explicit opt-in, so a default
    // reopen never holds real rows in memory at all.
    if (!this.allowConsentedReal && data.episodes.some(episode => episode.provenance === 'consented-real')) {
      throw new Error('Experience memory holds consented-real records; ' + REAL_REFUSED);
    }
    // Every stored episode must still satisfy the allowlist.
    for (const episode of data.episodes) validateEpisode(episode, { allowConsentedReal: this.allowConsentedReal });
    // A successful (re)load is the new authoritative rollback snapshot (Work
    // review of #407 at ec02b6c): otherwise a later rejected write would roll
    // memory back to a stale state and the next write could overwrite newer
    // valid contents on disk.
    this.state = data;
    this.lastGood = JSON.stringify(data);
  }

  // Persist exactly what was validated (Codex review of #407 at bd2058b):
  // serialize once, so every serialization transformation (toJSON on an
  // object or its prototype, non-enumerable hooks, accessors, proxies) has
  // already run; parse that text back into plain data; validate the parsed
  // form against the allowlist, structure and integrity log; then write that
  // same text and replace in-memory state with the plain parsed copy, so no
  // hook survives. On any failure nothing is written.
  save() {
    let text, parsed;
    try {
      text = JSON.stringify(this.state);
      parsed = JSON.parse(text);
      for (const episode of parsed.episodes) validateEpisode(episode, { allowConsentedReal: this.allowConsentedReal });
      this.verifyData(parsed);
    } catch (error) {
      // Roll back to the last state that was validated and persisted, so a
      // refused write leaves memory and disk consistent and hook-free.
      this.state = JSON.parse(this.lastGood);
      throw error;
    }
    if (this.file) {
      // Write before committing in memory, so a write failure rolls back too.
      const temp = this.file + '.' + process.pid + '.tmp';
      try {
        fs.mkdirSync(path.dirname(this.file), { recursive: true });
        fs.writeFileSync(temp, text + '\n', { mode: 0o600 });
        fs.renameSync(temp, this.file);
      } catch (error) {
        try { fs.rmSync(temp, { force: true }); } catch { /* best effort */ }
        this.state = JSON.parse(this.lastGood);
        throw error;
      }
    }
    this.state = parsed;
    this.lastGood = text;
  }

  episodeIds() { return this.state.episodes.map(episode => episode.id); }

  append(action, detail) {
    const previous = this.state.log.length ? this.state.log[this.state.log.length - 1].hash : 'genesis';
    const stateDigest = this.contentDigest();
    const entry = { action, detail, previous, stateDigest };
    entry.hash = this.seal(canonical(entry));
    this.state.log.push(entry);
  }

  // Every mutation is all-or-nothing (Codex review of #407 at e538301): any
  // failure while building, validating, digesting or persisting restores the
  // last validated state, so memory never diverges from disk.
  transact(mutation) {
    try { return mutation(); }
    catch (error) { this.state = JSON.parse(this.lastGood); throw error; }
  }

  record(episodes) {
    return this.transact(() => {
      const list = Array.isArray(episodes) ? episodes : [episodes];
      const tombstoned = new Set(this.state.tombstones);
      const known = new Set(this.state.episodes.map(episode => episode.id));
      const accepted = [];
      let refused = 0;
      for (const input of list) {
        // Copy the input as plain data first, refusing serialization hooks,
        // accessors and non-plain objects; then validate that copy and store
        // exactly it (Codex review of #407 at e538301). The consent expiry and
        // every other value checked are the values committed, and no
        // transformation can extend consent.
        const episode = plainData(input);
        validateEpisode(episode, { allowConsentedReal: this.allowConsentedReal });
        if (known.has(episode.id)) fail('duplicate episode ' + episode.id);
        episode.participants = episode.participants.map(person => ({ ...person, ref: this.pseudonym(person.ref) }));
        if (episode.participants.some(person => tombstoned.has(person.ref))) { refused++; continue; }
        accepted.push(episode);
        known.add(episode.id);
      }
      this.state.episodes.push(...accepted);
      this.append('record', { accepted: accepted.length, refusedWithdrawn: refused });
      this.save();
      return { accepted: accepted.length, refusedWithdrawn: refused };
    });
  }

  // Remove all experience involving a participant; retain only a tombstone.
  withdraw(ref) {
    if (!TOKEN.test(ref || '')) fail('participant ref must be an opaque token');
    const pseudonym = this.pseudonym(ref);
    return this.transact(() => {
      const before = this.state.episodes.length;
      this.state.episodes = this.state.episodes.filter(episode => !episode.participants.some(person => person.ref === pseudonym));
      if (!this.state.tombstones.includes(pseudonym)) this.state.tombstones.push(pseudonym);
      const removed = before - this.state.episodes.length;
      this.append('withdraw', { removed });
      this.save();
      return { removed };
    });
  }

  // Drop episodes whose consent has expired, physically, not just from queries.
  // An invalid or unparseable date is rejected before any state change.
  purgeExpired(now) {
    const at = instant(now, 'purgeExpired now');
    return this.transact(() => {
      const before = this.state.episodes.length;
      this.state.episodes = this.state.episodes.filter(episode => Date.parse(episode.consent.expiresAt) > at);
      const removed = before - this.state.episodes.length;
      this.append('purge-expired', { removed });
      this.save();
      return { removed };
    });
  }

  query({ provenance, now, domain } = {}) {
    if (!PROVENANCE.has(provenance)) throw new TypeError('query requires a single provenance');
    if (provenance === 'consented-real' && !this.allowConsentedReal) throw new TypeError(REAL_REFUSED);
    if (now === undefined) throw new TypeError('query requires now');
    const at = instant(now, 'query now');
    // Detached copies: mutating a result can never reach stored state.
    return detach(this.state.episodes.filter(episode => episode.provenance === provenance &&
      Date.parse(episode.consent.expiresAt) > at && Date.parse(episode.recordedAt) <= at &&
      (!domain || episode.domain === domain)));
  }

  // Cohort-suppressed counts; never returns individual episodes.
  aggregate(options) {
    const episodes = this.query(options);
    if (episodes.length < this.minCohort) return { suppressed: true, minCohort: this.minCohort };
    // Per-cell suppression: a stage count is released only if both it and its
    // complement (episodes that did not reach the stage) meet the minimum;
    // otherwise the cell is null, since the complement of a small cell reveals
    // it just as well. Zero is a count too, so 0 is also suppressed.
    const funnel = {}, suppressedCells = [];
    for (const stage of STAGES) {
      const count = episodes.filter(episode => episode.stages[stage]).length;
      const releasable = count >= this.minCohort && episodes.length - count >= this.minCohort;
      funnel[stage] = releasable ? count : null;
      if (!releasable) suppressedCells.push(stage);
    }
    return { suppressed: false, episodes: episodes.length, funnel, suppressedCells, minCohort: this.minCohort };
  }

  digest() { return this.contentDigest(); }
}

module.exports = { ExperienceMemory, validateEpisode, STAGES, SCHEMA };
