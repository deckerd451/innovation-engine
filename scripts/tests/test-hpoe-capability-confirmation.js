#!/usr/bin/env node
'use strict';

// Preregistered confirmation runner: classification semantics, power
// arithmetic, integrity abort, sensitivity knobs and a smoke run (seed block
// 64 only; never pilot or confirmation seeds).

const assert = require('node:assert/strict');
const m = require('../hpoe-capability-confirmation');
const scenarios = require('../hpoe-learning/scenarios');
const { defineScenarioStrategy, baselineFor } = require('../hpoe-learning/scenario-strategies');

// Absence of evidence of harm is not evidence of non-inferiority.
assert.equal(m.classify({ low: 0.1, high: 1 }, 0.5), 'superior');
assert.equal(m.classify({ low: -0.4, high: 0.3 }, 0.5), 'non-inferior');
assert.match(m.classify({ low: -0.7, high: 0.3 }, 0.5), /^inconclusive \(absence of evidence/);
assert.match(m.classify({ low: -0.9, high: -0.1 }, 0.5), /^inconclusive: worse/);
assert.match(m.classify({ low: -1.2, high: -0.6 }, 0.5), /^inferior/);
// The shape the runner actually passes (regression for the v1 labelling defect).
assert.equal(m.classify({ mean: 1.78, interval: [1.5, 2.07] }, 0.34), 'superior');
assert.equal(m.classify({ mean: -0.56, interval: [-0.79, -0.32] }, 0.89), 'non-inferior');

// Power arithmetic matches textbook values.
assert.ok(Math.abs(m.zOf(0.975) - 1.959964) < 1e-5 && Math.abs(m.zOf(0.1) + 1.281552) < 1e-5);
assert.equal(m.nFor(1, 0.5, 0.025, 0.9), 43); // ((1.96+1.2816)*2)^2 = 42.03 -> 43

// The frozen preregistration is internally consistent.
const { prereg } = m.loadPrereg({ verify: false });
const seeds = Object.values(prereg.seeds).flat();
assert.equal(new Set(seeds).size, seeds.length);
assert.ok(seeds.every(s => Math.floor(s / 1e6) >= 60 && Math.floor(s / 1e6) <= 63));
assert.ok(prereg.pilot.seeds.every(s => !seeds.includes(s)));
assert.equal(prereg.design.domains.length * prereg.seeds.primary.length * prereg.design.worldsPerDomain, prereg.design.totalWorlds);
assert.ok(prereg.design.totalWorlds >= prereg.sampleSize.E2.nRequired && prereg.design.totalWorlds >= prereg.sampleSize.E1.nRequired);
assert.equal(prereg.decision.runnerNeverActivates, true);

// Integrity failures abort before any confirmation seed is used.
const aborted = m.confirm(prereg, { preregHash: 'x', mismatches: ['scripts/hpoe-learning/population.js'] });
assert.equal(aborted.aborted, true);

// Sensitivity knobs: nominal values change nothing; lower acquisition cannot help.
const suite = { domains: ['adult-education', 'early-venture'], seeds: [64000101], worldsPerDomain: 3 };
const cand = defineScenarioStrategy('capability-long', prereg.candidate.name, prereg.candidate.parameters);
const nominal = scenarios.run('capability-long', cand, suite);
const explicit = scenarios.run('capability-long', cand, suite, { perturbation: { sensitivity: { acquisitionScale: 1, mentorAvailability: 1 } } });
assert.deepEqual(explicit.map(r => r.benefit), nominal.map(r => r.benefit));
const low = scenarios.run('capability-long', cand, suite, { perturbation: { sensitivity: { acquisitionScale: 0.5 } } });
assert.ok(low.reduce((t, r) => t + r.series.reduce((u, s) => u + s.acquisitions, 0), 0) <= nominal.reduce((t, r) => t + r.series.reduce((u, s) => u + s.acquisitions, 0), 0));
const base = scenarios.run('capability-long', baselineFor('capability-long'), suite, { perturbation: { sensitivity: { acquisitionScale: 0.5 } } });
assert.deepEqual(base.map(r => r.benefit), scenarios.run('capability-long', baselineFor('capability-long'), suite).map(r => r.benefit), 'knobs do not touch the baseline');
assert.throws(() => scenarios.run('capability-long', cand, suite, { perturbation: { sensitivity: { acquisitionScale: 3 } } }), /sensitivity out of range/);

// Smoke run exercises every path and never activates.
const s = m.smoke(prereg);
assert.equal(s.confirmatory, false);
assert.ok(!/^inconclusive \(absence/.test(s.primary.oracleTruth.classification) || s.primary.oracleTruth.interval[0] <= 0);
assert.ok(s.primary && s.validation && s.sensitivity['mentor-scarcity'] && s.conditionMap.cells.length === 1);
assert.equal(s.decision.requirements.P7_independentReviewConcurs, null);
assert.equal(s.decision.activation, 'never performed by this runner');
assert.equal(s.decision.activeOfflineBaseline, baselineFor('capability-long').version);

console.log('HPOE preregistered capability confirmation: classification, power, integrity, sensitivity and smoke checks passed');
