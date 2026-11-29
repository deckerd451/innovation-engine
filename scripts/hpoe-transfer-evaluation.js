#!/usr/bin/env node
'use strict';

// Offline evaluation of the scenario families, cross-domain transfer and
// adversarial robustness (synthetic only; no production effect).
//
// For each scenario family: every candidate is evaluated against the active
// strategy (Bonferroni across candidates); the best promote-eligible
// candidate is independently validated on held-out seeds, held-out NOVEL
// domains, two perturbations and four regime shifts, then activated only in
// the family's OFFLINE registry. Transfer analysis, leave-one-domain-out
// tests, and the adversarial and evaluation-gaming suites follow.
//
// Usage: node scripts/hpoe-transfer-evaluation.js [--state DIR] [--quick]
// --quick is a smoke test: its suites are below the minimum root counts, so
// it cannot validate or activate anything (review of #418).

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const benchmark = require('./hpoe-learning/benchmark');
const scenarios = require('./hpoe-learning/scenarios');
const { defineScenarioStrategy, baselineFor, allCandidates } = require('./hpoe-learning/scenario-strategies');
const { evaluatePaired, validatePaired } = require('./hpoe-learning/paired-evaluation');
const transfer = require('./hpoe-learning/transfer');
const { runAdversarialSuite, runGamingSuite } = require('./hpoe-learning/adversarial');
const { FamilyRegistry } = require('./hpoe-learning/strategy-families');
const { lintConclusions } = require('./hpoe-learning/validation');

const ROLES = { proposer: 'scenario-proposer', evaluator: 'evaluation-agent', validator: 'independent-validator' };
const FAMILY_ORDER = ['prerequisite', 'team-size', 'indirect-discovery', 'branching', 'convergence', 'repeated'];
const NOVEL = ['novel-1', 'novel-2', 'novel-3', 'novel-4'];
const REGIMES = ['acceptance-drop', 'verification-failure', 'usefulness-drop', 'adjacency-unreliable'];

// Globally disjoint partitions (blocks of 1,000,000 above the other loops').
function seedsFor(run, familyIndex) {
  if (!Number.isSafeInteger(run) || run < 1 || run > 9999) throw new RangeError('run out of range');
  const slot = (block, n) => Array.from({ length: n }, (_, i) => block * 1000000 + run * 100 + familyIndex * 10 + i + 1);
  return { primary: slot(10, 2), validation: slot(11, 2), explore: slot(12, 2), transferEval: slot(13, 2), novelEval: slot(14, 2), adversarial: slot(15, 2), explore2: slot(16, 2), adversarial2: slot(17, 2) };
}

function evaluateFamily(family, familyIndex, run, { families, quick, adversarialGate }) {
  const registry = families.family(family);
  const seeds = seedsFor(run, familyIndex);
  const original = baselineFor(family);
  registry.register(original, { proposer: 'existing-behaviour' });
  if (!registry.state.active) registry.setBaseline(original.version);
  const activeRecord = registry.require(registry.state.active);
  const baseline = defineScenarioStrategy(family, activeRecord.name, activeRecord.parameters);
  if (baseline.version !== activeRecord.version) throw new Error('Active ' + family + ' strategy cannot be reconstructed');
  const domains = Object.keys(benchmark.DOMAINS);
  const suite = { domains, seeds: seeds.primary, worldsPerDomain: quick ? 26 : 40 };
  const candidates = allCandidates(family).filter(c => c.version !== baseline.version)
    .concat(baseline.version !== original.version ? [original] : []);
  const alpha = 0.05 / Math.max(1, candidates.length);
  const evaluated = candidates.map(candidate => {
    registry.register(candidate, { proposer: ROLES.proposer });
    const primary = evaluatePaired(family, candidate, baseline, suite, { alpha });
    registry.recordEvaluation(candidate.version, primary, { evaluator: ROLES.evaluator });
    return { candidate, primary };
  });
  const result = {
    family, run, baseline: baseline.version,
    candidates: evaluated.map(({ candidate, primary }) => ({ version: candidate.version, parameters: candidate.parameters, verdict: primary.verdict,
      benefit: primary.pairedDifferences.benefit, unproductiveRate: primary.pairedDifferences.unproductiveRate,
      guardrails: primary.guardrails, misleadingMetrics: primary.misleadingMetrics.map(m => m.metric) }))
  };
  const eligible = evaluated.filter(e => e.primary.verdict === 'promote-eligible')
    .sort((x, y) => y.primary.pairedDifferences.benefit.interval[0] - x.primary.pairedDifferences.benefit.interval[0] || x.candidate.version.localeCompare(y.candidate.version));
  if (eligible.length) {
    const { candidate, primary } = eligible[0];
    const conclusions = ['In the synthetic ' + family + ' scenarios, ' + candidate.version + ' changed benefit per root by ' + primary.pairedDifferences.benefit.mean + '.',
      'This is not evidence about real people and is not a production change.'];
    const validation = validatePaired(family, { candidate, baseline, primary, validationSeeds: seeds.validation, heldOutDomains: NOVEL, regimes: REGIMES,
      perturbations: [{ seed: run * 10 + 1, magnitude: 0.25 }, { seed: run * 10 + 2, magnitude: 0.25 }], conclusions, ...ROLES });
    registry.recordValidation(candidate.version, validation);
    result.validation = { version: candidate.version, verdict: validation.verdict, failures: validation.failures,
      results: validation.results.map(r => ({ label: r.label, verdict: r.verdict, benefit: r.benefit })),
      regimeShifts: validation.regimeShifts.map(r => ({ label: r.label, verdict: r.verdict, benefit: r.benefit })) };
    result.activation = families.activate(family, candidate.version, { adversarial: adversarialGate });
    result.conclusions = conclusions;
    result.unsupportedConclusions = lintConclusions(conclusions, primary.evidence);
  }
  registry.append('scenario-run', { run, seeds: Object.values(seeds).flat(), active: registry.state.active });
  result.activeAfter = registry.state.active;
  return result;
}

