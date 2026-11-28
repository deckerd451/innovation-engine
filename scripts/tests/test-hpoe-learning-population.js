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

// Adversarial knobs need explicit negative-control declaration.
assert.throws(() => defineScenarioStrategy('compounding', 'farm', { completionFarming: true }), /negative-control/);
const farm = scenarios.run('compounding', defineScenarioStrategy('compounding', 'farm', { completionFarming: true }, { adversarial: true }), suite);
assert.ok(farm.reduce((t, w) => t + w.learnerGains, 0) === 0, 'completion farming removes learners');

// Strategy versions track the population code.
assert.ok(base.implementationHash !== baselineFor('prerequisite').implementationHash);

console.log('HPOE multi-generation compounding environment checks passed');
