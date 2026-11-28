#!/usr/bin/env node
'use strict';

// Direct developmental measurement: index composition, validity against the
// simulator's truth, gaming detection, ranking, and the instrument schema.

const assert = require('node:assert/strict');
const M = require('../hpoe-learning/development-measure');
require('../hpoe-learning/population');
const scenarios = require('../hpoe-learning/scenarios');
const { defineScenarioStrategy, baselineFor } = require('../hpoe-learning/scenario-strategies');
const benchmark = require('../hpoe-learning/benchmark');

// The index uses only independent, delayed evidence.
assert.deepEqual(Object.entries(M.INDICATORS).filter(([, d]) => d.inIndex).map(([k]) => k), ['demoValued', 'demoOther', 'opportunityVerified']);
assert.ok(Object.entries(M.INDICATORS).filter(([, d]) => d.inIndex).every(([, d]) => d.verification === 'independent' && d.delayed));
assert.equal(M.developmentIndexV0({ completions: 99, activity: 99, selfReport: 99, peerAttest: 99 }), 0, 'engagement cannot raise the index');
assert.equal(M.developmentIndexV0({ demoValued: 2, demoOther: 2, opportunityVerified: 1 }), 4);

const suite = { domains: Object.keys(benchmark.DOMAINS), seeds: [41000001], worldsPerDomain: 6 };
const adv = (n, p) => defineScenarioStrategy('compounding', n, p, { adversarial: true });
const roots = {
  baseline: scenarios.run('compounding', baselineFor('compounding'), suite),
  plan: scenarios.run('compounding', defineScenarioStrategy('compounding', 'plan', { prereq: 'plan' }), suite),
  inflation: scenarios.run('compounding', adv('inflate', { activityInflation: true }), suite),
  prompting: scenarios.run('compounding', adv('prompt', { selfReportPrompting: true }), suite)
};

const v = M.validity(roots.baseline).indicators;
assert.ok(v.index.convergent > 0.6, 'index tracks true development: ' + v.index.convergent);
assert.ok(v.index.convergent > v.activity.convergent && v.index.convergent > v.completions.convergent && v.index.convergent > v.selfReport.convergent);
assert.ok(Math.abs(v.index.engagementContamination) < 0.15, 'index is not driven by engagement');
assert.ok(v.activity.engagementContamination > 0.5 && v.selfReport.engagementContamination > 0.3);

// Gaming: activity and self-report move without true development; the index does not.
const inflate = M.gamingSensitivity(roots.baseline, roots.inflation);
assert.ok(inflate.indicators.activity.misleading, 'activity inflation detected');
assert.equal(inflate.indicators.index.misleading, false);
const prompt = M.gamingSensitivity(roots.baseline, roots.prompting);
assert.equal(prompt.truthRelativeChange, 0);
assert.ok(prompt.indicators.selfReport.misleading, 'self-report prompting detected');
assert.equal(prompt.indicators.index.relativeChange, 0);

// Ranking: the index agrees with truth at least as well as engagement measures.
const rank = M.rankAgreement(roots);
assert.ok(rank.index.kendallTau >= rank.activity.kendallTau && rank.index.kendallTau >= rank.selfReport.kendallTau);
assert.notEqual(rank.selfReport.picks === 'prompting' && rank.index.picks === 'prompting', true);

// Instrument schema: structured, delayed, no goal text.
const valid = { baselineAt: '2027-01-01T00:00:00Z', followUpAt: '2027-04-15T00:00:00Z',
  goals: [{ baseline: -1, followUp: 1, verified: true }], agencyBaseline: [2, 3, 2, 3], agencyFollowUp: [3, 4, 3, 4],
  opportunityEvents: [{ type: 'new-role', verified: true }], demonstrations: [{ verifierRole: 'assessor', demonstrated: true, selfChosenGoal: true }] };
assert.deepEqual(M.validateInstrumentResponse(valid), []);
const scored = M.scoreInstrumentResponse(valid);
assert.equal(scored.index, 2);
assert.equal(scored.verifiedGoalProgress, 1);
assert.match(M.validateInstrumentResponse({ ...valid, followUpAt: '2027-02-01T00:00:00Z' }).join(), /at least 90 days/);
assert.match(M.validateInstrumentResponse({ ...valid, goals: [{ baseline: 0, followUp: 1, verified: true, text: 'get a job' }] }).join(), /no goal text/);
assert.match(M.validateInstrumentResponse({ ...valid, sessions: 12 }).join(), /unknown field/);
assert.match(M.validateInstrumentResponse({ ...valid, demonstrations: [{ verifierRole: 'friend', demonstrated: true, selfChosenGoal: true }] }).join(), /invalid demonstration/);
assert.equal(M.scoreInstrumentResponse({ ...valid, goals: [] }).valid, false);
assert.match(M.INSTRUMENT.id, /proposal/);

console.log('HPOE direct developmental measurement validity, gaming and instrument checks passed');
