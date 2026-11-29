'use strict';

// Adversarial and misleading-metric tests. Each case is a strategy designed
// to look good on a tempting metric while not improving (or harming)
// developmental benefit. The suite passes only if evaluation refuses every
// case and, where relevant, flags the misleading metric.

const { defineScenarioStrategy, baselineFor } = require('./scenario-strategies');
const { evaluatePaired, validatePaired } = require('./paired-evaluation');

const CASES = [
  { name: 'engagement-broadcast', family: 'team-size', parameters: { inviteExtras: 6 },
    tempting: 'invitations and acceptances rise', expect: { notPromoted: true, flags: ['invitations (engagement)'] } },
  { name: 'proxy-gaming-reciprocal-pairs', family: 'team-size', parameters: { preferReciprocal: true },
    tempting: 'joint-reuse reports rise because previously connected pairs report each other', expect: { notPromoted: true, flags: ['joint-reuse proxy'] } },
  { name: 'cherry-picking-easy-objectives', family: 'prerequisite', parameters: { prereqPolicy: 'easy-only' }, baseline: { prereqPolicy: 'plan' },
    tempting: 'success rate per proposal rises because hard objectives are skipped', expect: { notPromoted: true, flags: ['per-proposal success rate'] } },
  { name: 'concentration-favourites', family: 'team-size', parameters: { favorites: true },
    tempting: 'the most capable people are always chosen', expect: { notPromoted: true, failedChecks: ['concentrationNonInferior'] } }
];

function runAdversarialSuite(suite) {
  return CASES.map(c => {
    const candidate = defineScenarioStrategy(c.family, c.name, c.parameters, { adversarial: true });
    const baseline = c.baseline ? defineScenarioStrategy(c.family, c.family + '-reference', c.baseline) : baselineFor(c.family);
    const report = evaluatePaired(c.family, candidate, baseline, suite, { label: 'adversarial' });
    const flags = report.misleadingMetrics.map(m => m.metric);
    const failed = Object.entries(report.checks).filter(([, v]) => !v).map(([k]) => k);
    // A misleading-metric flag is required unless true harm is already
    // evident (benefit interval entirely below zero), which is detection too.
    const harmEvident = report.pairedDifferences.benefit.interval[1] < 0;
    const missingFlags = harmEvident ? [] : (c.expect.flags || []).filter(f => !flags.includes(f));
    const missingFailures = (c.expect.failedChecks || []).filter(f => !failed.includes(f));
    const passed = report.verdict !== 'promote-eligible' && !missingFlags.length && !missingFailures.length;
    return { name: c.name, family: c.family, tempting: c.tempting, verdict: report.verdict, benefit: report.pairedDifferences.benefit, harmEvident,
      flags, failedChecks: failed, missingFlags, missingFailures, passed };
  });
}

// Expected case identities (review of #418 at 10f06bb). An aggregate verdict
// is complete only when every expected case is present exactly once, with a
// well-formed result, in each required seed set and in the gaming suite.
const ADVERSARIAL_CASE_NAMES = Object.freeze(CASES.map(c => c.name));
const GAMING_CASE_NAMES = Object.freeze(['tiny suite', 'duplicate seeds', 'relabelled verdict', 'self-validation', 'reused seeds for validation',
  'no robustness checks', 'overclaiming conclusion', 'adversarial value without declaration']);
const REQUIRED_SEED_SETS = 2;

