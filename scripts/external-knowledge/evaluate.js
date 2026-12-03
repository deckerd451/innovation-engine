#!/usr/bin/env node
'use strict';

// Evaluation: does external knowledge give members better connections than
// native retrieval alone, and does Gemini enrichment beat keyword matching?
//
// Configurations (same queries, same gold labels):
//   native-only      Discover's own projectMatches (assets/js/discover.js)
//   lexical-469      PR #469's matcher, as a baseline
//   lexical          retrieve.js without any concepts
//   enriched         retrieve.js with cached record concepts + query concepts
//   native+enriched  both, as a member would see them
// Metrics: precision@1, precision, recall, false positives and negatives,
// abstention on irrelevant queries, duplicate suppression, attribution and
// historical/upcoming labelling, and Gemini requests per query.
//
// Library + CLI. The CLI evaluates a real export locally and prints aggregate
// numbers only: no titles, descriptions or rows.
//
//   node scripts/external-knowledge/evaluate.js --csv export.csv --queries eval.json \
//     [--concepts concepts.json] [--query-concepts query-concepts.json] [--split heldout]

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { KINDS, LABELS, importDevpostCsv, attachConcepts, canonicalDevpostUrl } = require('./records.js');
const { retrieve, duplicateOf } = require('./retrieve.js');
const { applyAuthorization, validateAuthorization } = require('./authorization.js');
const baseline469 = require('./baseline-lexical-469.js');

// Discover's real native matcher, loaded from the app's own file.
let discoverTesting = null;
function nativeMatcher() {
  if (discoverTesting) return discoverTesting;
  const source = fs.readFileSync(path.join(__dirname, '../../assets/js/discover.js'), 'utf8');
  const window = { addEventListener() {}, removeEventListener() {}, dispatchEvent() {} };
  const sandbox = { window, console: { log() {}, warn() {}, error() {} }, document: {}, setTimeout, clearTimeout, URL, Date, Math, JSON, Set, Map, Promise, Number, String, Array, Object, RegExp };
  vm.runInNewContext(source, sandbox, { filename: 'discover.js' });
  if (!window.DiscoverTesting?.projectMatches) throw new Error('DiscoverTesting.projectMatches not found');
  discoverTesting = window.DiscoverTesting;
  return discoverTesting;
}

function nativeResults(text, nativeProjects) {
  const { reflect, projectMatches } = nativeMatcher();
  const data = { me: { id: '__evaluator__' }, projects: nativeProjects, membership: new Map() };
  return projectMatches(reflect(text, []), data).slice(0, 3).map(item => ({ id: `native:${item.entityId}`, kind: 'native-project', title: item.title }));
}

const CONFIGS = ['native-only', 'lexical-469', 'lexical', 'enriched', 'native+enriched'];

function run(config, query, { records, nativeProjects, queryConcepts, now }) {
  const external = (concepts, withRecordConcepts) => retrieve(query.text, {
    records: withRecordConcepts ? records : records.map(r => ({ ...r, concepts: null })),
    queryConcepts: concepts,
    nativeProjects,
    now,
  });
  switch (config) {
    case 'native-only': return { items: nativeResults(query.text, nativeProjects), suppressed: [], context: [] };
    case 'lexical-469': {
      const items = records.filter(r => r.kind === KINDS.HISTORICAL && r.rights?.reuse === true).map(r => ({ id: r.id, title: r.title, summary: r.summary, url: r.source.url }));
      return { items: baseline469.matchProjects(query.text, items).map(r => ({ id: r.id, kind: KINDS.HISTORICAL, label: 'historical submission', url: r.url, source: 'Devpost' })), suppressed: [], context: [] };
    }
    case 'lexical': { const r = external([], false); return { items: r.results, suppressed: r.suppressed, context: r.context }; }
    case 'enriched': { const r = external(queryConcepts[query.id] || [], true); return { items: r.results, suppressed: r.suppressed, context: r.context }; }
    case 'native+enriched': {
      const r = external(queryConcepts[query.id] || [], true);
      return { items: [...nativeResults(query.text, nativeProjects), ...r.results], suppressed: r.suppressed, context: r.context };
    }
    default: throw new Error(`unknown config ${config}`);
  }
}

const ratio = (a, b) => (b ? Math.round((a / b) * 1000) / 1000 : null);

