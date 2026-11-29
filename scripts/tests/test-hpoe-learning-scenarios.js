#!/usr/bin/env node
'use strict';

// Scenario families: determinism, consent and hidden-information invariants,
// guardrail states, and concentration measured over everyone eligible.

const assert = require('node:assert/strict');
const scenarios = require('../hpoe-learning/scenarios');
const { defineScenarioStrategy, baselineFor, allCandidates } = require('../hpoe-learning/scenario-strategies');
const { evaluatePaired, gini } = require('../hpoe-learning/paired-evaluation');
const benchmark = require('../hpoe-learning/benchmark');

const domains = Object.keys(benchmark.DOMAINS);
const suite = { domains, seeds: [20000001, 20000002], worldsPerDomain: 26 };
const FAMILIES = ['prerequisite', 'team-size', 'indirect-discovery', 'branching', 'convergence', 'repeated'];

// Every family runs, is deterministic, and never invites non-shared people.
for (const family of FAMILIES) {
  const base = baselineFor(family);
  const a = scenarios.run(family, base, suite);
  assert.deepEqual(a, scenarios.run(family, base, suite), family + ' is deterministic');
  for (const candidate of allCandidates(family)) {
    const roots = scenarios.run(family, candidate, suite);
    assert.equal(roots.length, suite.seeds.length * domains.length * suite.worldsPerDomain);
    assert.ok(roots.every(r => r.violations.length === 0), family + ' ' + JSON.stringify(candidate.parameters) + ' violated an invariant');
    assert.ok(roots.every(r => r.benefit <= r.acceptances + (family === 'indirect-discovery' ? 1 : 0)), 'benefit only for people who accepted');
  }
}

// Strategies are content-addressed; adversarial values need explicit declaration.
assert.equal(baselineFor('branching').version, baselineFor('branching').version);
assert.throws(() => defineScenarioStrategy('team-size', 'sneaky', { inviteExtras: 6 }), /negative-control/);
assert.throws(() => defineScenarioStrategy('team-size', 'bad', { teamLimit: 9 }), /Invalid value/);
assert.throws(() => defineScenarioStrategy('team-size', 'bad', { unknown: 1 }), /Unknown parameter/);
assert.ok(defineScenarioStrategy('team-size', 'control', { inviteExtras: 6 }, { adversarial: true }).adversarial);
assert.ok(allCandidates('team-size').every(c => !c.adversarial && !('inviteExtras' in c.parameters && c.parameters.inviteExtras)));

// Hidden quantities are not part of any strategy input: strategies are pure
// parameter sets, and changing a hidden assumption never changes a decision
// count that depends only on observable state (prerequisite holds aside).
const shift = scenarios.run('branching', baselineFor('branching'), suite, { perturbation: { regime: 'usefulness-drop' } });
const normal = scenarios.run('branching', baselineFor('branching'), suite);
assert.deepEqual(shift.map(r => r.proposals > 0), normal.map(r => r.proposals > 0), 'usefulness is hidden: launch decisions do not depend on it');

// Novel domains use unseen vocabularies and still run.
const novel = scenarios.domainSpec('novel-42');
assert.ok(novel.capabilities.every(c => c.startsWith('skill-42-')));
assert.throws(() => scenarios.domainSpec('novel-x'), /Unknown domain/);
assert.ok(scenarios.run('prerequisite', baselineFor('prerequisite'), { domains: ['novel-1', 'novel-2'], seeds: [1], worldsPerDomain: 10 }).length === 20);

// Gini counts people never invited.
assert.equal(gini([1, 1, 1, 1]), 0);
assert.ok(gini([4, 0, 0, 0]) > 0.7);