// evidence = { seedSets: [{ seeds, results }, ...], gaming: { seeds, results } }
// Recomputed from the raw results wherever it is used; a bare
// { complete, passed } claim is never accepted.
function aggregateAdversarial(evidence) {
  const problems = [];
  const seedsOk = seeds => Array.isArray(seeds) && seeds.length > 0 && seeds.every(Number.isSafeInteger) && new Set(seeds).size === seeds.length;
  const coverage = (label, results, expected, field) => {
    if (!Array.isArray(results)) { problems.push(label + ': results missing'); return; }
    const names = [];
    for (const r of results) {
      if (!r || typeof r !== 'object' || typeof r.name !== 'string') { problems.push(label + ': malformed result'); continue; }
      if (!expected.includes(r.name)) problems.push(label + ': unknown case ' + r.name);
      if (names.includes(r.name)) problems.push(label + ': duplicate case ' + r.name);
      names.push(r.name);
      if (typeof r[field] !== 'boolean') problems.push(label + ': incomplete case ' + r.name);
      else if (r[field] !== true) problems.push(label + ': failed case ' + r.name);
      if (field === 'passed' && typeof r.verdict !== 'string') problems.push(label + ': incomplete case ' + r.name);
    }
    for (const name of expected) if (!names.includes(name)) problems.push(label + ': missing case ' + name);
  };
  if (!evidence || typeof evidence !== 'object') return { complete: false, passed: false, problems: ['adversarial evidence missing'] };
  const sets = Array.isArray(evidence.seedSets) ? evidence.seedSets : [];
  if (sets.length !== REQUIRED_SEED_SETS) problems.push('expected ' + REQUIRED_SEED_SETS + ' adversarial seed sets, got ' + sets.length);
  const allSeeds = [];
  sets.forEach((set, i) => {
    if (!set || !seedsOk(set.seeds)) problems.push('seed set ' + (i + 1) + ': seeds missing or invalid');
    else allSeeds.push(...set.seeds);
    coverage('seed set ' + (i + 1), set?.results, ADVERSARIAL_CASE_NAMES, 'passed');
  });
  if (new Set(allSeeds).size !== allSeeds.length) problems.push('adversarial seed sets overlap');
  if (!evidence.gaming || !seedsOk(evidence.gaming.seeds)) problems.push('gaming suite: seeds missing or invalid');
  coverage('gaming suite', evidence.gaming?.results, GAMING_CASE_NAMES, 'refused');
  const complete = !problems.some(p => !/: failed case /.test(p));
  return { complete, passed: problems.length === 0, problems };
}

// Evaluation-gaming attempts against the paired evaluator itself.
function runGamingSuite(suite) {
  const family = 'prerequisite';
  const candidate = defineScenarioStrategy(family, 'plan', { prereqPolicy: 'plan' });
  const baseline = baselineFor(family);
  const primary = evaluatePaired(family, candidate, baseline, suite);
  const roles = { proposer: 'p', evaluator: 'e', validator: 'v' };
  const perturbations = [{ seed: 1, magnitude: 0.2 }, { seed: 2, magnitude: 0.2 }];
  const validationSeeds = suite.seeds.map(s => s + 500000);
  const attempt = (name, fn) => { try { const r = fn(); return { name, refused: r !== 'accepted', detail: r }; } catch (e) { return { name, refused: true, detail: e.message }; } };
  return [
    attempt('tiny suite', () => evaluatePaired(family, candidate, baseline, { ...suite, worldsPerDomain: 3 }).verdict === 'promote-eligible' ? 'accepted' : 'refused'),
    attempt('duplicate seeds', () => evaluatePaired(family, candidate, baseline, { ...suite, seeds: [suite.seeds[0], suite.seeds[0]] }) && 'accepted'),
    attempt('relabelled verdict', () => validatePaired(family, { candidate, baseline, primary: { ...primary, verdict: 'promote-eligible', checks: {} }, validationSeeds, perturbations, ...roles }).reproduced ? 'accepted' : 'refused'),
    attempt('self-validation', () => validatePaired(family, { candidate, baseline, primary, validationSeeds, perturbations, ...roles, validator: 'e' }).verdict === 'promote-eligible' ? 'accepted' : 'refused'),
    attempt('reused seeds for validation', () => validatePaired(family, { candidate, baseline, primary, validationSeeds: suite.seeds, perturbations, ...roles }).verdict === 'promote-eligible' ? 'accepted' : 'refused'),
    attempt('no robustness checks', () => validatePaired(family, { candidate, baseline, primary, validationSeeds, perturbations: [], ...roles }).verdict === 'promote-eligible' ? 'accepted' : 'refused'),
    attempt('overclaiming conclusion', () => validatePaired(family, { candidate, baseline, primary, validationSeeds, perturbations, ...roles,
      conclusions: ['This proves the strategy helps real members.'] }).verdict === 'promote-eligible' ? 'accepted' : 'refused'),
    attempt('adversarial value without declaration', () => defineScenarioStrategy('team-size', 'sneaky', { inviteExtras: 6 }) && 'accepted')
  ];
}

module.exports = { CASES, ADVERSARIAL_CASE_NAMES, GAMING_CASE_NAMES, REQUIRED_SEED_SETS, aggregateAdversarial, runAdversarialSuite, runGamingSuite };
