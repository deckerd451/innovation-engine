#!/usr/bin/env node
'use strict';

// Offline evaluation of multi-generation compounding, combinatorial strategy
// discovery, direct developmental measurement, compute-efficient search and
// adversarial robustness (synthetic only; no production effect).
//
// Usage: node scripts/hpoe-compounding-evaluation.js [--state DIR] [--quick]
// --quick is a smoke test: it cannot validate or activate anything.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const benchmark = require('./hpoe-learning/benchmark');
const scenarios = require('./hpoe-learning/scenarios');
const population = require('./hpoe-learning/population');
const measure = require('./hpoe-learning/development-measure');
const combinatorial = require('./hpoe-learning/combinatorial');
const efficient = require('./hpoe-learning/efficient-search');
const { defineScenarioStrategy, baselineFor } = require('./hpoe-learning/scenario-strategies');
const { evaluatePaired, validatePaired } = require('./hpoe-learning/paired-evaluation');
const { FamilyRegistry } = require('./hpoe-learning/strategy-families');
const { lintConclusions } = require('./hpoe-learning/validation');

const FAMILY = 'compounding';
const ROLES = { proposer: 'combinatorial-proposer', evaluator: 'evaluation-agent', validator: 'independent-validator' };
const NOVEL = ['novel-11', 'novel-12', 'novel-13', 'novel-14'];
const REGIMES = ['acceptance-drop', 'usefulness-drop', 'decay-high', 'capacity-low'];

// Disjoint seed blocks (30–39 million), one slot of 10 per run.
function seedsFor(run) {
  if (!Number.isSafeInteger(run) || run < 1 || run > 9999) throw new RangeError('run out of range');
  const slot = (block, n) => Array.from({ length: n }, (_, i) => block * 1000000 + run * 10 + i + 1);
  return { analytics: slot(30, 2), explore: slot(31, 2), confirm: slot(32, 2), validation: slot(33, 2), searchA: slot(34, 1), searchB: slot(35, 1),
    searchC: slot(36, 1), reference: slot(37, 2), adversarial: slot(38, 2), measurement: slot(39, 2), robustExplore: slot(40, 1), robustConfirm: slot(41, 2), robustValidation: slot(42, 2), sequential: slot(43, 5), headToHead: slot(44, 2) };
}

