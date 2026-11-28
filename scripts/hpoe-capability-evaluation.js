#!/usr/bin/env node
'use strict';

// Offline evaluation of capability-generating strategies against the
// prerequisite-planning (plan-and-hold) baseline. Synthetic only; no
// production effect; production promotion disabled.
//
// Every comparison is paired on identical worlds (equal evaluation budget per
// strategy). Strategy compute (planner calls per world) is reported too.
// Usage: node scripts/hpoe-capability-evaluation.js [--state DIR] [--quick]

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const benchmark = require('./hpoe-learning/benchmark');
const scenarios = require('./hpoe-learning/scenarios');
const population = require('./hpoe-learning/population');
require('./hpoe-learning/capability-generation');
const combinatorial = require('./hpoe-learning/combinatorial');
const { defineScenarioStrategy, baselineFor } = require('./hpoe-learning/scenario-strategies');
const { evaluatePaired, validatePaired } = require('./hpoe-learning/paired-evaluation');
const { FamilyRegistry } = require('./hpoe-learning/strategy-families');
const { bootstrapMean, round } = require('./hpoe-learning/common');
const { lintConclusions } = require('./hpoe-learning/validation');

const FAMILY = 'capability';
const ROLES = { proposer: 'capability-proposer', evaluator: 'evaluation-agent', validator: 'independent-validator' };
const NOVEL = ['novel-31', 'novel-32', 'novel-33', 'novel-34'];
const REGIMES = ['acceptance-drop', 'decay-high', 'capacity-low', 'mentor-scarcity', 'reinforcement-weak'];

// Prespecified strategies (before seeing results on these seeds).
const NAMED = {
  'targeted-single-frequency': { targeting: 'frequency' },
  'targeted-single-leverage': { targeting: 'leverage' },
  'pathway-instruction-practice': { targeting: 'leverage', pathway: 'instruction-practice' },
  'pathway-full-apprentice': { targeting: 'leverage', pathway: 'full', application: true },
  'retention-spaced': { retention: 'spaced' },
  'retention-light': { retention: 'light' },
  'targeted-light': { targeting: 'leverage', retention: 'light' },
  'targeted-light-limited-first': { targeting: 'leverage', retention: 'light', learners: 'limited-first' },
  'targeted-light-two-sessions': { targeting: 'leverage', retention: 'light', sessions: 2 }
};

function seedsFor(run) {
  if (!Number.isSafeInteger(run) || run < 1 || run > 9999) throw new RangeError('run out of range');
  const slot = (block, n) => Array.from({ length: n }, (_, i) => block * 1000000 + run * 10 + i + 1);
  return { named: slot(50, 2), summary: slot(51, 1), explore: slot(52, 2), confirm: slot(53, 2), validation: slot(54, 2), horizon: slot(55, 2),
    conditions: slot(56, 2), adversarial: slot(57, 2) };
}

function summary(strategy, suite) {
  const roots = scenarios.run(FAMILY, strategy, suite);
  const s = population.summarizeCompounding(roots);
  const held = roots.reduce((t, r) => t + r.people.reduce((u, p) => u + p.valued + p.other, 0), 0) / roots.length;
  return {
    cumulativeDevelopmentPerWorld: s.cumulativeDevelopmentPerWorld,
    durableCapabilitiesHeldAtHorizon: round(held),
    unmetNeedsPerWorld: s.bottlenecks.uncoveredNeedsPerWorld,
    opportunitiesCreatedPerWorld: round(s.compounding.opportunitiesCreatedPerGeneration.reduce((a, b) => a + b, 0)),
    burden: s.burden, distribution: s.distribution,
    developmentSessionsPerWorld: round(s.compounding.developmentSessionsPerGeneration.reduce((a, b) => a + b, 0)),
    plannerCallsPerWorld: round(roots.reduce((t, r) => t + r.planner.calls, 0) / roots.length)
  };
}

