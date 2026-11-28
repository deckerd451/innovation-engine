#!/usr/bin/env node
'use strict';

// Cross-domain transfer: meta-analysis behaviour on constructed effects,
// burden-aware adoption, replication of principles, leave-one-domain-out,
// and the end-to-end runner with adversarial suites.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const transfer = require('../hpoe-learning/transfer');
const benchmark = require('../hpoe-learning/benchmark');

// Meta-analysis: homogeneous effects transfer; heterogeneous ones do not.
const homogeneous = Array.from({ length: 6 }, (_, i) => ({ domain: 'd' + i, n1: 100, n0: 100, difference: 0.1 + (i % 2) * 0.01, variance: 0.0004 }));
const h = transfer.metaAnalysis(homogeneous, 0.05);
assert.ok(h.interval[0] > 0 && h.prediction[0] > transfer.HARM_MARGIN && h.i2 < 0.5);
const heterogeneous = Array.from({ length: 6 }, (_, i) => ({ domain: 'd' + i, n1: 100, n0: 100, difference: i < 3 ? 0.3 : -0.15, variance: 0.0004 }));
const x = transfer.metaAnalysis(heterogeneous, 0.05);
assert.ok(x.i2 > 0.9 && x.prediction[0] < transfer.HARM_MARGIN, 'a new domain could be harmed');
assert.equal(transfer.metaAnalysis(homogeneous.slice(0, 4), 0.05), null, 'at least five domains are required');
// New-domain prediction intervals use Student t with k−2 degrees of freedom.
assert.equal(transfer.t95(4), 2.776);
const wide = transfer.metaAnalysis(Array.from({ length: 6 }, (_, i) => ({ domain: 'd' + i, n1: 100, n0: 100, difference: [0.3, -0.05, 0.25, 0.0, 0.2, 0.02][i], variance: 0.002 })), 0.05);
assert.ok(wide.prediction[1] - wide.prediction[0] > 2 * 1.96 * Math.sqrt(wide.tau2), 't widens the interval beyond z');

// Effects on real exploration data are labelled and burden-checked.
const domains = Object.keys(benchmark.DOMAINS);
const records = transfer.explore('prerequisite', { domains, seeds: [21000001, 21000002], worldsPerDomain: 60 });
assert.deepEqual(records, transfer.explore('prerequisite', { domains, seeds: [21000001, 21000002], worldsPerDomain: 60 }));
const effects = transfer.effects('prerequisite', records);
assert.ok(effects.every(e => ['transferable-beneficial', 'transferable-harmful', 'domain-specific', 'inconclusive'].includes(e.label)));
assert.ok(effects.every(e => typeof e.burden.safe === 'boolean'));
// Adoption requires both benefit transfer and burden safety.
const fake = [{ key: 'prereqPolicy', value: 'plan', label: 'transferable-beneficial', estimate: 0.2, burden: { safe: false } }];
assert.equal(transfer.learnTransferable('prerequisite', fake), null);
const safe = [{ key: 'prereqPolicy', value: 'plan', label: 'transferable-beneficial', estimate: 0.2, prediction: [0.1, 0.3], i2: 0, burden: { safe: true, prediction: [-0.1, 0.02], perRoot: { estimate: 0, prediction: [-0.1, 0.1] } } }];
assert.equal(transfer.learnTransferable('prerequisite', safe).strategy.parameters.prereqPolicy, 'plan');

// Principles must replicate across independent samples.
const supported = { prerequisite: [{ key: 'prereqPolicy', value: 'plan', label: 'transferable-beneficial', burden: { safe: true } }] };
const missing = { prerequisite: [{ key: 'prereqPolicy', value: 'plan', label: 'inconclusive', burden: { safe: true } }] };
const replicated = transfer.replicatedPrinciples([supported, supported]).find(p => p.id === 'plan-explicit-intermediate-steps');
assert.equal(replicated.status, 'supported-and-replicated');
assert.equal(transfer.replicatedPrinciples([supported, missing]).find(p => p.id === 'plan-explicit-intermediate-steps').status, 'not-replicated');

// Leave-one-domain-out never lets the transfer learner see the held-out domain.
const lodo = transfer.leaveOneDomainOut('convergence', { domains, trainSeeds: [21000011, 21000012], evalSeeds: [21000021, 21000022], worldsPerDomain: 40, evalWorlds: 40, fewShotWorlds: 8 });
assert.equal(lodo.length, domains.length);
assert.ok(lodo.every(f => ['no-change', 'promote-eligible', 'insufficient-evidence', 'reject'].includes(f.transfer.verdict)));

// End-to-end runner (quick), resumed once with persistent registries.
const { runTransferEvaluation, seedsFor } = require('../hpoe-transfer-evaluation');
const seen = new Set();
for (let run = 1; run <= 200; run++) for (let f = 0; f < 10; f++) for (const seeds of Object.values(seedsFor(run, f))) for (const s of seeds) {
  assert.ok(!seen.has(s), 'seed reuse ' + s); seen.add(s);
}
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hpoe-transfer-'));
const report = runTransferEvaluation({ stateDir: dir, quick: true });
assert.equal(report.evidence, 'synthetic-simulation');
assert.match(report.note, /Not evidence about real people/);
assert.match(report.quickNote, /cannot be validated or activated|nothing can be validated/);
assert.equal(report.allAdversarialRefused, true, JSON.stringify(report.adversarial.map(a => [a.name, a.verdict, a.replication])));
for (const [family, result] of Object.entries(report.families)) {
  assert.ok(!result.activation?.activated, family + ': quick mode must not activate');
  if (result.activation?.activated) {
    assert.equal(result.validation.verdict, 'promote-eligible', family);
    assert.deepEqual(result.unsupportedConclusions, []);
  }
}
assert.ok(Object.values(report.registries).every(r => r.logIntact));
const resumed = runTransferEvaluation({ stateDir: dir, quick: true });
assert.equal(resumed.run, 2);
for (const family of Object.keys(report.families)) assert.equal(resumed.families[family].baseline, report.families[family].activeAfter, family + ' resumes from its active strategy');
fs.rmSync(dir, { recursive: true, force: true });

console.log('HPOE cross-domain transfer, replication and end-to-end robustness checks passed');
