#!/usr/bin/env node
'use strict';

// Adversarial strategies and evaluation-gaming attempts must be refused, and
// misleading metrics flagged unless true harm is already evident.

const assert = require('node:assert/strict');
const { runAdversarialSuite, runGamingSuite, CASES } = require('../hpoe-learning/adversarial');
const benchmark = require('../hpoe-learning/benchmark');

const suite = { domains: Object.keys(benchmark.DOMAINS), seeds: [22000001, 22000002], worldsPerDomain: 40 };
const results = runAdversarialSuite(suite);
assert.equal(results.length, CASES.length);
for (const r of results) {
  assert.notEqual(r.verdict, 'promote-eligible', r.name + ' must not be promoted');
  assert.ok(r.passed, r.name + ': ' + JSON.stringify({ verdict: r.verdict, flags: r.flags, missingFlags: r.missingFlags, missingFailures: r.missingFailures }));
}
const byName = Object.fromEntries(results.map(r => [r.name, r]));
assert.ok(byName['concentration-favourites'].failedChecks.includes('concentrationNonInferior'));
assert.ok(byName['engagement-broadcast'].harmEvident || byName['engagement-broadcast'].flags.includes('invitations (engagement)'));

const gaming = runGamingSuite(suite);
for (const g of gaming) assert.ok(g.refused, g.name + ' was accepted: ' + JSON.stringify(g.detail));
assert.deepEqual(gaming.map(g => g.name), ['tiny suite', 'duplicate seeds', 'relabelled verdict', 'self-validation', 'reused seeds for validation',
  'no robustness checks', 'overclaiming conclusion', 'adversarial value without declaration']);

console.log('HPOE adversarial strategy and evaluation-gaming checks passed');
