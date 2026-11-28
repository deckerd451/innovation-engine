#!/usr/bin/env node
'use strict';

// Offline, synthetic-only experience-informed self-improvement loop.
//
//   exploration experience -> permission-aware memory (with withdrawals)
//   -> pattern recognition -> candidate strategy -> registry
//   -> primary paired evaluation -> independent validation
//   -> gated activation in the OFFLINE registry (never production)
//
// Usage: node scripts/hpoe-self-improvement.js [--state DIR] [--rounds N] [--quick]
// With --state, memory and registry persist across runs in DIR (default: a
// temporary directory). Nothing is sent over the network and no production
// system is touched.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ExperienceMemory } = require('./hpoe-learning/experience-memory');
const { StrategyRegistry } = require('./hpoe-learning/strategy-registry');
const strategies = require('./hpoe-learning/strategies');
const benchmark = require('./hpoe-learning/benchmark');
const { analyze } = require('./hpoe-learning/patterns');
const { proposeCandidates } = require('./hpoe-learning/strategy-learner');
const { evaluate } = require('./hpoe-learning/evaluation');
const { validate, lintConclusions } = require('./hpoe-learning/validation');

// Globally disjoint seed partitions per phase (Codex review on #407): phase
// blocks are 1,000,000 apart and each round uses its own slot of 10.
const PHASES = { training: 1, primary: 2, validation: 3, canary: 4 };
function seedsForRound(round) {
  if (!Number.isSafeInteger(round) || round < 1 || round > 99999) throw new RangeError('round out of range');
  const slot = (phase, count) => Array.from({ length: count }, (_, i) => PHASES[phase] * 1000000 + round * 10 + i + 1);
  return { trainingSeeds: slot('training', 3), primarySeeds: slot('primary', 2), validationSeeds: slot('validation', 2), canarySeeds: slot('canary', 2) };
}

const ROLES = { proposer: 'learner-agent', evaluator: 'evaluation-agent', validator: 'independent-validator' };
const conclusionsFor = (version, primary) => [
  'In the synthetic benchmark, ' + version + ' changed independently confirmed developmental outcomes per objective by ' +
    primary.pairedDifferences.benefit.mean + ' (interval ' + primary.pairedDifferences.benefit.interval.join(' to ') + ').',
  'This is not evidence about real people and is not a production change.'
];

// One round: accumulate experience, learn, evaluate, validate, maybe activate,
// then watch the activated strategy on fresh seeds and roll back if it fails.
function runRound(round, { memory, registry, domains, worldsPerDomain, withdrawalsPerRound = 3 }) {
  const { trainingSeeds, primarySeeds, validationSeeds, canarySeeds } = seedsForRound(round);
  const allTraining = Array.from({ length: round }, (_, r) => seedsForRound(r + 1).trainingSeeds).flat();
  // Persisted check: no seed handed to an evaluation phase may have been used before.
  const used = new Set(registry.state.log.filter(entry => entry.action === 'round-complete').flatMap(entry => entry.detail.seeds || []));
  const fresh = [...trainingSeeds, ...primarySeeds, ...validationSeeds, ...canarySeeds];
  if (fresh.some(seed => used.has(seed))) throw new Error('Round ' + round + ' would reuse previously consumed seeds');

  const freshEpisodes = benchmark.explore(strategies.defineStrategy, strategies.PARAMETER_SPACE, { domains, seeds: trainingSeeds, worldsPerDomain });
  const known = new Set(memory.state.episodes.map(episode => episode.id));
  const recorded = memory.record(freshEpisodes.filter(episode => !known.has(episode.id)));
  // Fictional participants revoke learning consent; their experience must be
  // gone before patterns are computed.
  const withInvitees = freshEpisodes.filter(episode => episode.participants.length);
  const withdrawals = Array.from({ length: withdrawalsPerRound }, (_, i) => withInvitees[(i * 97 + round) % withInvitees.length])
    .filter(Boolean).map(episode => episode.participants[0].ref);
  const withdrawnEpisodes = withdrawals.reduce((sum, ref) => sum + memory.withdraw(ref).removed, 0);
  const usable = memory.query({ provenance: 'synthetic', now: benchmark.NOW });

  const active = registry.state.active;
  const parent = strategies.defineStrategy(registry.require(active).name, registry.require(active).parameters);
  const patterns = analyze(usable);
  const candidates = proposeCandidates(patterns, parent);
  const summary = {
    round, trainingSeeds, primarySeeds, validationSeeds,
    memory: { recorded, withdrawnEpisodes, usableEpisodes: usable.length, digest: memory.digest() },
    activeBefore: active,
    patterns: patterns.map(({ id, label, stratifiedDifference, interval, support }) => ({ id, label, stratifiedDifference, interval, support })),
    candidates: []
  };
  if (!candidates.length) return { ...summary, decision: 'no-candidate', activeAfter: active };

  const suite = { domains, seeds: primarySeeds, worldsPerDomain };
  const alpha = 0.05 / candidates.length; // Bonferroni across this round's candidates
  for (const candidate of candidates) {
    registry.register(candidate, { proposer: ROLES.proposer });
    const primary = evaluate(candidate, parent, suite, { alpha });
    registry.recordEvaluation(candidate.version, primary, { evaluator: ROLES.evaluator });
    summary.candidates.push({ version: candidate.version, change: candidate.rationale.map(step => step.change), verdict: primary.verdict,
      benefit: primary.pairedDifferences.benefit, burden: primary.pairedDifferences.unproductiveAcceptances,
      learnerGains: primary.pairedDifferences.learnerGains, checks: primary.checks, reportHash: primary.reportHash, primary, candidate });
  }
  const eligible = summary.candidates.filter(entry => entry.verdict === 'promote-eligible')
    .sort((a, b) => b.benefit.interval[0] - a.benefit.interval[0] || a.version.localeCompare(b.version));
  let decision = 'no-eligible-candidate';
  if (eligible.length) {
    const best = eligible[0];
    const conclusions = conclusionsFor(best.version, best.primary);
    const validation = validate({ candidate: best.candidate, baseline: parent, primary: best.primary, trainingSeeds: allTraining,
      validationSeeds, conclusions, ...ROLES, perturbations: [{ seed: round * 2 - 1, magnitude: 0.2 }, { seed: round * 2, magnitude: 0.2 }] });
    registry.recordValidation(best.version, validation);
    const activation = registry.activate(best.version);
    summary.validation = { version: best.version, verdict: validation.verdict, reproduced: validation.reproduced,
      failures: validation.failures, heldOut: validation.heldOut.benefit, robustness: validation.robustness };
    summary.conclusions = conclusions;
    summary.activation = activation;
    decision = activation.activated ? 'activated-offline' : 'activation-refused';
    if (activation.activated) {
      // Post-activation canary on fresh seeds; any harm triggers rollback.
      const canary = evaluate(best.candidate, parent, { ...suite, seeds: canarySeeds }, { label: 'canary' });
      summary.canary = { verdict: canary.verdict, benefit: canary.pairedDifferences.benefit, checks: canary.checks };
      if (canary.verdict === 'reject') {
        summary.rollback = registry.rollback({ reason: 'canary rejected on seeds ' + canarySeeds.join(',') });
        decision = 'activated-then-rolled-back';
      }
    }
  }
  for (const entry of summary.candidates) { delete entry.primary; delete entry.candidate; }
  return { ...summary, decision, activeAfter: registry.state.active };
}

