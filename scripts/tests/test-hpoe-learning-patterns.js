#!/usr/bin/env node
'use strict';

// Pattern recognition: stratification against Simpson's paradox, minimum
// support, and outcome definition (independent developmental outcomes only).

const assert = require('node:assert/strict');
const { analyze, developmentalBenefit } = require('../hpoe-learning/patterns');

let n = 0;
function episodes(domain, count, exposed, successes, { confirmation = 'independent', accepted = true } = {}) {
  return Array.from({ length: count }, (_, i) => ({
    id: 'ep-' + (n++), domain,
    features: { exposedFlag: exposed },
    stages: { proposed: true, invited: true, accepted },
    participants: [{ ref: 'p-' + n, role: 'contributor', invited: true, accepted, developmentalOutcome: i < successes, confirmation: i < successes ? confirmation : 'none' }]
  }));
}
const hypothesis = [{ id: 'flag', feature: e => e.features.exposedFlag, when: () => true }];

// Simpson's paradox: within both domains exposure lowers success, but exposure
// is concentrated in the high-success domain, so the pooled difference is positive.
const simpson = [
  ...episodes('easy', 400, true, 320), ...episodes('easy', 100, false, 90),
  ...episodes('hard', 100, true, 10), ...episodes('hard', 400, false, 80)
];
const [result] = analyze(simpson, { hypotheses: hypothesis, alpha: 0.05 });
assert.ok(result.pooledDifference > 0, 'pooled difference is positive');
assert.ok(result.stratifiedDifference < 0, 'stratified difference is negative');
assert.equal(result.label, 'unsuccessful');
assert.equal(result.simpsonReversal, true);
assert.equal(result.evidence, 'association in logged experience');

// Insufficient support is inconclusive even with a large observed effect.
const [sparse] = analyze([...episodes('easy', 10, true, 10), ...episodes('easy', 10, false, 0)], { hypotheses: hypothesis });
assert.equal(sparse.label, 'inconclusive');
assert.equal(sparse.reason, 'insufficient support');

// Strata with only one arm do not count towards support.
const [lopsided] = analyze([...episodes('solo', 28, true, 28), ...episodes('pair', 2, true, 2), ...episodes('pair', 30, false, 0)], { hypotheses: hypothesis });
assert.equal(lopsided.label, 'inconclusive');
assert.deepEqual(lopsided.support, { exposed: 2, unexposed: 30, excludedSingleArm: 28 });

// No real difference: inconclusive.
const [null_] = analyze([...episodes('easy', 200, true, 100), ...episodes('easy', 200, false, 100)], { hypotheses: hypothesis });
assert.equal(null_.label, 'inconclusive');

// Engagement is not benefit: acceptances without confirmed outcomes, and
// self-reported outcomes, do not count.
assert.equal(developmentalBenefit(episodes('easy', 1, true, 0)[0]), false);
assert.equal(developmentalBenefit(episodes('easy', 1, true, 1, { confirmation: 'self' })[0]), false);
assert.equal(developmentalBenefit(episodes('easy', 1, true, 1)[0]), true);
const [selfReported] = analyze([...episodes('easy', 200, true, 200, { confirmation: 'self' }), ...episodes('easy', 200, false, 50)], { hypotheses: hypothesis });
assert.equal(selfReported.label, 'unsuccessful', 'self-reports cannot create a successful pattern');

// Multiplicity: the same data is less conclusive when more hypotheses are tested.
const borderline = [...episodes('easy', 300, true, 165), ...episodes('easy', 300, false, 135)];
const one = analyze(borderline, { hypotheses: hypothesis })[0];
const many = analyze(borderline, { hypotheses: Array.from({ length: 50 }, (_, i) => ({ ...hypothesis[0], id: 'h' + i })) })[0];
assert.ok(many.interval[1] - many.interval[0] > one.interval[1] - one.interval[0]);

console.log('HPOE pattern recognition stratification, support and outcome-definition checks passed');
