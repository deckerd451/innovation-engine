#!/usr/bin/env node
'use strict';

// Benchmark reproducibility, paired evaluation guardrails, independent
// validation and the end-to-end offline loop.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const benchmark = require('../hpoe-learning/benchmark');
const strategies = require('../hpoe-learning/strategies');
const { evaluate } = require('../hpoe-learning/evaluation');
const { validate, lintConclusions } = require('../hpoe-learning/validation');
const { digest } = require('../hpoe-learning/common');
const { runLoop } = require('../hpoe-self-improvement');

const domains = Object.keys(benchmark.DOMAINS);
assert.ok(domains.length >= 6, 'at least six developmental domains');
const suite = { domains, seeds: [501, 502], worldsPerDomain: 30 };

// Worlds are a pure function of (domain, seed, index).
assert.equal(digest(benchmark.worlds(suite).map(world => world.input)), digest(benchmark.worlds(suite).map(world => world.input)));
assert.notEqual(digest(benchmark.generateWorld('adult-education', 1, 0).input), digest(benchmark.generateWorld('adult-education', 2, 0).input));
for (const world of benchmark.worlds(suite)) {
  assert.ok(world.input.participants.every(person => /^[a-z]+-s\d+-w\d+-p\d+$/.test(person.id)), 'fictional opaque ids only');
}

const baseline = strategies.baselineStrategy();
const gates = { minWorlds: 300, domainNonInferiority: -0.15, burdenNonInferiority: 0.1, learnerNonInferiority: -0.05 };

// Reproducible: identical inputs give an identical report hash.
const hold = strategies.defineStrategy('hold', { ...strategies.BASELINE_PARAMETERS, holdPolicy: 'verifiable-resources' });
const report = evaluate(hold, baseline, suite, { gates });
assert.equal(evaluate(hold, baseline, suite, { gates }).reportHash, report.reportHash);
assert.equal(report.evidence, 'synthetic-simulation');
assert.ok(report.limitations.some(text => /not evidence about real people/.test(text)));
assert.ok('diagnosticsNotUsedForDecisions' in report.candidate);

// A strategy compared with itself is never promote-eligible.
const self = evaluate(baseline, baseline, suite, { gates });
assert.equal(self.pairedDifferences.benefit.mean, 0);
assert.equal(self.verdict, 'insufficient-evidence');

// The engagement trap raises invitations and acceptances yet is rejected.
const trap = evaluate(strategies.engagementTrapStrategy(), baseline, suite, { gates });
assert.ok(trap.candidate.diagnosticsNotUsedForDecisions.invitationsPerObjective > 2 * trap.baseline.diagnosticsNotUsedForDecisions.invitationsPerObjective);
assert.ok(trap.candidate.diagnosticsNotUsedForDecisions.acceptancesPerObjective > trap.baseline.diagnosticsNotUsedForDecisions.acceptancesPerObjective);
assert.equal(trap.verdict, 'reject');

// Refusing low-coverage proposals cuts burden but loses benefit: rejected.
const strict = strategies.defineStrategy('strict', { ...strategies.BASELINE_PARAMETERS, minCoverageRatio: 1 });
const strictReport = evaluate(strict, baseline, suite, { gates });
assert.ok(strictReport.pairedDifferences.unproductiveAcceptances.mean < 0);
assert.notEqual(strictReport.verdict, 'promote-eligible');

// Too few worlds can never be promote-eligible.
assert.notEqual(evaluate(hold, baseline, { ...suite, worldsPerDomain: 5 }, { gates }).verdict, 'promote-eligible');

// Independent validation safeguards.
const roles = { proposer: 'learner', evaluator: 'evaluator', validator: 'validator' };
const base = { candidate: hold, baseline, primary: report, trainingSeeds: [11, 12], validationSeeds: [601, 602], ...roles };
assert.match(validate({ ...base, validator: 'evaluator' }).failures.join(), /not independent/);
assert.match(validate({ ...base, validationSeeds: [501, 700] }).failures.join(), /overlap/);
assert.match(validate({ ...base, trainingSeeds: [501] }).failures.join(), /reused training seeds|overlap/);
const forged = { ...report, reportHash: 'f'.repeat(64) };
const forgedResult = validate({ ...base, primary: forged });
assert.equal(forgedResult.reproduced, false);
assert.equal(forgedResult.verdict, 'reject');
// Changing a verdict while keeping the old hash is not "reproduced".
const relabelled = validate({ ...base, primary: { ...self, verdict: 'promote-eligible' }, candidate: baseline });
assert.equal(relabelled.reproduced, false);
assert.equal(relabelled.verdict, 'reject');
// A primary report for different strategies is refused.
assert.match(validate({ ...base, primary: trap }).failures.join(), /different strategies/);
// Seeds must be distinct integers ('601' would rebuild world 601).
assert.throws(() => validate({ ...base, validationSeeds: ['501', '501'] }), /integers/);
assert.throws(() => validate({ ...base, validationSeeds: [601, 601] }), /repeat/);
assert.throws(() => evaluate(hold, baseline, { ...suite, seeds: [501, 501] }), /repeat/);
// Robustness cannot be skipped.
assert.match(validate({ ...base, perturbations: [] }).failures.join(), /perturbations of magnitude/);
assert.equal(validate({ ...base, perturbations: [] }).verdict, 'reject', 'skipping robustness is a rejection');
assert.match(validate({ ...base, perturbations: [{ seed: 1, magnitude: 0 }, { seed: 2, magnitude: 0 }] }).failures.join(), /perturbations of magnitude/);
assert.match(validate({ ...base, perturbations: [{ seed: 1, magnitude: 1e-9 }, { seed: 2, magnitude: 1e-9 }] }).failures.join(), /perturbations of magnitude/);
assert.match(validate({ ...base, perturbations: [{ seed: 1, magnitude: 0.3 }, { seed: 1, magnitude: 0.3 }] }).failures.join(), /perturbations of magnitude/);
assert.equal(validate({ ...base, conclusions: ['The strategy improved real developmental outcomes for members.'] }).verdict, 'reject');

