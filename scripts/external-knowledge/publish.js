#!/usr/bin/env node
'use strict';

// Writes the reviewed external knowledge file Discover reads during the pilot
// (data/external-knowledge.json), like data/hpe-published-opportunities.json.
//
// Only with an owner-signed authorization whose scope is "production"; only
// records authorized for reuse; only their authorized fields; cached Gemini
// concepts only for records also authorized for AI processing, marked
// unverified. Hidden submissions never reach the export's import.
//
//   node scripts/external-knowledge/publish.js --csv export.csv [--csv another.csv …] \
//     --authorization authorization.json [--concepts concepts.json] --out data/external-knowledge.json
//
// Several exports (one per hackathon) are imported separately and combined;
// each project keeps its own hackathon as its source.

const fs = require('node:fs');
const { importDevpostCsv, attachConcepts } = require('./records.js');
const { validateAuthorization, applyAuthorization } = require('./authorization.js');

function publish({ records, authorization, concepts = null, now = new Date() }) {
  const check = validateAuthorization(authorization);
  if (!check.ok) throw new Error(`Authorization not usable: ${check.problems.join('; ')}`);
  if (authorization.scope !== 'production') throw new Error('A production file needs an authorization with scope "production"');
  const authorized = applyAuthorization(records, authorization);
  if (!authorized.length) throw new Error('No record is authorized for reuse');
  const enriched = concepts ? attachConcepts(authorized, concepts) : authorized;
  return {
    schemaVersion: 1,
    publishedAt: now.toISOString(),
    authorization: {
      source: authorization.source, authorizedBy: authorization.authorizedBy, authorizedAt: authorization.authorizedAt,
      basis: authorization.basis, scope: authorization.scope,
    },
    records: enriched.map((record, index) => {
      const rights = authorized[index].rights;
      const out = {
        id: record.id, kind: record.kind, label: record.label,
        source: { ...record.source }, facts: { ...record.facts },
        title: '', summary: '', detail: '', builtWith: [],
        rights: { reuse: true, recommend: rights.recommend },
      };
      for (const field of rights.fields) out[field] = field === 'builtWith' ? [...record.builtWith] : record[field];
      if (!rights.recommend) out.contextReason = rights.contextReason;
      if (rights.aiProcessing && record.concepts) out.concepts = { ...record.concepts, terms: [...record.concepts.terms] };
      return out;
    }),
  };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const arg = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : null; };
  const all = (name) => argv.flatMap((v, i) => (v === name && argv[i + 1] ? [argv[i + 1]] : []));
  try {
    if (!arg('--csv') || !arg('--authorization') || !arg('--out')) throw new Error('usage: --csv export.csv [--csv another.csv …] --authorization authorization.json [--concepts concepts.json] --out data/external-knowledge.json');
    const seen = new Set();
    const records = all('--csv').flatMap(path => importDevpostCsv(fs.readFileSync(path, 'utf8')).records).filter(r => !seen.has(r.id) && seen.add(r.id));
    const file = publish({
      records,
      authorization: JSON.parse(fs.readFileSync(arg('--authorization'), 'utf8')),
      concepts: arg('--concepts') ? JSON.parse(fs.readFileSync(arg('--concepts'), 'utf8')) : null,
    });
    fs.writeFileSync(arg('--out'), `${JSON.stringify(file, null, 2)}\n`);
    console.log(`Published ${file.records.length} record(s) (${file.records.filter(r => !r.rights.recommend).length} context-only, ${file.records.filter(r => r.concepts).length} with cached concepts).`);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}

module.exports = { publish };
