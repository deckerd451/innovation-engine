#!/usr/bin/env node
'use strict';

// Strategy families: propagation benchmark, evaluation and validation; the
// follow-up family's evidence limit; per-family offline registries.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const benchmark = require('../hpoe-learning/benchmark');
const propagation = require('../hpoe-learning/propagation');
const { FamilyRegistry, followUpStrategies, evaluateFollowUp } = require('../hpoe-learning/strategy-families');
const { runFamilies } = require('../hpoe-strategy-families');

const domains = Object.keys(benchmark.DOMAINS);
const suite = { domains, seeds: [701, 702], worldsPerDomain: 30 };
const baseline = propagation.definePropagationStrategy('no-follow-on', propagation.BASELINE_PARAMETERS);
const confirm = propagation.definePropagationStrategy('follow-on', { followOnPolicy: 'after-confirmation', followOnLearnerSlot: true });

// Consent invariants are not tunable.
assert.ok(!('requireTargetAcceptance' in propagation.PARAMETER_SPACE));
assert.throws(() => propagation.definePropagationStrategy('x', { ...propagation.BASELINE_PARAMETERS, skipAuthorization: true }), /Unknown/);
assert.equal(confirm.decide({ confirmed: true, jointReuse: true, authorized: false }, {}, { now: benchmark.NOW }).action, 'none', 'no follow-on without authorization');
assert.equal(baseline.decide({ confirmed: true, jointReuse: true, authorized: true }, {}, { now: benchmark.NOW }).action, 'none');

// Strategies never see latent usefulness: decisions depend only on observable signals.
const runs = propagation.run(confirm, suite);
const same = propagation.run(confirm, suite);
assert.deepEqual(runs.map(r => r.decision.action), same.map(r => r.decision.action), 'deterministic');
assert.ok(runs.every(r => r.violations.length === 0));
assert.ok(runs.filter(r => r.followOn).every(r => r.source.authorized && r.source.confirmed));
const usefulBlind = runs.filter(r => r.source.confirmed && r.source.authorized);
assert.ok(usefulBlind.some(r => r.followOn && !r.source.useful), 'useless assets are not filtered by hidden knowledge');

// Evaluation is reproducible, sealed and labelled synthetic.
const report = propagation.evaluatePropagation(confirm, baseline, suite);
assert.equal(propagation.evaluatePropagation(confirm, baseline, suite).reportHash, report.reportHash);
assert.equal(report.evidence, 'synthetic-simulation');
assert.ok(report.candidate.secondGenerationBenefitPerSource > report.baseline.secondGenerationBenefitPerSource);
assert.equal(propagation.evaluatePropagation(baseline, baseline, suite).verdict, 'insufficient-evidence');

// Validation safeguards.
const roles = { proposer: 'p', evaluator: 'e', validator: 'v' };
const v = extra => propagation.validatePropagation({ candidate: confirm, baseline, primary: report, validationSeeds: [751, 752],
  perturbations: [{ seed: 1, magnitude: 0.3 }, { seed: 2, magnitude: 0.3 }], ...roles, ...extra });
assert.match(v({ validator: 'e' }).failures.join(), /not independent/);
assert.match(v({ validationSeeds: [701, 760] }).failures.join(), /overlap/);
assert.match(v({ perturbations: [] }).failures.join(), /perturbations/);
assert.match(v({ perturbations: [{ seed: 1, magnitude: 0.3 }, { seed: 1, magnitude: 0.3 }] }).failures.join(), /perturbations/);
assert.match(v({ perturbations: [{ seed: 1, magnitude: 1e-9 }, { seed: 2, magnitude: 1e-9 }] }).failures.join(), /perturbations/);
assert.equal(v({ primary: { ...report, verdict: 'promote-eligible', checks: {} } }).reproduced, false);
assert.match(v({ conclusions: ['This proves real people benefit from propagation.'] }).failures.join(), /unsupported/);

// Follow-up family: fixture-aligned, but activation is refused.
const families = new FamilyRegistry();
const follow = families.family('follow-up');
const { baseline: staticFollowUp, candidate: outcomeFollowUp } = followUpStrategies();
follow.register(staticFollowUp, { proposer: 'existing' });
follow.setBaseline(staticFollowUp.version);
follow.register(outcomeFollowUp, { proposer: 'pr-404' });
const fixture = evaluateFollowUp(outcomeFollowUp, staticFollowUp);
assert.equal(fixture.verdict, 'fixture-aligned');
follow.recordEvaluation(outcomeFollowUp.version, fixture, { evaluator: 'e' });
assert.equal(follow.require(outcomeFollowUp.version).status, 'not-eligible');
assert.match(families.activate('follow-up', outcomeFollowUp.version).reasons[0], /does not measure developmental benefit/);
assert.throws(() => families.family('unknown'), /Unknown strategy family/);

// End-to-end family runner with persistent per-family registries.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hpoe-families-'));
const result = runFamilies({ stateDir: dir });
assert.ok(fs.existsSync(path.join(dir, 'registry-propagation.json')) && fs.existsSync(path.join(dir, 'registry-follow-up.json')));
assert.equal(result.registries['follow-up'].active, staticFollowUp.version);
assert.ok(Object.values(result.registries).every(r => r.logIntact));
const prop = result.families.propagation;
if (prop.activation?.activated) {
  assert.equal(prop.validation.verdict, 'promote-eligible');
  assert.equal(prop.validation.reproduced, true);
}
assert.deepEqual(prop.unsupportedConclusions || [], []);
// Resuming in the same directory compares against the persisted active
// strategy and uses fresh seeds (Codex review on #412).
const { familySeeds } = require('../hpoe-strategy-families');
const resumed = runFamilies({ stateDir: dir });
assert.equal(resumed.families.propagation.run, 2);
assert.equal(resumed.families.propagation.baseline, result.registries.propagation.active);
assert.ok(!resumed.families.propagation.candidates.some(c => c.version === resumed.families.propagation.baseline));
const s1 = Object.values(familySeeds(1)).flat(), s2 = Object.values(familySeeds(2)).flat();
assert.ok(!s1.some(seed => s2.includes(seed)));
assert.ok(Object.values(resumed.registries).every(r => r.logIntact));
fs.rmSync(dir, { recursive: true, force: true });

console.log('HPOE strategy family, propagation benchmark and evidence-limit checks passed');
