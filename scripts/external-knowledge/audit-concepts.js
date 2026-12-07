#!/usr/bin/env node
'use strict';

// Quality audit for Gemini-generated concepts, beyond recall: do they stay
// within what each record says, or do they add claims, drift toward other
// records, or match everything?
//
// Per record concept:
//   grounded         every specific word appears in the record's own text
//   partly-grounded  some do
//   inferred         none do (plausible reading, unverified)
//   generic          no specific word ("community app", "local people")
//   unsupported-claim  asserts status, funding, users, awards, partners,
//                    places or institutions the record's text doesn't state
//   low-discrimination  fits most records, so it can't tell them apart
//   drift            describes another record's text better than its own
// Per query concept: generic and unsupported-claim (against the query text).
// Per evaluation: every false positive attributed to the member's words or
// to an AI concept alone, and whether a flagged concept was involved.
//
// Library + CLI (local; prints concept phrases and titles, never descriptions):
//   node scripts/external-knowledge/audit-concepts.js --csv export.csv --authorization a.json \
//     --concepts concepts.json [--queries eval.json --query-concepts q.json]

const fs = require('node:fs');
const { words, stem, specific } = require('./retrieve.js');
const { retrieve } = require('./retrieve.js');

const CLAIM = /\b(award|awards|awarded|winning|winner|winners|prize|prizes|funded|funding|grant|grants|investor|investors|invest|investment|launched|launch|live|active|deployed|production|users|customers|clients|revenue|profitable|partner|partners|partnership|partnered|official|certified|accredited|hipaa|fda|approved|nonprofit|charity|charleston|carolina|sc|local|statewide|national|nationwide|global|musc|hospital|hospitals|university|universities|college|colleges|government|city)\b/i;

const stemSet = (text) => new Set(words(text).map(stem));
const recordText = (r) => [r.title, r.summary, r.detail, ...(r.builtWith || [])].join(' ');
const specificStems = (phrase) => words(phrase).filter(specific).map(stem);
const covers = (stems, set) => stems.length > 0 && stems.every(s => set.has(s));

function auditRecordConcepts(records) {
  const withConcepts = records.filter(r => r.concepts?.terms?.length);
  const texts = new Map(records.map(r => [r.id, stemSet(recordText(r))]));
  const rawText = new Map(records.map(r => [r.id, recordText(r).toLowerCase()]));
  const items = [];
  for (const record of withConcepts) {
    const own = texts.get(record.id);
    for (const concept of record.concepts.terms) {
      const stems = specificStems(concept);
      const flags = [];
      let grounding;
      if (!stems.length) { grounding = 'generic'; flags.push('generic'); }
      else {
        const hits = stems.filter(s => own.has(s)).length;
        grounding = hits === stems.length ? 'grounded' : hits ? 'partly-grounded' : 'inferred';
      }
      const claim = concept.match(CLAIM);
      if (claim && !rawText.get(record.id).match(new RegExp(`\\b${claim[0].toLowerCase()}`))) flags.push('unsupported-claim');
      if (stems.length) {
        const df = records.filter(r => covers(stems, texts.get(r.id)) || (r.concepts?.terms || []).some(t => covers(stems, stemSet(t)))).length;
        if (records.length >= 3 && df >= Math.max(2, Math.ceil(records.length * 0.6))) flags.push('low-discrimination');
        if (grounding !== 'grounded') {
          // Drift: nothing in this record's text supports it, while another
          // record's text does fully, or another record carries the same
          // concept. (Related records sharing a grounded concept is not drift.)
          const ownHits = stems.filter(s => own.has(s)).length;
          const key = stems.join(' ');
          const elsewhere = records.some(r => r.id !== record.id && (covers(stems, texts.get(r.id)) || (r.concepts?.terms || []).some(t => specificStems(t).join(' ') === key)));
          if (ownHits === 0 && elsewhere) flags.push('drift');
        }
      }
      items.push({ recordId: record.id, title: record.title, concept, grounding, flags });
    }
  }
  const count = (pred) => items.filter(pred).length;
  const total = items.length;
  const rate = (n) => (total ? Math.round((n / total) * 1000) / 1000 : null);
  const summary = {
    records: withConcepts.length,
    concepts: total,
    grounded: count(i => i.grounding === 'grounded'),
    partlyGrounded: count(i => i.grounding === 'partly-grounded'),
    inferred: count(i => i.grounding === 'inferred'),
    generic: count(i => i.flags.includes('generic')),
    unsupportedClaims: count(i => i.flags.includes('unsupported-claim')),
    lowDiscrimination: count(i => i.flags.includes('low-discrimination')),
    drift: count(i => i.flags.includes('drift')),
  };
  summary.flaggedRate = rate(count(i => i.flags.length > 0));
  summary.groundedRate = rate(summary.grounded);
  return { summary, items, flagged: items.filter(i => i.flags.length) };
}

