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
const runGamingSuiteNames = () => require('../hpoe-learning/adversarial').runGamingSuite({ domains: domains.slice(0, 2), seeds: [20000031, 20000032], worldsPerDomain: 3 }).map(r => r.name);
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

// Regression (Work reviews of #418 at 85586dc and 10f06bb): only distinct,
// supported regimes count; activation needs raw adversarial evidence that
// recomputes to a complete, passing aggregate with every expected case by
// identity; and the gate is enforced at the registry boundary, so direct
// family(name).activate() calls cannot bypass it. Synthetic fixtures only.
const { seedsFor: transferSeeds, NOVEL: novelDomains } = require('../hpoe-transfer-evaluation');
const { SUPPORTED_REGIMES } = require('../hpoe-learning/scenarios');
const { aggregateAdversarial, ADVERSARIAL_CASE_NAMES, GAMING_CASE_NAMES } = require('../hpoe-learning/adversarial');
const rs = transferSeeds(1, 0);
const regimePrimary = evaluatePaired('prerequisite', plan, baselineFor('prerequisite'), { domains, seeds: rs.primary, worldsPerDomain: 40 });
assert.equal(regimePrimary.verdict, 'promote-eligible');
// Synthetic adversarial evidence fixtures.
const advResults = () => ADVERSARIAL_CASE_NAMES.map(name => ({ name, verdict: 'reject', passed: true }));
const gamingResults = () => GAMING_CASE_NAMES.map(name => ({ name, refused: true }));
const evidence = (mutate = e => e) => mutate({ seedSets: [{ seeds: [1, 2], results: advResults() }, { seeds: [3, 4], results: advResults() }], gaming: { seeds: [1, 2], results: gamingResults() } });
const fullEvidence = evidence();
assert.deepEqual(aggregateAdversarial(fullEvidence), { complete: true, passed: true, problems: [] });
const setup = regimes => {
  const f = new FamilyRegistry();
  const r = f.family('prerequisite');
  r.register(baselineFor('prerequisite'), { proposer: 'existing' });
  r.setBaseline(baselineFor('prerequisite').version);
  r.register(plan, { proposer: 'p' });
  r.recordEvaluation(plan.version, regimePrimary, { evaluator: 'e' });
  const v = validatePaired('prerequisite', { candidate: plan, baseline: baselineFor('prerequisite'), primary: regimePrimary, validationSeeds: rs.validation,
    heldOutDomains: novelDomains, regimes, perturbations: [{ seed: 11, magnitude: 0.25 }, { seed: 12, magnitude: 0.25 }], proposer: 'p', evaluator: 'e', validator: 'v' });
  r.recordValidation(plan.version, v);
  return { f, r, v };
};
const legitimate = setup(['acceptance-drop', 'verification-failure']);
assert.equal(legitimate.v.verdict, 'promote-eligible');
assert.deepEqual(legitimate.v.regimesValidated, ['acceptance-drop', 'verification-failure']);
// 1. Duplicate and unsupported regimes cannot authorize activation.
const dup = setup(['acceptance-drop', 'acceptance-drop']);
assert.equal(dup.v.verdict, 'reject');
assert.match(dup.v.failures.join(), /duplicate or unsupported/);
assert.equal(dup.f.activate('prerequisite', plan.version, { adversarialEvidence: fullEvidence }).activated, false);
const unsupported = setup(['acceptance-drop', 'no-such-regime']);
assert.equal(unsupported.v.verdict, 'reject');
assert.equal(unsupported.f.activate('prerequisite', plan.version, { adversarialEvidence: fullEvidence }).activated, false);
assert.throws(() => scenarios.run('prerequisite', plan, { domains, seeds: [1], worldsPerDomain: 1 }, { perturbation: { regime: 'no-such-regime' } }), /Unknown regime/);
// 2. Every expected case is required by identity; partial, duplicate, unknown,
// malformed, failed or incomplete evidence never yields a passing aggregate.
const partials = {
  'missing evidence': undefined,
  'bare claim': { complete: true, passed: true },
  'one seed set': evidence(e => ({ ...e, seedSets: [e.seedSets[0]] })),
  'three seed sets': evidence(e => ({ ...e, seedSets: [...e.seedSets, { seeds: [5, 6], results: advResults() }] })),
  'overlapping seed sets': evidence(e => { e.seedSets[1].seeds = [2, 3]; return e; }),
  'seed set reduced to one passing case': evidence(e => { e.seedSets[0].results = e.seedSets[0].results.slice(0, 1); return e; }),
  'replication missing a case': evidence(e => { e.seedSets[1].results.pop(); return e; }),
  'gaming reduced to one passing case': evidence(e => { e.gaming.results = e.gaming.results.slice(0, 1); return e; }),
  'duplicate case replacing another': evidence(e => { e.seedSets[0].results[1] = { ...e.seedSets[0].results[0] }; return e; }),
  'unknown extra case': evidence(e => { e.seedSets[0].results.push({ name: 'invented-case', verdict: 'reject', passed: true }); return e; }),
  'malformed result': evidence(e => { e.gaming.results[0] = null; return e; }),
  'incomplete case (no verdict)': evidence(e => { delete e.seedSets[0].results[0].verdict; return e; }),
  'incomplete case (passed missing)': evidence(e => { delete e.seedSets[1].results[0].passed; return e; }),
  'failed adversarial case': evidence(e => { e.seedSets[0].results[0].passed = false; return e; }),
  'failed gaming case': evidence(e => { e.gaming.results[0].refused = false; return e; }),
  'missing gaming seeds': evidence(e => { delete e.gaming.seeds; return e; })
};
for (const [label, ev] of Object.entries(partials)) {
  assert.equal(aggregateAdversarial(ev).passed, false, label);
  const attempt = legitimate.f.activate('prerequisite', plan.version, { adversarialEvidence: ev });
  assert.equal(attempt.activated, false, 'partial evidence cannot authorize: ' + label);
  assert.match(attempt.reasons.join(), /aggregate adversarial validation/, label);
}
assert.equal(aggregateAdversarial(partials['failed adversarial case']).complete, true, 'complete but failed is still refused');
// The expected gaming identities match what the suite actually runs.
assert.deepEqual(runGamingSuiteNames(), [...GAMING_CASE_NAMES]);
// 3. Direct registry activation without sufficient evidence is refused.
assert.equal(legitimate.r.activate(plan.version).activated, false, 'direct call without evidence');
assert.match(legitimate.r.activate(plan.version).reasons.join(), /aggregate adversarial validation/);
assert.throws(() => { legitimate.r.activationGate = null; }, TypeError, 'gate cannot be removed');
// 4. Forged or incomplete validation records cannot bypass the registry gate.
const forged = (validation) => {
  const f = new FamilyRegistry();
  const r = f.family('prerequisite');
  r.register(baselineFor('prerequisite'), { proposer: 'existing' });
  r.setBaseline(baselineFor('prerequisite').version);
  r.register(plan, { proposer: 'p' });
  r.recordEvaluation(plan.version, regimePrimary, { evaluator: 'e' });
  r.state.versions[plan.version].validation = { validator: 'v', verdict: 'promote-eligible', reproduced: true, evaluatedReportHash: regimePrimary.reportHash, ...validation };
  return r.activate(plan.version, { adversarialEvidence: fullEvidence });
};
const allChecks = ['held-out-seeds', 'held-out-domains', 'perturbed', 'regime'];
assert.match(forged({ checksRun: allChecks }).reasons.join(), /2 distinct supported regimes/, 'no regime coverage');
assert.match(forged({ checksRun: allChecks, regimesValidated: [] }).reasons.join(), /2 distinct supported regimes/, 'empty coverage');
assert.match(forged({ checksRun: allChecks, regimesValidated: ['acceptance-drop', 'acceptance-drop'] }).reasons.join(), /2 distinct supported regimes/, 'duplicate coverage');
assert.match(forged({ checksRun: allChecks, regimesValidated: ['acceptance-drop', 'invented'] }).reasons.join(), /2 distinct supported regimes/, 'unsupported coverage');
assert.match(forged({ checksRun: allChecks, regimesValidated: 'acceptance-drop,usefulness-drop' }).reasons.join(), /2 distinct supported regimes/, 'malformed coverage');
assert.match(forged({ checksRun: ['held-out-seeds'], regimesValidated: ['acceptance-drop', 'usefulness-drop'] }).reasons.join(), /required checks/, 'incomplete checks');
// Work's bypass reproduction: activate, roll back, strip coverage, call the
// underlying registry directly without evidence.
assert.equal(legitimate.r.activate(plan.version, { adversarialEvidence: fullEvidence }).activated, true);
legitimate.r.rollback({ reason: 'test' });
legitimate.r.state.versions[plan.version].status = 'evaluated';
delete legitimate.r.state.versions[plan.version].validation.regimesValidated;
assert.equal(legitimate.r.activate(plan.version).activated, false, 'stripped coverage, no evidence');
assert.equal(legitimate.r.activate(plan.version, { adversarialEvidence: fullEvidence }).activated, false, 'stripped coverage, with evidence');
// 5. A legitimate fully validated candidate remains eligible (both entry points).
const viaWrapper = setup(['acceptance-drop', 'verification-failure']);
assert.equal(viaWrapper.f.activate('prerequisite', plan.version, { adversarialEvidence: fullEvidence }).activated, true);
const viaRegistry = setup(['usefulness-drop', 'adjacency-unreliable']);
assert.equal(viaRegistry.r.activate(plan.version, { adversarialEvidence: fullEvidence }).activated, true);
assert.ok(SUPPORTED_REGIMES.length === 4);

console.log('HPOE scenario family determinism, invariants and guardrail checks passed');