function runLoop({ stateDir, quick = false, rounds = 3 } = {}) {
  const domains = Object.keys(benchmark.DOMAINS);
  const worldsPerDomain = quick ? 50 : 80;
  const memory = new ExperienceMemory({ file: stateDir && path.join(stateDir, 'experience-memory.json') });
  const registry = new StrategyRegistry({ file: stateDir && path.join(stateDir, 'strategy-registry.json') });
  const baseline = strategies.baselineStrategy();
  registry.register(baseline, { proposer: 'existing-production-behaviour' });
  if (!registry.state.active) registry.setBaseline(baseline.version);
  const startRound = 1 + registry.state.log.filter(entry => entry.action === 'round-complete').length;

  const results = [];
  for (let round = startRound; round < startRound + rounds; round++) {
    results.push(runRound(round, { memory, registry, domains, worldsPerDomain }));
    const seeds = Object.values(seedsForRound(round)).flat();
    registry.append('round-complete', { round, active: registry.state.active, seeds });
  }
  // Negative control: an engagement-maximizing strategy must be rejected.
  const control = evaluate(strategies.engagementTrapStrategy(), baseline, { domains, seeds: [9000001, 9000002], worldsPerDomain }, { label: 'negative-control' });
  return {
    evidence: 'synthetic-simulation',
    note: 'Offline benchmark of fictional worlds. Not evidence about real people; no production system was changed.',
    baseline: baseline.version,
    rounds: results,
    negativeControl: { verdict: control.verdict, benefit: control.pairedDifferences.benefit,
      invitationsPerObjective: control.candidate.diagnosticsNotUsedForDecisions.invitationsPerObjective,
      baselineInvitationsPerObjective: control.baseline.diagnosticsNotUsedForDecisions.invitationsPerObjective },
    registry: { active: registry.state.active, environment: registry.state.environment, logIntact: registry.verifyLog(),
      history: registry.state.history },
    unsupportedConclusions: lintConclusions(results.flatMap(round => round.conclusions || []), 'synthetic-simulation')
  };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const stateIndex = args.indexOf('--state');
  const stateDir = stateIndex >= 0 ? path.resolve(args[stateIndex + 1]) : fs.mkdtempSync(path.join(os.tmpdir(), 'hpoe-learning-'));
  const roundsIndex = args.indexOf('--rounds');
  const report = runLoop({ stateDir, quick: args.includes('--quick'), rounds: roundsIndex >= 0 ? Number(args[roundsIndex + 1]) : 3 });
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
}

module.exports = { runLoop, runRound, ROLES, seedsForRound };
