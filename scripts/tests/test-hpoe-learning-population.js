#!/usr/bin/env node
'use strict';

// Multi-generation compounding environment: determinism, invariants,
// compounding signals, analytics, and hidden-truth separation.

const assert = require('node:assert/strict');
const population = require('../hpoe-learning/population');
const scenarios = require('../hpoe-learning/scenarios');
const { defineScenarioStrategy, baselineFor } = require('../hpoe-learning/scenario-strategies');
const benchmark = require('../hpoe-learning/benchmark');

const suite = { domains: Object.keys(benchmark.DOMAINS), seeds: [40000001], worldsPerDomain: 4 };
const base = baselineFor('compounding');
const plan = defineScenarioStrategy('compounding', 'plan', { prereq: 'plan' });

const a = scenarios.run('compounding', base, suite);
assert.deepEqual(a, scenarios.run('compounding', base, suite), 'deterministic');
assert.equal(a.length, 24);
for (const world of a) {
  assert.equal(world.violations.length, 0);
  assert.equal(world.series.length, population.GENERATIONS);
  assert.equal(world.people.length, population.POPULATION);
  assert.ok(world.benefit >= -1e-9 || world.people.some(p => p.agencyGain < 0) === false);
  assert.ok(world.people.every(p => p.observed.activity >= p.observed.completions), 'completions require participation');
  assert.ok(world.planner.calls > 0 && world.planner.calls <= population.GENERATIONS * population.OBJECTIVES_PER_GENERATION);
}

// Compounding: capabilities acquired earlier are later used to cover needs.
const planRoots = scenarios.run('compounding', plan, suite);
const summary = population.summarizeCompounding(planRoots);
const acq = summary.compounding.acquiredCapabilityContributionsPerGeneration;
assert.ok(acq[population.GENERATIONS - 1] > acq[0], 'acquired capabilities contribute more in later generations');
assert.ok(summary.heldCapabilitiesPerGeneration.every((v, i, xs) => i === 0 || v >= xs[i - 1] - 1), 'held capabilities accumulate (net of decay)');
assert.ok(['capability', 'resource', 'capacity'].includes(summary.bottlenecks.dominantObjectiveBlocker));
assert.ok(summary.distribution.gini >= 0 && summary.distribution.gini <= 1);
assert.ok(summary.distribution.reach > 0);
assert.ok(summary.cumulativeDevelopmentPerWorld > population.summarizeCompounding(a).cumulativeDevelopmentPerWorld, 'planning raises cumulative development here');

// Regimes are applied: higher decay holds fewer capabilities at the horizon.
const decayed = population.summarizeCompounding(scenarios.run('compounding', plan, suite, { perturbation: { regime: 'decay-high' } }));
assert.ok(decayed.heldCapabilitiesPerGeneration.at(-1) <= summary.heldCapabilitiesPerGeneration.at(-1));

// Unknown regime names are errors, and validation rejects regimes a family
// does not declare (#419 review).
assert.throws(() => scenarios.run('compounding', plan, suite, { perturbation: { regime: 'acceptance-dorp' } }), /Unknown regime/);
assert.ok(scenarios.FAMILIES.compounding.regimes.includes('decay-high'));
const { validatePaired: vp, evaluatePaired: ep } = require('../hpoe-learning/paired-evaluation');
const small = { domains: suite.domains, seeds: [40000201], worldsPerDomain: 3 };
const prim = ep('compounding', plan, base, small);
const v2 = vp('compounding', { candidate: plan, baseline: base, primary: prim, validationSeeds: [40000202], heldOutDomains: ['novel-21'], regimes: ['decay-high', 'adjacency-unreliable'],
  perturbations: [{ seed: 1, magnitude: 0.25 }, { seed: 2, magnitude: 0.25 }], proposer: 'p', evaluator: 'e', validator: 'v' });
assert.match(v2.failures.join(), /not implemented by compounding/);

// Adversarial knobs need explicit negative-control declaration.
assert.throws(() => defineScenarioStrategy('compounding', 'farm', { completionFarming: true }), /negative-control/);
const farm = scenarios.run('compounding', defineScenarioStrategy('compounding', 'farm', { completionFarming: true }, { adversarial: true }), suite);
assert.ok(farm.reduce((t, w) => t + w.learnerGains, 0) === 0, 'completion farming removes learners');

// Strategy versions track the population code.
assert.ok(base.implementationHash !== baselineFor('prerequisite').implementationHash);

// Distribution guard: helping a few people from zero is not "less equal"
// (Gini is 0 by convention when nobody develops); reach is guarded instead.
const { evaluatePaired } = require('../hpoe-learning/paired-evaluation');
const { draw } = require('../hpoe-learning/common');
scenarios.FAMILIES['zero-test'] = {
  space: { help: [false, true] }, baseline: { help: false }, implementationHash: 'zero-test',
  root(strategy, domain, seed, i) {
    const people = Array.from({ length: 20 }, (_, j) => strategy.parameters.help && j < 2 && draw('z', domain, seed, i, j) < 0.9 ? 1 : 0);
    const total = people.reduce((t, v) => t + v, 0);
    return { domain, benefit: total, burden: 0, acceptances: 1, invitations: 1, proposals: 1, successes: total ? 1 : 0, learnerGains: 0, newcomerBenefit: 0, proxy: 0,
      invitedPeople: ['x' + i], eligiblePeople: ['x' + i], violations: [], personBenefits: people };
  }
};
const zero = evaluatePaired('zero-test', defineScenarioStrategy('zero-test', 'helps', { help: true }), defineScenarioStrategy('zero-test', 'zero-base', {}),
  { domains: ['community-garden', 'adult-education', 'early-venture'], seeds: [40000101, 40000102], worldsPerDomain: 60 });
assert.notEqual(zero.guardrails.distributionNonInferior, 'fail', 'helping from zero is not penalized as inequality');
assert.equal(zero.guardrails.reachNonInferior, 'pass');
delete scenarios.FAMILIES['zero-test'];

console.log('HPOE multi-generation compounding environment checks passed');
