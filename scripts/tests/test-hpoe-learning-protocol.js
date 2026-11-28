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
// A caller cannot substitute its own "frozen" protocol.
const fake = { ...P.PROTOCOL, status: 'frozen' };
assert.throws(() => P.assertFrozen(P.protocolHash(fake), fake), /not frozen/);
assert.ok(Object.isFrozen(P.PROTOCOL));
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

// Returns the consent-filtered snapshot (withdrawn units absent) and the
// non-cascading assignment ledger, as the contract specifies.
function simulate({ effect, n = Math.ceil(2.3 * P.requiredEnrolment().perArm), withdrawal = 0.03, seed = 3, clusters = 300, recipeEffect = {}, connectedShare = 0.2 }) {
  const next = rng(seed);
  const ledger = { candidate: { assigned: 0, withdrawn: 0 }, control: { assigned: 0, withdrawn: 0 } };
  const units = [];
  for (let i = 0; i < n; i++) {
    const arm = P.assignArm('sim-' + seed + '-' + i, key);
    const recipe = ['garden', 'workshop', 'resource-guide'][i % 3];
    const primary = next() < 0.10 + (arm === 'candidate' ? effect + (recipeEffect[recipe] || 0) : 0);
    const unit = { arm, cluster: 'c' + (i % clusters), recipe, primary, declined: next() < 0.3,
      confirmed: primary || next() < 0.1, previouslyConnected: next() < (arm === 'candidate' ? connectedShare : 0.2) };
    ledger[arm].assigned++;
    if (next() < withdrawal) ledger[arm].withdrawn++; else units.push(unit);
  }
  return { units, ledger };
}
const analyze = sim => P.analyzeITT(sim.units, { ledger: sim.ledger });
const rule = (analysis, matched = true) => P.applyDecisionRule(analysis, { validationMatched: matched });

// Recovers a known positive effect and supports it for release review only.
const positiveSim = simulate({ effect: 0.10 });
const positive = analyze(positiveSim);
assert.ok(positive.primary.interval[0] < 0.10 && positive.primary.interval[1] > 0.10, 'interval covers truth');
const supported = rule(positive);
assert.equal(supported.decision, 'candidate-supported-for-release-review');
assert.match(supported.note, /No outcome of this protocol promotes/);
assert.equal(rule(positive, false).decision, 'inconclusive');
// The real decision path refuses while the protocol is unfrozen.
assert.throws(() => P.decide(positive, { recordedHash: P.protocolHash(), validationMatched: true }), /not frozen/);
// Analysis parameters cannot be loosened by the caller.
const loosened = P.analyzeITT(positiveSim.units, { ledger: positiveSim.ledger, alpha: 0.6, minimumCell: 1 });
assert.equal(loosened.alpha, 0.05);
assert.equal(loosened.minimumCell, 10);
assert.equal(rule({ ...positive, alpha: 0.6 }).decision, 'inconclusive', 'tampered analysis parameters are refused');
// Ledger is required and must reconcile with the snapshot.
assert.equal(P.analyzeITT(positiveSim.units).suppressed, true);
const mismatched = P.analyzeITT(positiveSim.units, { ledger: { ...positiveSim.ledger, control: { assigned: positiveSim.ledger.control.assigned + 50, withdrawn: positiveSim.ledger.control.withdrawn } } });
assert.equal(mismatched.reconciled, false);
assert.match(rule(mismatched).reasons.join(), /ledger does not reconcile/);

// Null effect: not supported, across several seeds.
for (const seed of [11, 12, 13, 14, 15]) {
  assert.notEqual(rule(analyze(simulate({ effect: 0, seed }))).decision, 'candidate-supported-for-release-review');
}
// Harm is detected.
assert.equal(rule(analyze(simulate({ effect: -0.07, seed: 21 }))).decision, 'harm');
// A recipe with a harmful point estimate blocks support even if overall benefit is clear.
const recipeHarm = analyze(simulate({ effect: 0.2, seed: 22, recipeEffect: { workshop: -0.27 } }));
assert.ok(recipeHarm.primary.interval[0] > 0);
assert.match(rule(recipeHarm).reasons.join(), /recipe shows possible harm/);

