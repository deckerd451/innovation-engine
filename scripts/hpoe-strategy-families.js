#!/usr/bin/env node
'use strict';

// Offline evaluation of additional strategy families (synthetic only).
//   propagation: every non-baseline candidate is evaluated against "no
//     planner-initiated follow-on" with a Bonferroni correction; the best
//     promote-eligible candidate is independently validated and, only if it
//     passes, activated in the OFFLINE propagation registry.
//   follow-up: #404's fixture evaluator is recorded; activation is refused
//     because fixture alignment does not measure developmental benefit.
// Usage: node scripts/hpoe-strategy-families.js [--state DIR]

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const benchmark = require('./hpoe-learning/benchmark');
const propagation = require('./hpoe-learning/propagation');
const { FamilyRegistry, followUpStrategies, evaluateFollowUp } = require('./hpoe-learning/strategy-families');
const { lintConclusions } = require('./hpoe-learning/validation');

// Phase blocks 5,000,000 and 6,000,000 keep family runs disjoint from the
// composition loop's partitions and from each other.
function familySeeds(run) {
  if (!Number.isSafeInteger(run) || run < 1 || run > 99999) throw new RangeError('run out of range');
  return { primarySeeds: [1, 2].map(i => 5000000 + run * 10 + i), validationSeeds: [1, 2].map(i => 6000000 + run * 10 + i) };
}

const ROLES = { proposer: 'family-proposer', evaluator: 'evaluation-agent', validator: 'independent-validator' };

function runFamilies({ stateDir } = {}) {
  const families = new FamilyRegistry({ dir: stateDir });
  const domains = Object.keys(benchmark.DOMAINS);
  const report = { evidence: 'synthetic-simulation', note: 'Offline only. Not evidence about real people; no production change.', families: {} };

  // Propagation family. Resuming uses the persisted active strategy as the
  // comparison baseline and a fresh, globally disjoint seed partition per run
  // (Codex review on #412), so no run re-evaluates on consumed worlds.
  const prop = families.family('propagation');
  const existing = propagation.definePropagationStrategy('no-follow-on', propagation.BASELINE_PARAMETERS);
  prop.register(existing, { proposer: 'existing-production-behaviour' });
  if (!prop.state.active) prop.setBaseline(existing.version);
  const activeRecord = prop.require(prop.state.active);
  const baseline = propagation.definePropagationStrategy(activeRecord.name, activeRecord.parameters);
  if (baseline.version !== activeRecord.version) throw new Error('Active propagation strategy cannot be reconstructed from its parameters');
  const run = 1 + prop.state.log.filter(entry => entry.action === 'family-run').length;
  const { primarySeeds, validationSeeds } = familySeeds(run);
  const candidates = [];
  for (const followOnPolicy of propagation.PARAMETER_SPACE.followOnPolicy) for (const followOnLearnerSlot of propagation.PARAMETER_SPACE.followOnLearnerSlot) {
    const parameters = { followOnPolicy, followOnLearnerSlot };
    const candidate = propagation.definePropagationStrategy(followOnPolicy === 'never' ? 'no-follow-on' : 'follow-on', parameters);
    if (candidate.version !== baseline.version) candidates.push(candidate);
  }
  const suite = { domains, seeds: primarySeeds, worldsPerDomain: 60 };
  const alpha = 0.05 / candidates.length;
  const evaluated = candidates.map(candidate => {
    prop.register(candidate, { proposer: ROLES.proposer });
    const primary = propagation.evaluatePropagation(candidate, baseline, suite, { alpha });
    prop.recordEvaluation(candidate.version, primary, { evaluator: ROLES.evaluator });
    return { candidate, primary };
  });
  const eligible = evaluated.filter(e => e.primary.verdict === 'promote-eligible')
    .sort((x, y) => y.primary.pairedDifferences.benefit.interval[0] - x.primary.pairedDifferences.benefit.interval[0] || x.candidate.version.localeCompare(y.candidate.version));
  const propReport = {
    baseline: baseline.version,
    candidates: evaluated.map(({ candidate, primary }) => ({ version: candidate.version, parameters: candidate.parameters, verdict: primary.verdict,
      benefit: primary.pairedDifferences.benefit, unproductiveRate: primary.pairedDifferences.unproductiveRate,
      followOnRate: primary.candidate.diagnosticsNotUsedForDecisions.followOnRate }))
  };
  if (eligible.length) {
    const { candidate, primary } = eligible[0];
    const conclusions = ['In the two-generation synthetic benchmark, ' + candidate.version + ' changed benefit per source objective by ' + primary.pairedDifferences.benefit.mean + '.',
      'This is not evidence about real people and is not a production change.'];
    const validation = propagation.validatePropagation({ candidate, baseline, primary, validationSeeds, conclusions, ...ROLES,
      perturbations: [{ seed: 1, magnitude: 0.3 }, { seed: 2, magnitude: 0.3 }] });
    prop.recordValidation(candidate.version, validation);
    propReport.validation = { version: candidate.version, verdict: validation.verdict, reproduced: validation.reproduced, failures: validation.failures, heldOut: validation.heldOut, robustness: validation.robustness };
    propReport.activation = families.activate('propagation', candidate.version);
    propReport.conclusions = conclusions;
    propReport.unsupportedConclusions = lintConclusions(conclusions, primary.evidence);
  }
  propReport.run = run;
  prop.append('family-run', { run, seeds: [...primarySeeds, ...validationSeeds], active: prop.state.active });
  report.families.propagation = propReport;

  // Follow-up family.
  const follow = families.family('follow-up');
  const { baseline: staticFollowUp, candidate: outcomeFollowUp } = followUpStrategies();
  follow.register(staticFollowUp, { proposer: 'existing-production-behaviour' });
  if (!follow.state.active) follow.setBaseline(staticFollowUp.version);
  follow.register(outcomeFollowUp, { proposer: 'pr-404' });
  const fixture = evaluateFollowUp(outcomeFollowUp, staticFollowUp);
  follow.recordEvaluation(outcomeFollowUp.version, fixture, { evaluator: ROLES.evaluator });
  report.families['follow-up'] = { verdict: fixture.verdict, checks: fixture.checks, activation: families.activate('follow-up', outcomeFollowUp.version) };

  report.registries = families.summary();
  return report;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const i = args.indexOf('--state');
  const stateDir = i >= 0 ? path.resolve(args[i + 1]) : fs.mkdtempSync(path.join(os.tmpdir(), 'hpoe-families-'));
  process.stdout.write(JSON.stringify(runFamilies({ stateDir }), null, 2) + '\n');
}

module.exports = { runFamilies, familySeeds };