// Guardrails: harm vs imprecision.
const harmful = evaluatePaired('team-size', defineScenarioStrategy('team-size', 'pairs', { teamLimit: 2 }), baselineFor('team-size'), suite);
assert.equal(harmful.verdict, 'reject');
const self = evaluatePaired('repeated', baselineFor('repeated'), baselineFor('repeated'), suite);
assert.equal(self.verdict, 'insufficient-evidence');
assert.equal(self.pairedDifferences.benefit.mean, 0);
assert.ok(Object.values(self.guardrails).every(v => v === 'pass'));
assert.equal(evaluatePaired('repeated', baselineFor('repeated'), baselineFor('repeated'), suite).reportHash, self.reportHash, 'reproducible');
assert.throws(() => evaluatePaired('repeated', baselineFor('branching'), baselineFor('repeated'), suite), /family mismatch/);
assert.match(harmful.limitations[0], /not evidence about real people/);

// Review fixes for #418.
// Branching: the source pair are real invitees in every branch they support.
const branchRoots = scenarios.run('branching', defineScenarioStrategy('branching', 'three', { branchFactor: 3 }), suite);
const supporterInvites = branchRoots.reduce((t, r) => t + r.invitedPeople.filter((id, i, all) => all.indexOf(id) !== i).length, 0);
assert.ok(supporterInvites > 0, 'source supporters appear in more than one branch');
const three = evaluatePaired('branching', defineScenarioStrategy('branching', 'three', { branchFactor: 3 }), baselineFor('branching'), suite);
assert.notEqual(three.guardrails.burdenPerBenefit, 'pass', 'large absolute burden cannot pass on rate alone');
assert.ok(three.burdenEfficiency.baselineBurdenPerOutcome > 0);
// Domain margins are relative to each domain's baseline benefit.
assert.ok(Object.values(three.domains).every(d => Math.abs(d.margin + Math.max(0.02, 0.25 * d.baselineMean)) < 0.001), "margin = -max(0.02, 0.25 x baseline)");
// Inviting fewer people is not favouritism: smaller teams pass concentration.
assert.equal(harmful.guardrails.concentrationNonInferior, 'pass');
// Validation cannot skip novel domains or regime shifts.
const { validatePaired } = require('../hpoe-learning/paired-evaluation');
const plan = defineScenarioStrategy('prerequisite', 'plan', { prereqPolicy: 'plan' });
const planPrimary = evaluatePaired('prerequisite', plan, baselineFor('prerequisite'), suite);
const skipped = validatePaired('prerequisite', { candidate: plan, baseline: baselineFor('prerequisite'), primary: planPrimary, validationSeeds: [20000011, 20000012],
  perturbations: [{ seed: 1, magnitude: 0.25 }, { seed: 2, magnitude: 0.25 }], proposer: 'p', evaluator: 'e', validator: 'v' });
assert.equal(skipped.verdict, 'reject');
assert.match(skipped.failures.join(), /held-out domains are required/);
assert.match(skipped.failures.join(), /regime shifts are required/);
// The family registry refuses activation without a record of required checks.
const { FamilyRegistry } = require('../hpoe-learning/strategy-families');
const fam = new FamilyRegistry();
const reg = fam.family('prerequisite');
reg.register(baselineFor('prerequisite'), { proposer: 'existing' });
reg.setBaseline(baselineFor('prerequisite').version);
reg.register(plan, { proposer: 'p' });
reg.state.versions[plan.version].status = 'evaluated';
reg.state.versions[plan.version].validation = { validator: 'v', verdict: 'promote-eligible', checksRun: ['held-out-seeds'] };
assert.match(fam.activate('prerequisite', plan.version).reasons[0], /did not run required checks/);