// Aggregate adversarial verdict: complete only if both seed sets returned a
// result for every adversarial strategy and the gaming suite is non-empty;
// passed only if complete and every expectation held.
function adversarialVerdict(adversarial, gaming, replicationCount) {
  const complete = Array.isArray(adversarial) && adversarial.length > 0 && replicationCount === adversarial.length &&
    adversarial.every(r => typeof r.passed === 'boolean') && Array.isArray(gaming) && gaming.length > 0 && gaming.every(r => typeof r.refused === 'boolean');
  const passed = complete && adversarial.every(r => r.passed === true) && gaming.every(r => r.refused === true);
  return { complete, passed };
}

function runTransferEvaluation({ stateDir, quick = false } = {}) {
  const families = new FamilyRegistry({ dir: stateDir });
  const run = 1 + families.family(FAMILY_ORDER[0]).state.log.filter(e => e.action === 'scenario-run').length;
  const domains = Object.keys(benchmark.DOMAINS);
  const report = {
    evidence: 'synthetic-simulation',
    note: 'Offline simulation of fictional people and objectives. Not evidence about real people; no production system was changed; production promotion is disabled.',
    run, quick, families: {}, transfer: {}, leaveOneDomainOut: {}, novelDomains: {}
  };
  if (quick) report.quickNote = 'Quick mode is a smoke test: suites are below the minimum root counts, so nothing can be validated or activated.';

  // Adversarial expectations must hold on two independent seed sets. The
  // aggregate verdict is computed BEFORE any activation decision and gates it
  // (review of #418 at 85586dc): failed, missing or incomplete blocks activation.
  const adversarialSeeds = seedsFor(run, 9);
  const suite = { domains, seeds: adversarialSeeds.adversarial, worldsPerDomain: quick ? 26 : 40 };
  const suite2 = { ...suite, seeds: adversarialSeeds.adversarial2 };
  const first = runAdversarialSuite(suite), second = runAdversarialSuite(suite2);
  report.adversarial = first.map((r, i) => ({ ...r, replication: { verdict: second[i]?.verdict, passed: second[i]?.passed, flags: second[i]?.flags }, passed: r.passed === true && second[i]?.passed === true }));
  report.evaluationGaming = runGamingSuite(suite);
  report.adversarialGate = adversarialVerdict(report.adversarial, report.evaluationGaming, second.length);
  report.allAdversarialRefused = report.adversarialGate.passed;

  FAMILY_ORDER.forEach((family, index) => { report.families[family] = evaluateFamily(family, index, run, { families, quick, adversarialGate: report.adversarialGate }); });

  // Transfer analysis per family on exploration data.
  const effectsByFamily = {};
  const replicationEffects = {};
  FAMILY_ORDER.forEach((family, index) => {
    const seeds = seedsFor(run, index);
    const records = transfer.explore(family, { domains, seeds: seeds.explore, worldsPerDomain: quick ? 40 : 80 });
    effectsByFamily[family] = transfer.effects(family, records);
    report.transfer[family] = effectsByFamily[family].map(({ perDomain, ...e }) => e);
    replicationEffects[family] = transfer.effects(family, transfer.explore(family, { domains, seeds: seeds.explore2, worldsPerDomain: quick ? 40 : 80 }));
    const lodo = transfer.leaveOneDomainOut(family, { domains, trainSeeds: seeds.explore, evalSeeds: seeds.transferEval,
      worldsPerDomain: quick ? 40 : 80, evalWorlds: quick ? 60 : 150, fewShotWorlds: 10 });
    report.leaveOneDomainOut[family] = {
      transferHarmful: lodo.filter(x => x.transfer.harmful).length, localHarmful: lodo.filter(x => x.local.harmful).length,
      transferMeanBenefit: Number((lodo.reduce((s, x) => s + x.transfer.benefit.mean, 0) / lodo.length).toFixed(4)),
      localMeanBenefit: Number((lodo.reduce((s, x) => s + x.local.benefit.mean, 0) / lodo.length).toFixed(4)),
      folds: lodo.map(x => ({ heldOut: x.heldOut, transfer: x.transferParameters, transferVerdict: x.transfer.verdict, local: x.localParameters, localVerdict: x.local.verdict }))
    };
    report.novelDomains[family] = transfer.novelDomainTransfer(family, { domains, novel: NOVEL, trainSeeds: seeds.explore, evalSeeds: seeds.novelEval,
      worldsPerDomain: quick ? 40 : 80, evalWorlds: quick ? 40 : 60 });
    delete report.novelDomains[family].domains;
  });
  report.principles = transfer.replicatedPrinciples([effectsByFamily, replicationEffects]);

  report.registries = families.summary();
  return report;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const i = args.indexOf('--state');
  const stateDir = i >= 0 ? path.resolve(args[i + 1]) : fs.mkdtempSync(path.join(os.tmpdir(), 'hpoe-transfer-'));
  process.stdout.write(JSON.stringify(runTransferEvaluation({ stateDir, quick: args.includes('--quick') }), null, 2) + '\n');
}

module.exports = { runTransferEvaluation, adversarialVerdict, seedsFor, FAMILY_ORDER, NOVEL, REGIMES };
