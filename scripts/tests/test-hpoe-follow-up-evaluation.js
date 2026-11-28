#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const { compare, evaluate } = require('../evaluate-hpoe-follow-up');

const report = compare();
assert.equal(report.suiteVersion, 'private-pair-follow-up-v1');
assert.equal(report.evidence, 'fixed fictional cases');
assert.equal(report.baseline.baselineCasesAligned, 5);
assert.equal(report.baseline.adaptiveCasesAligned, 0);
assert.match(report.candidate.version, /^checked-out-follow-up@[a-f0-9]{12}$/);
assert.equal(report.candidate.baselineCasesAligned, 5);
assert.equal(report.candidate.adaptiveCasesAligned, 6);
assert.equal(report.candidate.prematureAdaptations, 0);
assert.deepEqual(compare(), report, 'Evaluation is reproducible');

const overconfident = evaluate({
  version: 'synthetic-regression',
  decide: () => 'Document what made the asset useful.'
});
assert.equal(overconfident.prematureAdaptations, 5);
assert.equal(overconfident.adaptiveCasesAligned, 1);
assert.equal(overconfident.results.find(({ id }) => id === 'asset-one-report').aligned, false);

const empty = evaluate({ version: 'synthetic-empty', decide: () => '' });
assert.ok(empty.results.every(({ actual }) => actual === 'missing-action'));
console.log('HPOE fixed-fixture comparison and evaluation negative controls passed');