// Regression (Work review of #418 at 85586dc): only distinct, supported
// regimes count, and activation also needs a passing, complete aggregate
// adversarial verdict computed beforehand. Exercised through activation.
const { seedsFor: transferSeeds, NOVEL: novelDomains, adversarialVerdict } = require('../hpoe-transfer-evaluation');
const { SUPPORTED_REGIMES } = require('../hpoe-learning/scenarios');
const rs = transferSeeds(1, 0);
const regimePrimary = evaluatePaired('prerequisite', plan, baselineFor('prerequisite'), { domains, seeds: rs.primary, worldsPerDomain: 40 });
assert.equal(regimePrimary.verdict, 'promote-eligible');
const tryActivation = (regimes, adversarial) => {
  const f = new FamilyRegistry();
  const r = f.family('prerequisite');
  r.register(baselineFor('prerequisite'), { proposer: 'existing' });
  r.setBaseline(baselineFor('prerequisite').version);
  r.register(plan, { proposer: 'p' });
  r.recordEvaluation(plan.version, regimePrimary, { evaluator: 'e' });
  const v = validatePaired('prerequisite', { candidate: plan, baseline: baselineFor('prerequisite'), primary: regimePrimary, validationSeeds: rs.validation,
    heldOutDomains: novelDomains, regimes, perturbations: [{ seed: 11, magnitude: 0.25 }, { seed: 12, magnitude: 0.25 }], proposer: 'p', evaluator: 'e', validator: 'v' });
  r.recordValidation(plan.version, v);
  return { validation: v, activation: f.activate('prerequisite', plan.version, { adversarial }) };
};
const passing = { complete: true, passed: true };
const dup = tryActivation(['acceptance-drop', 'acceptance-drop'], passing);
assert.equal(dup.validation.verdict, 'reject');
assert.match(dup.validation.failures.join(), /duplicate or unsupported/);
assert.equal(dup.activation.activated, false, 'duplicate regimes cannot authorize activation');
const unsupported = tryActivation(['acceptance-drop', 'no-such-regime'], passing);
assert.equal(unsupported.validation.verdict, 'reject');
assert.equal(unsupported.activation.activated, false, 'unsupported regimes cannot authorize activation');
assert.throws(() => scenarios.run('prerequisite', plan, { domains, seeds: [1], worldsPerDomain: 1 }, { perturbation: { regime: 'no-such-regime' } }), /Unknown regime/);
for (const adversarial of [undefined, null, { complete: true, passed: false }, { complete: false, passed: true }, { passed: true }]) {
  const blocked = tryActivation(['acceptance-drop', 'verification-failure'], adversarial);
  assert.equal(blocked.validation.verdict, 'promote-eligible');
  assert.equal(blocked.activation.activated, false, 'adversarial ' + JSON.stringify(adversarial));
  assert.match(blocked.activation.reasons.join(), /aggregate adversarial validation/);
}
// A hand-written validation record claiming duplicate regimes is refused too.
const forgedFam = new FamilyRegistry();
const forgedReg = forgedFam.family('prerequisite');
forgedReg.register(baselineFor('prerequisite'), { proposer: 'existing' });
forgedReg.setBaseline(baselineFor('prerequisite').version);
forgedReg.register(plan, { proposer: 'p' });
forgedReg.state.versions[plan.version].status = 'evaluated';
forgedReg.state.versions[plan.version].validation = { validator: 'v', verdict: 'promote-eligible', checksRun: ['held-out-seeds', 'held-out-domains', 'perturbed', 'regime'], regimesValidated: ['acceptance-drop', 'acceptance-drop'] };
assert.match(forgedFam.activate('prerequisite', plan.version, { adversarial: passing }).reasons[0], /2 distinct supported regimes/);
// Legitimate: distinct supported regimes with a passing complete verdict activate (offline).
const ok = tryActivation(['acceptance-drop', 'verification-failure'], passing);
assert.deepEqual(ok.validation.regimesValidated, ['acceptance-drop', 'verification-failure']);
assert.equal(ok.activation.activated, true, JSON.stringify(ok.activation));
assert.ok(SUPPORTED_REGIMES.length === 4);
// Aggregate verdict semantics.
assert.deepEqual(adversarialVerdict([{ passed: true }], [{ refused: true }], 1), { complete: true, passed: true });
assert.deepEqual(adversarialVerdict([{ passed: true }], [{ refused: false }], 1), { complete: true, passed: false });
assert.deepEqual(adversarialVerdict([{ passed: true }], [{ refused: true }], 0), { complete: false, passed: false }, 'missing replication');
assert.deepEqual(adversarialVerdict([], [{ refused: true }], 0), { complete: false, passed: false }, 'missing suite');
assert.deepEqual(adversarialVerdict([{ passed: undefined }], [{ refused: true }], 1), { complete: false, passed: false }, 'incomplete result');

console.log('HPOE scenario family determinism, invariants and guardrail checks passed');