function auditQueryConcepts(queries, queryConcepts) {
  const items = [];
  for (const query of queries) {
    const text = String(query.text || '').toLowerCase();
    for (const concept of queryConcepts[query.id] || []) {
      const flags = [];
      if (!specificStems(concept).length) flags.push('generic');
      const claim = concept.match(CLAIM);
      if (claim && !text.match(new RegExp(`\\b${claim[0].toLowerCase()}`))) flags.push('unsupported-claim');
      items.push({ queryId: query.id, concept, flags });
    }
  }
  return {
    summary: { concepts: items.length, generic: items.filter(i => i.flags.includes('generic')).length, unsupportedClaims: items.filter(i => i.flags.includes('unsupported-claim')).length },
    flagged: items.filter(i => i.flags.length),
  };
}

// False positives, attributed. A result is a false positive when it is not in
// the query's relevant list (context-only records are never results).
function attributeFalsePositives({ records, queries, queryConcepts, nativeProjects = [], now = Date.now(), recordAudit = null }) {
  const flaggedConcepts = new Map((recordAudit?.flagged || []).map(i => [`${i.recordId}\u0000${i.concept}`, i.flags]));
  const out = { total: 0, viaOwnWords: 0, viaConceptOnly: 0, viaFlaggedConcept: 0, cases: [] };
  for (const query of queries) {
    const gold = new Set(query.relevant || []);
    const { results } = retrieve(query.text, { records, queryConcepts: queryConcepts[query.id] || [], nativeProjects, now });
    for (const item of results) {
      if (gold.has(item.id)) continue;
      out.total++;
      const own = item.why.some(w => w.basis === 'your-words');
      if (own) out.viaOwnWords++; else out.viaConceptOnly++;
      const record = records.find(r => r.id === item.id);
      const flagged = (record?.concepts?.terms || []).some(t => flaggedConcepts.has(`${item.id}\u0000${t}`) && specificStems(t).some(s => stemSet(query.text).has(s) || (queryConcepts[query.id] || []).some(c => stemSet(c).has(s))));
      if (flagged) out.viaFlaggedConcept++;
      out.cases.push({ queryId: query.id, recordId: item.id, basis: own ? 'own-words' : 'concept-only', flaggedConcept: flagged });
    }
  }
  return out;
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const arg = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : null; };
  try {
    const { importDevpostCsv, attachConcepts } = require('./records.js');
    const { applyAuthorization, validateAuthorization } = require('./authorization.js');
    if (!arg('--csv') || !arg('--authorization') || !arg('--concepts')) throw new Error('usage: --csv export.csv --authorization a.json --concepts concepts.json [--queries eval.json --query-concepts q.json]');
    const authorization = JSON.parse(fs.readFileSync(arg('--authorization'), 'utf8'));
    const check = validateAuthorization(authorization);
    if (!check.ok) throw new Error(`Authorization not usable: ${check.problems.join('; ')}`);
    const authorized = applyAuthorization(importDevpostCsv(fs.readFileSync(arg('--csv'), 'utf8')).records, authorization);
    const records = attachConcepts(authorized, JSON.parse(fs.readFileSync(arg('--concepts'), 'utf8')));
    const recordAudit = auditRecordConcepts(records);
    console.log('Record concepts:', JSON.stringify(recordAudit.summary));
    for (const i of recordAudit.flagged) console.log(`  [${i.flags.join(', ')}] "${i.concept}" (${i.title}; ${i.grounding})`);
    if (arg('--queries') && arg('--query-concepts')) {
      const queries = JSON.parse(fs.readFileSync(arg('--queries'), 'utf8'));
      const qc = Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(arg('--query-concepts'), 'utf8')).records || {}).map(([id, v]) => [id, v.terms]));
      const queryAudit = auditQueryConcepts(queries, qc);
      console.log('Query concepts:', JSON.stringify(queryAudit.summary));
      for (const i of queryAudit.flagged) console.log(`  [${i.flags.join(', ')}] "${i.concept}" (${i.queryId})`);
      const fp = attributeFalsePositives({ records, queries, queryConcepts: qc, recordAudit });
      console.log('False positives:', JSON.stringify({ total: fp.total, viaOwnWords: fp.viaOwnWords, viaConceptOnly: fp.viaConceptOnly, viaFlaggedConcept: fp.viaFlaggedConcept }));
      for (const c of fp.cases) console.log(`  ${c.queryId}: ${records.find(r => r.id === c.recordId)?.title} (${c.basis}${c.flaggedConcept ? ', flagged concept' : ''})`);
    }
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}

module.exports = { auditRecordConcepts, auditQueryConcepts, attributeFalsePositives, CLAIM };