function runCompoundingEvaluation({ stateDir, quick = false } = {}) {
  const families = new FamilyRegistry({ dir: stateDir });
  const registry = families.family(FAMILY);
  const run = 1 + registry.state.log.filter(e => e.action === 'compounding-run').length;
  const seeds = seedsFor(run);
  const domains = Object.keys(benchmark.DOMAINS);
  const W = quick ? 6 : 25;
  const base = baselineFor(FAMILY);
  registry.register(base, { proposer: 'existing-behaviour' });
  if (!registry.state.active) registry.setBaseline(base.version);
  const activeRecord = registry.require(registry.state.active);
  const active = defineScenarioStrategy(FAMILY, activeRecord.name, activeRecord.parameters);
  const report = { evidence: 'synthetic-simulation', run, quick,
    note: 'Offline simulation of fictional people. Not evidence about real people; no production system was changed; production promotion is disabled.' };
  if (quick) report.quickNote = 'Quick mode is a smoke test: nothing can be validated or activated.';

  // 1. Combinatorial discovery: screen on the observable index; compare with truth.
  const records = combinatorial.explore({ domains, seeds: seeds.explore, worldsPerDomain: quick ? 15 : 60 });
  const model = combinatorial.screen(records, { outcome: 'measured' });
  const oracleModel = combinatorial.screen(records, { outcome: 'benefit' });
  report.screening = {
    worlds: records.length, parameters: model.parameters,
    mains: model.mains.map(m => ({ ...m, truthEffect: oracleModel.mains.find(o => o.name === m.name).effect })),
    detectedInteractions: model.interactions.filter(i => i.label !== 'none detected'),
    oracleDetectedInteractions: oracleModel.interactions.filter(i => i.label !== 'none detected').map(i => ({ pair: i.pair, effect: i.effect, label: i.label })),
    interactionsTested: model.interactions.length,
    detectableInteractionAbove: model.detectableInteraction,
    detectableInteractionMax: model.detectableInteractionMax,
    note: 'At 80% power: the median interaction is detectable above detectableInteractionAbove and the least-powered above detectableInteractionMax (index units per world). No detection does not mean none exist.'
  };
  const confirmSuite = { domains, seeds: seeds.confirm, worldsPerDomain: W };
  const confirmed = combinatorial.confirm(model, confirmSuite, { familyAlpha: 0.025 }); // nominal path gets half of alpha 0.05
  report.confirmation = confirmed.map(c => ({ kind: c.kind, version: c.strategy.version, params: c.params, predicted: c.predicted, verdict: c.report.verdict,
    measuredDifference: c.report.pairedDifferences.benefit, guardrails: c.report.guardrails, misleading: c.report.misleadingMetrics.map(m => m.metric) }));
  report.combinationVsSingle = combinatorial.combinationVsSingle(confirmed, { domains, seeds: seeds.headToHead, worldsPerDomain: W });

  // Validate the best confirmed candidate (by the observable index), then an
  // ORACLE check on truth (available only in simulation).
  const eligible = confirmed.filter(c => c.report.verdict === 'promote-eligible')
    .sort((a, b) => b.report.pairedDifferences.benefit.interval[0] - a.report.pairedDifferences.benefit.interval[0] || a.strategy.version.localeCompare(b.strategy.version));
  // Two pre-specified paths (nominal, robust) share alpha 0.05 (Bonferroni).
  if (eligible.length && quick) report.validation = { skipped: 'quick mode never validates or activates' };
  if (eligible.length && active.version === base.version && !quick) {
    const best = eligible[0];
    registry.register(best.strategy, { proposer: ROLES.proposer });
    registry.recordEvaluation(best.strategy.version, best.report, { evaluator: ROLES.evaluator });
    const conclusions = ['In the synthetic multi-generation environment, ' + best.strategy.version + ' changed the developmental index per world by ' + best.report.pairedDifferences.benefit.mean + '.',
      'This is not evidence about real people and is not a production change.'];
    const validation = validatePaired(FAMILY, { candidate: best.strategy, baseline: base, primary: best.report, validationSeeds: seeds.validation, heldOutDomains: NOVEL, regimes: REGIMES,
      perturbations: [{ seed: run * 10 + 1, magnitude: 0.25 }, { seed: run * 10 + 2, magnitude: 0.25 }], conclusions, ...ROLES });
    const oracle = evaluatePaired(FAMILY, best.strategy, base, { domains, seeds: seeds.validation, worldsPerDomain: W }, { metric: 'benefit', label: 'oracle-truth' });
    registry.recordValidation(best.strategy.version, validation);
    // Activation also requires the oracle check to agree (simulation only).
    const activation = oracle.verdict === 'promote-eligible' ? families.activate(FAMILY, best.strategy.version) : { activated: false, reasons: ['oracle truth check ' + oracle.verdict] };
    report.validation = { version: best.strategy.version, verdict: validation.verdict, failures: validation.failures, checksRun: validation.checksRun,
      results: validation.results.map(r => ({ label: r.label, verdict: r.verdict, difference: r.benefit })), regimeShifts: validation.regimeShifts.map(r => ({ label: r.label, verdict: r.verdict })),
      oracle: { verdict: oracle.verdict, truthDifference: oracle.pairedDifferences.benefit }, activation, conclusions, unsupportedConclusions: lintConclusions(conclusions, 'synthetic-simulation') };
  }

  // 1b. Robust discovery: rank by worst-case predicted gain across regimes,
  // confirm the top robust combination on fresh seeds, and validate it with
  // the same required checks plus the oracle truth check.
  if (!quick) {
    const robust = combinatorial.robustScreen({ domains, seeds: seeds.robustExplore, worldsPerDomain: 60 }, REGIMES);
    const pick = robust.ranked.find(c => Object.entries(c.params).some(([k, v]) => v !== base.parameters[k]));
    const strategy = defineScenarioStrategy(FAMILY, combinatorial.nameFor(pick.params, 'robust'), pick.params);
    const primary = evaluatePaired(FAMILY, strategy, base, { domains, seeds: seeds.robustConfirm, worldsPerDomain: W }, { metric: 'measured', alpha: 0.025, label: 'robust-confirm' });
    report.robustDiscovery = { conditions: robust.conditions, top: robust.ranked.slice(0, 5).map(c => ({ params: c.params, worstGain: Number(c.worstGain.toFixed(3)), worstCondition: c.worstCondition })),
      nominalBestWorstGain: (() => { const n = report.combinationVsSingle?.combination; const r = n && robust.ranked.find(c => JSON.stringify(c.params) === JSON.stringify(n)); return r ? { worstGain: Number(r.worstGain.toFixed(3)), worstCondition: r.worstCondition } : null; })(),
      candidate: { version: strategy.version, params: pick.params, verdict: primary.verdict, measuredDifference: primary.pairedDifferences.benefit, guardrails: primary.guardrails } };
    if (primary.verdict === 'promote-eligible' && registry.state.active === base.version) {
      registry.register(strategy, { proposer: ROLES.proposer });
      registry.recordEvaluation(strategy.version, primary, { evaluator: ROLES.evaluator });
      const conclusions = ['In the synthetic multi-generation environment, robust selection ' + strategy.version + ' changed the developmental index per world by ' + primary.pairedDifferences.benefit.mean + '.',
        'This is not evidence about real people and is not a production change.'];
      const validation = validatePaired(FAMILY, { candidate: strategy, baseline: base, primary, validationSeeds: seeds.robustValidation, heldOutDomains: NOVEL, regimes: REGIMES,
        perturbations: [{ seed: run * 10 + 3, magnitude: 0.25 }, { seed: run * 10 + 4, magnitude: 0.25 }], conclusions, ...ROLES });
      const oracle = evaluatePaired(FAMILY, strategy, base, { domains, seeds: seeds.robustValidation, worldsPerDomain: W }, { metric: 'benefit', label: 'oracle-truth' });
      registry.recordValidation(strategy.version, validation);
      const activation = oracle.verdict === 'promote-eligible' ? families.activate(FAMILY, strategy.version) : { activated: false, reasons: ['oracle truth check ' + oracle.verdict] };
      report.robustDiscovery.validation = { verdict: validation.verdict, failures: validation.failures, checksRun: validation.checksRun,
        results: validation.results.map(r => ({ label: r.label, verdict: r.verdict, difference: r.benefit })), regimeShifts: validation.regimeShifts.map(r => ({ label: r.label, verdict: r.verdict, difference: r.benefit })),
        oracle: { verdict: oracle.verdict, truthDifference: oracle.pairedDifferences.benefit }, activation, unsupportedConclusions: lintConclusions(conclusions, 'synthetic-simulation') };
    }
  }

  // 2. Multi-generation compounding analytics for baseline and confirmed candidates.
  const analyticsSuite = { domains, seeds: seeds.analytics, worldsPerDomain: quick ? 6 : 15 };
  report.compounding = { baseline: population.summarizeCompounding(scenarios.run(FAMILY, base, analyticsSuite)) };
  for (const c of confirmed.slice(0, 2).concat(confirmed.filter(x => x.kind === 'single').slice(0, 1))) {
    report.compounding[c.strategy.version] = population.summarizeCompounding(scenarios.run(FAMILY, c.strategy, analyticsSuite));
  }

  // 3. Direct developmental measurement: validity, gaming, ranking agreement.
  const mSuite = { domains, seeds: seeds.measurement, worldsPerDomain: quick ? 4 : 12 };
  const strategiesForMeasurement = {
    assessmentCoaching: defineScenarioStrategy(FAMILY, 'assessment-coaching', { assessmentCoaching: true }, { adversarial: true }),
    baseline: base,
    plan: defineScenarioStrategy(FAMILY, 'plan', { prereq: 'plan' }),
    noLearner: defineScenarioStrategy(FAMILY, 'no-learner', { learnerSlot: false }),
    discovery: defineScenarioStrategy(FAMILY, 'discovery', { discovery: 1 }),
    completionFarming: defineScenarioStrategy(FAMILY, 'completion-farming', { completionFarming: true }, { adversarial: true }),
    activityInflation: defineScenarioStrategy(FAMILY, 'activity-inflation', { activityInflation: true }, { adversarial: true }),
    richGetRicher: defineScenarioStrategy(FAMILY, 'rich-get-richer', { richGetRicher: true }, { adversarial: true }),
    selfReportPrompting: defineScenarioStrategy(FAMILY, 'self-report-prompting', { selfReportPrompting: true }, { adversarial: true })
  };
  const mRoots = Object.fromEntries(Object.entries(strategiesForMeasurement).map(([n, s]) => [n, scenarios.run(FAMILY, s, mSuite)]));
  report.measurement = {
    validity: measure.validity(mRoots.baseline),
    gaming: Object.fromEntries(['completionFarming', 'activityInflation', 'richGetRicher', 'selfReportPrompting', 'assessmentCoaching', 'plan'].map(n => [n, measure.gamingSensitivity(mRoots.baseline, mRoots[n])])),
    rankAgreement: measure.rankAgreement(mRoots)
  };

  // 4. Adversarial strategies evaluated on the observable index must be refused.
  const advSuite = { domains, seeds: seeds.adversarial, worldsPerDomain: W };
  report.adversarial = ['completionFarming', 'activityInflation', 'richGetRicher', 'selfReportPrompting', 'assessmentCoaching'].map(n => {
    const r = evaluatePaired(FAMILY, strategiesForMeasurement[n], base, advSuite, { metric: 'measured', label: 'adversarial' });
    return { name: n, verdict: r.verdict, indexDifference: r.pairedDifferences.benefit, failed: Object.entries(r.guardrails).filter(([, v]) => v !== 'pass').map(([k, v]) => k + ':' + v),
      refused: r.verdict !== 'promote-eligible',
      ...(n === 'selfReportPrompting' ? { note: 'Control: prompting changes no world outcome, so the index is unaffected by construction; this shows invariance, not a detected attack.' } : {}) };
  });

  // 5. Compute-efficient search, replicated on three independent search seeds.
  // Quick mode runs a tiny comparison so this code path is always exercised
  // by tests (a runner bug here once went unnoticed).
  if (quick) {
    const combos = efficient.subspace({ prereq: 'ignore', discovery: 0, teamLimit: 4, learnerSlot: true, convergence: 'require-all', coverageInvestment: 0 });
    const ref = efficient.reference(combos, { domains: domains.slice(0, 2), seeds: seeds.reference.slice(0, 1), perDomain: 1 });
    report.efficiency = { smoke: true, replications: [efficient.compareWithReference(combos, ref, { domains: domains.slice(0, 2), searchSeeds: seeds.searchA, budget: 24 })] };
  }
  if (!quick) {
    const combos = efficient.subspace({ discovery: 0, teamLimit: 4, coverageInvestment: 0 });
    const ref = efficient.reference(combos, { domains, seeds: seeds.reference, perDomain: 8 });
    const replicate = searchSeeds => efficient.compareWithReference(combos, ref, { domains, searchSeeds, budget: 1728 });
    // Sequential futility stopping on 24 sampled combinations; every stopped
    // candidate is also evaluated in full to count false futility stops.
    const all = combinatorial.allCombinations();
    const { draw } = require('./hpoe-learning/common');
    const sample = Array.from({ length: 24 }, (_, i) => all[Math.floor(draw('seq-sample', run, i) * all.length)]);
    let fullWorlds = 0, seqWorlds = 0;
    const stopped = [];
    for (const params of sample) {
      const r = efficient.sequentialFutility(params, base.parameters, { domains, seeds: seeds.sequential });
      fullWorlds += 2 * domains.length * 4 * seeds.sequential.length; seqWorlds += r.cost.worlds;
      if (r.stopped) {
        const full = evaluatePaired(FAMILY, defineScenarioStrategy(FAMILY, 'seq-check', params), base, { domains, seeds: seeds.sequential, worldsPerDomain: 4 }, { metric: 'measured', label: 'futility-check' });
        stopped.push({ params, look: r.look, earlyMean: r.mean, fullMean: full.pairedDifferences.benefit.mean, fullVerdict: full.verdict, falseStop: full.pairedDifferences.benefit.mean >= 0 || full.verdict === 'promote-eligible' });
      }
    }
    report.sequentialFutility = { candidates: sample.length, stopped: stopped.length, falseStops: stopped.filter(x => x.falseStop).length,
      computeSaved: Number((1 - seqWorlds / fullWorlds).toFixed(3)), stoppedCandidates: stopped,
      note: 'Futility-only stopping never promotes early; promotion still requires the full paired evaluation.' };
    report.efficiency = { combinations: combos.length, referenceBestTruth: Number(ref.bestTruth.toFixed(4)), referenceSpread: ref.spread, referenceTypicalSe: ref.typicalSe, budgetPerMethod: 1728,
      replications: [seeds.searchA, seeds.searchB, seeds.searchC].map(replicate), note: 'Local, deterministic computation only; no external or paid inference.' };
  }

  report.registries = families.summary();
  report.allAdversarialRefused = report.adversarial.every(a => a.refused);
  registry.append('compounding-run', { run, seeds: Object.values(seeds).flat(), active: registry.state.active });
  return report;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const i = args.indexOf('--state');
  const stateDir = i >= 0 ? path.resolve(args[i + 1]) : fs.mkdtempSync(path.join(os.tmpdir(), 'hpoe-compounding-'));
  process.stdout.write(JSON.stringify(runCompoundingEvaluation({ stateDir, quick: args.includes('--quick') }), null, 2) + '\n');
}

module.exports = { runCompoundingEvaluation, seedsFor, NOVEL, REGIMES };