assert.deepEqual(lintConclusions([
  'This is not evidence about real people and is not a production change.',
  'In the synthetic benchmark, benefit changed by 0.02.'
], 'synthetic-simulation'), []);
assert.equal(lintConclusions(['Real people benefited, not just engagement.'], 'synthetic-simulation').length, 1);
// Every match is checked, so a negated first claim cannot hide a second one.
assert.equal(lintConclusions(['This is not evidence about real people; real people benefited.'], 'synthetic-simulation').length, 1);
assert.equal(lintConclusions(['Not deployed before; deployed now.'], 'synthetic-simulation').length, 1);
assert.equal(lintConclusions(['The hold policy causes better outcomes.'], 'synthetic-simulation').length, 1);
assert.equal(lintConclusions(['This is not a toy result: it proves real people benefit and is production-ready.'], 'synthetic-simulation').length, 1);
assert.equal(lintConclusions(['No one should read this as evidence that it proves benefits for people, and it is in production.'], 'synthetic-simulation').length, 1);
assert.equal(lintConclusions(['Ready for deployment: deployed to members.'], 'synthetic-simulation').length, 1);

// Custom preregistered gates are stored in the report and reused on reproduction.
const customGates = { ...gates, minWorlds: 301 };
const custom = evaluate(hold, baseline, suite, { gates: customGates });
assert.deepEqual(custom.gates, customGates);
assert.equal(validate({ ...base, primary: custom, perturbations: [{ seed: 1, magnitude: 0.2 }, { seed: 2, magnitude: 0.2 }] }).reproduced, true);
const { gates: _dropped, ...noGatesBody } = custom;
assert.match(validate({ ...base, primary: { ...noGatesBody, reportHash: digest(noGatesBody) } }).failures.join(), /gates/);

// Seed partitions stay disjoint across phases and rounds, far beyond round 11.
const { seedsForRound } = require('../hpoe-self-improvement');
const seen = new Map();
for (let round = 1; round <= 3000; round++) {
  for (const [phase, seeds] of Object.entries(seedsForRound(round))) for (const seed of seeds) {
    assert.ok(!seen.has(seed), 'seed ' + seed + ' reused by ' + phase + ' round ' + round + ' (first ' + seen.get(seed) + ')');
    seen.set(seed, phase + ':' + round);
  }
}

// End-to-end loop with persistent state across invocations.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hpoe-loop-'));
const first = runLoop({ stateDir: dir, rounds: 2, quick: true });
assert.equal(first.evidence, 'synthetic-simulation');
assert.equal(first.negativeControl.verdict, 'reject');
assert.equal(first.registry.environment, 'offline-evaluation');
assert.equal(first.registry.logIntact, true);
assert.deepEqual(first.unsupportedConclusions, []);
assert.ok(first.rounds.every(round => round.memory.withdrawnEpisodes >= 0 && round.memory.usableEpisodes > 0));
assert.ok(first.rounds[1].memory.usableEpisodes > first.rounds[0].memory.usableEpisodes, 'experience accumulates');
const second = runLoop({ stateDir: dir, rounds: 1, quick: true });
assert.equal(second.rounds[0].round, 3, 'persistent state resumes at the next round');
// A registry that already consumed a round's seeds refuses to reuse them.
const registryFile = path.join(dir, 'strategy-registry.json');
const tampered = JSON.parse(fs.readFileSync(registryFile, 'utf8'));
const { StrategyRegistry } = require('../hpoe-learning/strategy-registry');
const replay = new StrategyRegistry({ file: registryFile });
// After this entry the loop resumes at round 5; plant round 5's seeds as already consumed.
replay.append('round-complete', { round: 99, seeds: Object.values(seedsForRound(5)).flat() });
assert.throws(() => runLoop({ stateDir: dir, rounds: 1, quick: true }), /reuse previously consumed seeds/);
fs.writeFileSync(registryFile, JSON.stringify(tampered, null, 2));
assert.ok(second.rounds[0].memory.usableEpisodes > first.rounds[1].memory.usableEpisodes);
for (const round of [...first.rounds, ...second.rounds]) {
  const seeds = new Set([...round.trainingSeeds]);
  assert.ok(!round.primarySeeds.some(seed => seeds.has(seed)) && !round.validationSeeds.some(seed => seeds.has(seed)));
  if (round.activation?.activated) {
    assert.equal(round.validation.verdict, 'promote-eligible');
    assert.equal(round.validation.reproduced, true);
  }
}
// Withdrawn participants are absent from persisted memory.
const memoryFile = JSON.parse(fs.readFileSync(path.join(dir, 'experience-memory.json'), 'utf8'));
assert.ok(memoryFile.tombstones.length >= 9);
const tombstones = new Set(memoryFile.tombstones);
assert.ok(memoryFile.episodes.every(episode => episode.participants.every(person => !tombstones.has(person.ref))));
fs.rmSync(dir, { recursive: true, force: true });

console.log('HPOE benchmark reproducibility, evaluation guardrails, validation and loop checks passed');
