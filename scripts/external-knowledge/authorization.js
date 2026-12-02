'use strict';

// Reuse and AI-processing rights for external knowledge records.
//
// Public visibility is not permission: a record is reused (shown, used as
// context) or sent to Gemini only when an owner-signed authorization lists
// it, for that purpose, with the fields allowed. Default: deny.
//
// {
//   "schemaVersion": 1,
//   "source": "CharlestonHacks Devpost",
//   "authorizedBy": "<who approved this>",          // required, non-empty
//   "authorizedAt": "2026-12-01",                   // required, a date
//   "basis": "<why reuse is allowed>",              // required, non-empty
//   "scope": "offline-evaluation" | "production",   // required
//   "records": {
//     "<record id>": {
//       "reuse": true,                  // may be shown / used as context
//       "aiProcessing": true,           // may be sent to Gemini's free tier
//       "fields": ["title", "summary", "builtWith"],
//       "recommend": false,             // optional: context only, never offered
//       "contextReason": "..."          // why, when recommend is false
//     }
//   }
// }

// detail: the longer describing sections (never team, contact or cost text).
const FIELDS = Object.freeze(['title', 'summary', 'detail', 'builtWith']);
const SCOPES = new Set(['offline-evaluation', 'production']);

function validateAuthorization(manifest) {
  const problems = [];
  if (!manifest || typeof manifest !== 'object') return { ok: false, problems: ['not an object'] };
  if (manifest.schemaVersion !== 1) problems.push('schemaVersion must be 1');
  for (const key of ['source', 'authorizedBy', 'basis']) if (typeof manifest[key] !== 'string' || !manifest[key].trim()) problems.push(`${key} is required`);
  if (!Number.isFinite(Date.parse(manifest.authorizedAt))) problems.push('authorizedAt must be a date');
  if (!SCOPES.has(manifest.scope)) problems.push(`scope must be one of ${[...SCOPES].join(', ')}`);
  if (!manifest.records || typeof manifest.records !== 'object') problems.push('records is required');
  for (const [id, entry] of Object.entries(manifest.records || {})) {
    if (!entry || typeof entry !== 'object') { problems.push(`${id}: not an object`); continue; }
    if (!Array.isArray(entry.fields) || entry.fields.some(f => !FIELDS.includes(f))) problems.push(`${id}: fields must be a subset of ${FIELDS.join(', ')}`);
    else if (entry.reuse === true && !entry.fields.includes('title')) problems.push(`${id}: reuse needs at least the title field`);
    if (entry.recommend === false && (typeof entry.contextReason !== 'string' || !entry.contextReason.trim())) problems.push(`${id}: contextReason is required when recommend is false`);
  }
  return { ok: problems.length === 0, problems };
}

// Records with their rights attached; anything not authorized for reuse is
// dropped. An invalid authorization authorizes nothing.
function applyAuthorization(records, manifest) {
  const { ok } = validateAuthorization(manifest);
  if (!ok) return [];
  const out = [];
  for (const record of Array.isArray(records) ? records : []) {
    const entry = manifest.records[record.id];
    if (!entry || entry.reuse !== true) continue;
    // Field-level rights apply to reuse too: unauthorized text is removed
    // before anything can match on it or show it, and AI-generated concepts
    // are kept only where AI processing is authorized.
    const allowed = new Set(entry.fields);
    out.push(Object.freeze({
      ...record,
      title: allowed.has('title') ? record.title : '',
      summary: allowed.has('summary') ? record.summary : '',
      detail: allowed.has('detail') ? record.detail : '',
      builtWith: Object.freeze(allowed.has('builtWith') ? [...(record.builtWith || [])] : []),
      concepts: entry.aiProcessing === true ? record.concepts || null : null,
      rights: Object.freeze({
        reuse: true,
        aiProcessing: entry.aiProcessing === true,
        fields: Object.freeze([...entry.fields]),
        recommend: entry.recommend !== false && record.recommend !== false,
        contextReason: entry.contextReason || record.contextReason || null,
        scope: manifest.scope,
        authorizedBy: manifest.authorizedBy,
        authorizedAt: manifest.authorizedAt,
        basis: manifest.basis,
      }),
    }));
  }
  return out;
}

// Exactly what may be sent to Gemini for each record: only records
// authorized for AI processing, only their authorized fields. Each entry is
// registered here, so a request can only be built from entries this
// function issued (enrich.js buildRequest checks).
const issued = new WeakSet();
function aiPayload(authorizedRecords) {
  return (Array.isArray(authorizedRecords) ? authorizedRecords : []).filter(r => r?.rights?.reuse === true && r.rights.aiProcessing === true).map(r => {
    const entry = { id: r.id };
    for (const field of r.rights.fields) entry[field] = field === 'builtWith' ? Object.freeze([...r.builtWith]) : r[field];
    Object.freeze(entry);
    issued.add(entry);
    return entry;
  });
}
const isAuthorizedPayload = (entry) => !!entry && typeof entry === 'object' && issued.has(entry);
// Reuse: a record carrying granted reuse rights (from applyAuthorization).
const { reusable } = require('../../assets/js/external-knowledge.js');

// A draft for the owner to review and sign: every imported record, all
// rights off until set, nothing authorized by default.
function draftAuthorization(records, { source = 'CharlestonHacks Devpost', scope = 'offline-evaluation' } = {}) {
  return {
    schemaVersion: 1,
    source,
    authorizedBy: '',
    authorizedAt: '',
    basis: '',
    scope,
    records: Object.fromEntries(records.map(r => [r.id, {
      title: r.title,
      reuse: false,
      aiProcessing: false,
      fields: ['title', 'summary', 'builtWith'],
      ...(r.recommend === false ? { recommend: false, contextReason: r.contextReason } : {}),
    }])),
  };
}

module.exports = { FIELDS, validateAuthorization, applyAuthorization, aiPayload, isAuthorizedPayload, reusable, draftAuthorization };
