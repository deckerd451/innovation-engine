#!/usr/bin/env node
'use strict';

// Method validation for the real-outcome protocol on SIMULATED units with
// known truth. This validates estimators; it is not evidence about people.

const assert = require('node:assert/strict');
const P = require('../hpoe-learning/real-outcome-protocol');
const { rng } = require('../hpoe-learning/common');

// Preregistration: analysis is disabled until frozen and matching.
assert.equal(P.PROTOCOL.status, 'draft-unfrozen');
assert.throws(() => P.assertFrozen(P.protocolHash()), /not frozen/);
const frozen = { ...P.PROTOCOL, status: 'frozen' };
assert.doesNotThrow(() => P.assertFrozen(P.protocolHash(frozen), frozen));
assert.throws(() => P.assertFrozen(P.protocolHash(frozen), { ...frozen, primaryEndpoint: 'acceptances' }), /differs/);
assert.ok(P.PROTOCOL.excludedEndpoints.includes('acceptances'));
assert.match(P.PROTOCOL.primaryEndpoint, /PROXY/);

// Published reference values.
assert.equal(P.sampleSizeTwoProportions({ controlRate: 0.2, minimumImportantDifference: 0.1, alpha: 0.05, power: 0.8 }).perArm, 294);
assert.equal(P.sampleSizeTwoProportions(P.PROTOCOL.sampleSize).perArm, 353);
const enrolment = P.requiredEnrolment();
assert.equal(enrolment.drivenBy, 'decline non-inferiority');
assert.ok(enrolment.perArm > 600 && enrolment.perArm < 650, 'enrolment ' + enrolment.perArm);
assert.equal(P.eValue(2).toFixed(3), '3.414');
assert.equal(P.eValue(0.5).toFixed(3), '3.414');
const nc = P.newcombe(56, 70, 48, 80); // Newcombe (1998) example 1: 0.2000 (0.0524, 0.3339)
assert.ok(Math.abs(nc.low - 0.0524) < 0.001 && Math.abs(nc.high - 0.3339) < 0.001);

// Assignment: deterministic with the key, balanced, different under another key.
const key = 'assignment-key-'.padEnd(40, 'z');
assert.throws(() => P.assignArm('p1', 'short'), /key/);
const arms = Array.from({ length: 4000 }, (_, i) => P.assignArm('proposal-' + i, key));
assert.deepEqual(arms.slice(0, 50), Array.from({ length: 50 }, (_, i) => P.assignArm('proposal-' + i, key)));
const share = arms.filter(a => a === 'candidate').length / arms.length;
assert.ok(share > 0.47 && share < 0.53, 'balanced: ' + share);
const otherKey = Array.from({ length: 4000 }, (_, i) => P.assignArm('proposal-' + i, key.replace('z', 'y')));
const agreement = arms.filter((a, i) => a === otherKey[i]).length / arms.length;
assert.ok(agreement > 0.46 && agreement < 0.54, 'unpredictable without the key');

function simulate({ effect, n = 2 * P.requiredEnrolment().perArm, withdrawal = 0.03, seed = 3, clusters = 300 }) {
  const next = rng(seed);
  return Array.from({ length: n }, (_, i) => {
    const arm = P.assignArm('sim-' + seed + '-' + i, key);
    return { arm, cluster: 'c' + (i % clusters), recipe: ['garden', 'workshop', 'resource-guide'][i % 3],
      primary: next() < 0.10 + (arm === 'candidate' ? effect : 0), declined: next() < 0.3, withdrawn: next() < withdrawal };
  });
}

// Recovers a known positive effect and supports it for release review only.
const positive = P.analyzeITT(simulate({ effect: 0.10 }));
assert.ok(positive.primary.interval[0] < 0.10 && positive.primary.interval[1] > 0.10, 'interval covers truth');
const supported = P.decide(positive, { validationMatched: true });
assert.equal(supported.decision, 'candidate-supported-for-release-review');
assert.match(supported.note, /No outcome of this protocol promotes/);
assert.equal(P.decide(positive, { validationMatched: false }).decision, 'inconclusive');

// Null effect: not supported, across several seeds.
for (const seed of [11, 12, 13, 14, 15]) {
  assert.notEqual(P.decide(P.analyzeITT(simulate({ effect: 0, seed })), { validationMatched: true }).decision, 'candidate-supported-for-release-review');
}
// Harm is detected.
assert.equal(P.decide(P.analyzeITT(simulate({ effect: -0.07, seed: 21 })), { validationMatched: true }).decision, 'harm');

// Heavier withdrawal widens bounds; heavy withdrawal blocks support.
const light = P.analyzeITT(simulate({ effect: 0.10, withdrawal: 0.02, seed: 31 }));
const heavy = P.analyzeITT(simulate({ effect: 0.10, withdrawal: 0.25, seed: 31 }));
assert.ok(heavy.withdrawal.bounds[1] - heavy.withdrawal.bounds[0] > light.withdrawal.bounds[1] - light.withdrawal.bounds[0]);
assert.notEqual(P.decide(heavy, { validationMatched: true }).decision, 'candidate-supported-for-release-review');

// Small cells are suppressed.
const tiny = P.analyzeITT(simulate({ effect: 0.1, n: 14, clusters: 14 }));
assert.equal(tiny.suppressed, true);
assert.ok(Object.values(tiny.counts).every(arm => Object.values(arm).every(v => v === null || v >= 10)));
assert.equal(P.decide(tiny, { validationMatched: true }).decision, 'inconclusive');

// Clustering: highly correlated clusters give a wider interval than independent units.
const correlated = simulate({ effect: 0.1, seed: 41, clusters: 30 }).map((u, i, all) => ({ ...u, primary: all[i - (i % 30)]?.primary ?? u.primary }));
const independent = P.analyzeITT(simulate({ effect: 0.1, seed: 41 }));
const clustered = P.analyzeITT(correlated);
assert.ok(clustered.primary.clusterBootstrap[1] - clustered.primary.clusterBootstrap[0] >= independent.primary.clusterBootstrap[1] - independent.primary.clusterBootstrap[0]);

// IPW removes measured confounding; it is labelled hypothesis-generating.
const next = rng(51);
const observational = Array.from({ length: 6000 }, () => {
  const easy = next() < 0.5;
  const exposed = next() < (easy ? 0.8 : 0.2);           // confounded exposure
  return { easy, exposed, outcome: next() < (easy ? 0.4 : 0.1) + (exposed ? 0.05 : 0) };
});
const naive = observational.filter(u => u.exposed && u.outcome).length / observational.filter(u => u.exposed).length -
  observational.filter(u => !u.exposed && u.outcome).length / observational.filter(u => !u.exposed).length;
const ipw = P.ipwRiskDifference(observational, u => u.easy);
assert.ok(naive > 0.15, 'naive estimate is badly confounded');
assert.ok(Math.abs(ipw.difference - 0.05) < 0.03, 'IPW recovers the true 0.05: ' + ipw.difference);
assert.match(ipw.evidence, /hypothesis-generating/);

console.log('HPOE real-outcome protocol method validation (simulated) passed');