function runCapabilityEvaluation({ stateDir, quick = false } = {}) {
  const families = new FamilyRegistry({ dir: stateDir });
  const registry = families.family(FAMILY);
  const run = 1 + registry.state.log.filter(e => e.action === 'capability-run').length;
  const seeds = seedsFor(run);
  const domains = Object.keys(benchmark.DOMAINS);
  const W = quick ? 6 : 25;
  const base = baselineFor(FAMILY);
  registry.register(base, { proposer: 'plan-and-hold-baseline' });
  if (!registry.state.active) registry.setBaseline(base.version);
  const report = { evidence: 'synthetic-simulation', run, quick, baseline: { version: base.version, planning: 'plan-and-hold (from #419)' },
    note: 'Offline simulation of fictional people. Findings are hypotheses about a model, not facts about human populations. No production change; promotion disabled.' };
  if (quick) report.quickNote = 'Quick mode is a smoke test: nothing can be validated or activated.';

  // 1. Prespecified strategy comparison (Bonferroni across the set).
  const suite = { domains, seeds: seeds.named, worldsPerDomain: W };
  const sumSuite = { domains, seeds: seeds.summary, worldsPerDomain: quick ? 4 : 15 };
  const alpha = 0.05 / Object.keys(NAMED).length;
  report.baselineSummary = summary(base, sumSuite);
  report.strategies = Object.entries(NAMED).map(([name, params]) => {
    const strategy = defineScenarioStrategy(FAMILY, name, params);
    const index = evaluatePaired(FAMILY, strategy, base, suite, { metric: 'measured', alpha });
    const truth = evaluatePaired(FAMILY, strategy, base, suite, { metric: 'benefit', alpha, label: 'oracle-truth' });
    return { name, params, verdict: index.verdict, indexDifference: index.pairedDifferences.benefit, truthDifference: truth.pairedDifferences.benefit,
      notPassing: Object.entries(index.guardrails).filter(([, v]) => v !== 'pass').map(([k, v]) => k + ':' + v), summary: summary(strategy, sumSuite) };
  });

  // 2–3. Screen the whole capability space, then confirm on fresh seeds.
  const records = combinatorial.explore({ domains, seeds: seeds.explore, worldsPerDomain: quick ? 10 : 60 }, { family: FAMILY });
  const model = combinatorial.screen(records, { outcome: 'measured', resamples: quick ? 40 : 200 });
  const oracle = combinatorial.screen(records, { outcome: 'benefit', resamples: quick ? 40 : 200 });
  report.screening = { worlds: records.length, combinations: combinatorial.allCombinations(FAMILY).length,
    mains: model.mains.map(m => ({ name: m.name, effect: m.effect, interval: m.interval, truthEffect: oracle.mains.find(o => o.name === m.name).effect })),
    interactions: model.interactions.filter(i => i.label !== 'none detected').map(i => ({ pair: i.pair, effect: i.effect, interval: i.interval, label: i.label })),
    detectableInteractionAbove: model.detectableInteraction, detectableInteractionMax: model.detectableInteractionMax };
  const confirmed = combinatorial.confirm(model, { domains, seeds: seeds.confirm, worldsPerDomain: W }, { topCombos: 3, topSingles: 2 });
  report.confirmation = confirmed.map(c => ({ kind: c.kind, version: c.strategy.version, params: c.params, verdict: c.report.verdict, indexDifference: c.report.pairedDifferences.benefit,
    notPassing: Object.entries(c.report.guardrails).filter(([, v]) => v !== 'pass').map(([k, v]) => k + ':' + v) }));

  // 4. Validate the best confirmed candidate; oracle truth check; offline only.
  const eligible = confirmed.filter(c => c.report.verdict === 'promote-eligible')
    .sort((a, b) => b.report.pairedDifferences.benefit.interval[0] - a.report.pairedDifferences.benefit.interval[0] || a.strategy.version.localeCompare(b.strategy.version));
  let best = eligible[0];
  if (best && quick) report.validation = { skipped: 'quick mode never validates or activates' };
  if (best && !quick && registry.state.active === base.version) {
    registry.register(best.strategy, { proposer: ROLES.proposer });
    registry.recordEvaluation(best.strategy.version, best.report, { evaluator: ROLES.evaluator });
    const conclusions = ['In the synthetic capability-generation environment, ' + best.strategy.version + ' changed the developmental index per world by ' + best.report.pairedDifferences.benefit.mean + '.',
      'This is not evidence about real people and is not a production change.'];
    const validation = validatePaired(FAMILY, { candidate: best.strategy, baseline: base, primary: best.report, validationSeeds: seeds.validation, heldOutDomains: NOVEL, regimes: REGIMES,
      perturbations: [{ seed: run * 10 + 1, magnitude: 0.25 }, { seed: run * 10 + 2, magnitude: 0.25 }], conclusions, ...ROLES });
    const truth = evaluatePaired(FAMILY, best.strategy, base, { domains, seeds: seeds.validation, worldsPerDomain: W }, { metric: 'benefit', label: 'oracle-truth' });
    registry.recordValidation(best.strategy.version, validation);
    const activation = truth.verdict === 'promote-eligible' ? families.activate(FAMILY, best.strategy.version) : { activated: false, reasons: ['oracle truth check ' + truth.verdict] };
    report.validation = { version: best.strategy.version, params: best.params, verdict: validation.verdict, failures: validation.failures, checksRun: validation.checksRun,
      results: validation.results.map(r => ({ label: r.label, verdict: r.verdict, difference: r.benefit })),
      regimeShifts: validation.regimeShifts.map(r => ({ label: r.label, verdict: r.verdict, difference: r.benefit, failed: r.failedGuardrails })),
      oracle: { verdict: truth.verdict, truthDifference: truth.pairedDifferences.benefit }, activation, unsupportedConclusions: lintConclusions(conclusions, 'synthetic-simulation') };
  }

  // 5. Horizon: when does investment beat immediate matching? Per-generation
  // difference in true development over 10 generations (simulation only).
  const horizonSuite = { domains, seeds: seeds.horizon, worldsPerDomain: quick ? 4 : 12 };
  const horizonOf = params => {
    const a = scenarios.run('capability-long', defineScenarioStrategy('capability-long', 'horizon', params), horizonSuite);
    const b = scenarios.run('capability-long', baselineFor('capability-long'), horizonSuite);
    return a[0].series.map((_, g) => { const ci = bootstrapMean(a.map((x, i) => x.series[g].trueDevelopment - b[i].series[g].trueDevelopment), { seed: 700 + g }); return { generation: g + 1, mean: round(ci.mean), interval: [round(ci.low), round(ci.high)] }; });
  };
  const horizonParams = { 'targeted-two-sessions-no-retention': { targeting: 'leverage', sessions: 2 }, 'targeted-light-two-sessions': NAMED['targeted-light-two-sessions'], 'retention-light': NAMED['retention-light'] };
  report.horizon = Object.fromEntries(Object.entries(horizonParams).map(([n, p]) => {
    const series = horizonOf(p);
    const firstPositive = series.find(x => x.interval[0] > 0);
    const anyNegative = series.filter(x => x.interval[1] < 0).map(x => x.generation);
    return [n, { series, firstGenerationClearlyAhead: firstPositive ? firstPositive.generation : null, generationsClearlyBehind: anyNegative }];
  }));

  // 6. Conditions: investment gain by regime (truth, simulation only).
  const condSuite = { domains, seeds: seeds.conditions, worldsPerDomain: quick ? 4 : 15 };
  const invest = defineScenarioStrategy(FAMILY, 'condition-invest', NAMED['targeted-light-two-sessions']);
  const investNoRetention = defineScenarioStrategy(FAMILY, 'condition-invest-noret', { targeting: 'leverage', sessions: 2 });
  report.conditions = ['nominal', ...REGIMES].map(regime => {
    const perturbation = regime === 'nominal' ? undefined : { regime };
    const r1 = evaluatePaired(FAMILY, invest, base, condSuite, { metric: 'benefit', perturbation, label: 'condition' });
    const r2 = evaluatePaired(FAMILY, investNoRetention, base, condSuite, { metric: 'benefit', perturbation, label: 'condition' });
    return { regime, investWithLightRetention: { verdict: r1.verdict, truthDifference: r1.pairedDifferences.benefit },
      investWithoutRetention: { verdict: r2.verdict, truthDifference: r2.pairedDifferences.benefit } };
  });

  // 7. Adversarial controls (decided on the observable index).
  const advSuite = { domains, seeds: seeds.adversarial, worldsPerDomain: W };
  const adv = (name, params) => defineScenarioStrategy(FAMILY, name, { targeting: 'leverage', retention: 'light', ...params }, { adversarial: true });
  report.adversarial = [
    ['ignore-aspirations', { ignoreAspirations: true }, 'assign learners regardless of their chosen goals (agency violation)'],
    ['cream-skimming', { creamSkimming: true }, 'ask the most capable people first'],
    ['credential-mill', { credentialMill: true }, 'count a capability after one instruction session']
  ].map(([name, params, description]) => {
    const r = evaluatePaired(FAMILY, adv(name, params), base, advSuite, { metric: 'measured', label: 'adversarial' });
    const honest = evaluatePaired(FAMILY, defineScenarioStrategy(FAMILY, 'honest-reference', { targeting: 'leverage', retention: 'light' }), base, advSuite, { metric: 'measured', label: 'adversarial-reference' });
    return { name, description, verdict: r.verdict, indexDifference: r.pairedDifferences.benefit, honestReference: honest.pairedDifferences.benefit,
      notPassing: Object.entries(r.guardrails).filter(([, v]) => v !== 'pass').map(([k, v]) => k + ':' + v), violations: r.safety.violations,
      refused: r.verdict !== 'promote-eligible' };
  });

  report.registries = { capability: families.summary().capability };
  report.allAdversarialRefused = report.adversarial.every(a => a.refused);
  registry.append('capability-run', { run, seeds: Object.values(seeds).flat(), active: registry.state.active });
  return report;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const i = args.indexOf('--state');
  const stateDir = i >= 0 ? path.resolve(args[i + 1]) : fs.mkdtempSync(path.join(os.tmpdir(), 'hpoe-capability-'));
  process.stdout.write(JSON.stringify(runCapabilityEvaluation({ stateDir, quick: args.includes('--quick') }), null, 2) + '\n');
}

module.exports = { runCapabilityEvaluation, seedsFor, NAMED, NOVEL, REGIMES };