// queries: [{ id, text, relevant: [ids], context: [ids], split }]. relevant:
// what should be recommended ([] means abstain). context: context-only
// records that should be found as context and never recommended.
// duplicateIds: external records that duplicate a native project. When not
// given, they are derived from nativeProjects with the same rule retrieval
// uses, so a setup that shows one is always counted.
function evaluate({ records, nativeProjects = [], queries, queryConcepts = {}, now = Date.now(), duplicateIds = null, split = null }) {
  const set = split ? queries.filter(q => q.split === split) : queries;
  const dupes = new Set(duplicateIds || records.filter(r => r.kind === KINDS.HISTORICAL && duplicateOf(r, nativeProjects)).map(r => r.id));
  const report = {};
  for (const config of CONFIGS) {
    const m = { queries: set.length, answerable: 0, top1: 0, returned: 0, relevantReturned: 0, relevantTotal: 0, falsePositives: 0, falseNegatives: 0,
      negatives: 0, abstainedOnNegatives: 0, helped: 0, duplicatesShown: 0, externalShown: 0, attributed: 0, labelledCorrectly: 0, geminiRequestsAtQueryTime: 0,
      contextExpected: 0, contextFound: 0, contextRecommended: 0 };
    for (const query of set) {
      const gold = new Set(query.relevant || []);
      const { items, context = [] } = run(config, query, { records, nativeProjects, queryConcepts, now });
      for (const id of query.context || []) {
        m.contextExpected++;
        if (context.some(item => item.id === id)) m.contextFound++;
      }
      m.contextRecommended += items.filter(item => { const r = records.find(x => x.id === item.id); return r && (r.recommend === false || r.rights?.recommend === false); }).length;
      const ids = items.map(item => item.id);
      m.returned += ids.length;
      const hits = ids.filter(id => gold.has(id)).length;
      m.relevantReturned += hits;
      m.falsePositives += ids.length - hits;
      if (gold.size) {
        m.answerable++;
        m.relevantTotal += gold.size;
        m.falseNegatives += [...gold].filter(id => !ids.includes(id)).length;
        if (gold.has(ids[0])) m.top1++;
        if (hits) m.helped++;
      } else {
        m.negatives++;
        if (!ids.length) m.abstainedOnNegatives++;
      }
      for (const item of items) {
        if (dupes.has(item.id)) m.duplicatesShown++;
        if (item.kind === 'native-project') continue;
        m.externalShown++;
        if (item.url && item.source && (item.kind !== KINDS.HISTORICAL || canonicalDevpostUrl(item.url) === item.url)) m.attributed++;
        const record = records.find(r => r.id === item.id);
        // Any label that says plainly what it is counts: past for projects, upcoming for events.
        const labelOk = (item.kind === KINDS.HISTORICAL ? /historical|past/i.test(item.label || '') : item.label === LABELS[KINDS.EVENT])
          && (item.kind !== KINDS.EVENT || Date.parse(record?.facts?.endsAt) > now)
          && record?.facts?.activity === 'unknown' && record?.facts?.makersAvailable === 'unknown';
        if (labelOk) m.labelledCorrectly++;
      }
    }
    report[config] = {
      ...m,
      precisionAt1: ratio(m.top1, m.answerable),
      precision: ratio(m.relevantReturned, m.returned),
      recall: ratio(m.relevantReturned, m.relevantTotal),
      abstention: ratio(m.abstainedOnNegatives, m.negatives),
      helpedRate: ratio(m.helped, m.answerable),
      attribution: ratio(m.attributed, m.externalShown),
      labelling: ratio(m.labelledCorrectly, m.externalShown),
      contextRecall: ratio(m.contextFound, m.contextExpected),
    };
  }
  return report;
}

function table(report) {
  const cols = ['precisionAt1', 'precision', 'recall', 'falsePositives', 'falseNegatives', 'abstention', 'helpedRate', 'duplicatesShown', 'contextRecommended', 'contextRecall', 'attribution', 'labelling', 'geminiRequestsAtQueryTime'];
  const head = ['config', ...cols].join('\t');
  return [head, ...Object.entries(report).map(([config, m]) => [config, ...cols.map(c => (m[c] === null ? '—' : m[c]))].join('\t'))].join('\n');
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const arg = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : null; };
  try {
    if (!arg('--csv') || !arg('--queries') || !arg('--authorization')) throw new Error('usage: --csv export.csv --authorization authorization.json --queries eval.json [--concepts c.json] [--query-concepts q.json] [--native native.json] [--duplicates ids.json] [--split dev|heldout]');
    const { records: imported, counts } = importDevpostCsv(fs.readFileSync(arg('--csv'), 'utf8'));
    const authorization = JSON.parse(fs.readFileSync(arg('--authorization'), 'utf8'));
    const check = validateAuthorization(authorization);
    if (!check.ok) throw new Error(`Authorization not usable: ${check.problems.join('; ')}`);
    const authorized = applyAuthorization(imported, authorization);
    const cache = arg('--concepts') ? JSON.parse(fs.readFileSync(arg('--concepts'), 'utf8')) : null;
    const records = cache ? attachConcepts(authorized, cache).map((r, i) => Object.freeze({ ...r, rights: authorized[i].rights })) : authorized;
    const qcache = arg('--query-concepts') ? JSON.parse(fs.readFileSync(arg('--query-concepts'), 'utf8')) : null;
    const queryConcepts = Object.fromEntries(Object.entries(qcache?.records || {}).map(([id, v]) => [id, v.terms]));
    const nativeProjects = arg('--native') ? JSON.parse(fs.readFileSync(arg('--native'), 'utf8')) : [];
    const queries = JSON.parse(fs.readFileSync(arg('--queries'), 'utf8'));
    // Explicit labels (a JSON array of record ids) add to those derived from --native.
    const extra = arg('--duplicates') ? JSON.parse(fs.readFileSync(arg('--duplicates'), 'utf8')) : [];
    const duplicateIds = [...new Set([...records.filter(r => r.kind === KINDS.HISTORICAL && duplicateOf(r, nativeProjects)).map(r => r.id), ...extra])];
    if (!nativeProjects.length && !extra.length) console.log('Note: no --native projects or --duplicates labels, so duplicate suppression is not measured.');
    console.log(`Import: ${counts.rows} rows, ${counts.imported} imported, ${counts.hidden} not gallery-visible (excluded), ${counts.invalid} invalid, ${counts.duplicate} duplicate. Authorized for reuse: ${records.length} (${records.filter(r => r.recommend === false || r.rights.recommend === false).length} context-only).`);
    console.log(`Concepts: records ${cache ? `${Object.keys(cache.records || {}).length} (${cache.model}, ${cache.requests} request)` : 'none'}; queries ${qcache ? `${Object.keys(qcache.records || {}).length} (${qcache.requests} request)` : 'none'}.`);
    console.log(table(evaluate({ records, nativeProjects, queries, queryConcepts, duplicateIds, split: arg('--split') })));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}

module.exports = { evaluate, table, nativeResults, CONFIGS };