// Heavier withdrawal widens bounds; heavy withdrawal blocks support.
const light = analyze(simulate({ effect: 0.10, withdrawal: 0.02, seed: 31 }));
const heavy = analyze(simulate({ effect: 0.10, withdrawal: 0.25, seed: 31 }));
assert.ok(heavy.withdrawal.bounds[1] - heavy.withdrawal.bounds[0] > light.withdrawal.bounds[1] - light.withdrawal.bounds[0]);
assert.notEqual(rule(heavy).decision, 'candidate-supported-for-release-review');

// Proxy safeguards: a candidate that pairs previously connected members far
// more often cannot be supported even if the proxy endpoint rises.
const gamed = analyze(simulate({ effect: 0.10, connectedShare: 0.6, seed: 61 }));
assert.ok(gamed.primary.interval[0] > 0);
assert.match(rule(gamed).reasons.join(), /previously connected pair share/);
const noSafeguardData = { ...positive, previouslyConnectedShare: null, confirmation: null };
assert.match(rule(noSafeguardData).reasons.join(), /previously connected|confirmation/);
assert.ok(P.PROTOCOL.proxySafeguards.length === 3);

// Preregistered enrolment must be complete (Codex review on #412): an early
// look with an extreme result is still inconclusive.
const early = { units: [], ledger: { candidate: { assigned: 50, withdrawn: 0 }, control: { assigned: 50, withdrawn: 0 } } };
for (let i = 0; i < 50; i++) {
  early.units.push({ arm: 'candidate', cluster: 'e' + i, recipe: 'garden', primary: true, declined: false, confirmed: true, previouslyConnected: false });
  early.units.push({ arm: 'control', cluster: 'f' + i, recipe: 'garden', primary: false, declined: false, confirmed: false, previouslyConnected: false });
}
const earlyDecision = rule(analyze(early));
assert.equal(earlyDecision.decision, 'inconclusive');
assert.match(earlyDecision.reasons.join(), /enrolment of \d+ per arm is incomplete/);

// Exported reports cannot reveal suppressed cells (Codex review on #412).
const reveal = { units: [], ledger: { candidate: { assigned: 10, withdrawn: 0 }, control: { assigned: 10, withdrawn: 0 } } };
for (let i = 0; i < 10; i++) {
  reveal.units.push({ arm: 'candidate', cluster: 'r' + i, recipe: 'garden', primary: i === 0, declined: false });
  reveal.units.push({ arm: 'control', cluster: 's' + i, recipe: 'garden', primary: true, declined: false });
}
const full = analyze(reveal);
assert.equal(full.operatorOnly, true);
const exported = P.exportableReport(full);
assert.equal(exported.primary, 'suppressed');
assert.equal(exported.armSizes, 'suppressed');
assert.equal(exported.declines, 'suppressed', 'zero declines is itself a small cell');
assert.equal(exported.withdrawal.bounds, 'suppressed');
assert.ok(!JSON.stringify(exported).includes('-0.9'), 'the revealing difference is absent');
assert.ok(!('_cells' in exported) && !('counts' in exported));
// A large, safe analysis exports its decision statistics.
const safeExport = P.exportableReport(positive);
assert.notEqual(safeExport.primary, 'suppressed');
assert.equal(safeExport.decisionInputsComplete, true);

// Small cells are suppressed.
const tiny = analyze(simulate({ effect: 0.1, n: 14, clusters: 14 }));
assert.equal(tiny.suppressed, true);
assert.ok(Object.values(tiny.counts).every(arm => Object.values(arm).every(v => v === null || v >= 10)));
assert.equal(rule(tiny).decision, 'inconclusive');

// Clustering: highly correlated clusters give a wider interval than independent units.
// Every unit in a cluster (per arm) shares one outcome draw.
const base41 = simulate({ effect: 0.1, seed: 41, clusters: 30 });
const clusterNext = rng(42);
const shared = new Map();
const correlated = { ...base41, units: base41.units.map(u => {
  const id = u.cluster + ':' + u.arm;
  if (!shared.has(id)) shared.set(id, clusterNext() < 0.10 + (u.arm === 'candidate' ? 0.1 : 0));
  return { ...u, primary: shared.get(id) };
}) };
const independent = analyze(simulate({ effect: 0.1, seed: 41 }));
const clustered = analyze(correlated);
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
