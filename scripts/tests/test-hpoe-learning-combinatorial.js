#!/usr/bin/env node
'use strict';

// Combinatorial screening (positive and negative controls), compute-efficient
// search mechanics, and the end-to-end compounding runner in quick mode.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const C = require('../hpoe-learning/combinatorial');
const E = require('../hpoe-learning/efficient-search');
const scenarios = require('../hpoe-learning/scenarios');
const benchmark = require('../hpoe-learning/benchmark');
const { draw } = require('../hpoe-learning/common');

assert.equal(C.allCombinations().length, 3 * 2 * 2 * 2 * 3 * 2 * 2 * 2);
const spec = C.featureSpec();
assert.equal(spec.mains.length, 10);
assert.ok(spec.pairs.every(([i, j]) => spec.mains[i].key !== spec.mains[j].key), 'no same-decision interactions');

// Positive control: a planted synergy is detected; negative control: none is
// claimed when there is none.
const space = Object.entries(scenarios.FAMILIES.compounding.space);
const synthetic = (synergy) => Array.from({ length: 720 }, (_, i) => {
  const params = Object.fromEntries(space.map(([k, v]) => [k, v[Math.floor(draw('ctrl', i, k) * v.length)]]));
  const noise = (draw('ctrl', i, 'noise') - 0.5) * 6;
  return { domain: 'd' + (i % 6), params, measured: 5 + 2 * (params.prereq === 'plan') + synergy * (params.prereq === 'plan' && params.branching === 3) + noise };
});
const withSynergy = C.screen(synthetic(3), { resamples: 120 });
// Power: a planted synergy AT the claimed detectable size is found in most
// replicates (claimed at 80% power; #419 review).
const pilot = C.screen(synthetic(0), { resamples: 80 });
assert.ok(pilot.detectableInteractionMax >= pilot.detectableInteraction);
const detectable = pilot.interactions.find(x => x.pair.join() === 'prereq=plan,branching=3').detectable; // this pair's own claim
const synth = (synergy, rep) => Array.from({ length: 720 }, (_, i) => {
  const params = Object.fromEntries(space.map(([k, v]) => [k, v[Math.floor(draw('pow', rep, i, k) * v.length)]]));
  return { domain: 'd' + (i % 6), params, measured: 5 + 2 * (params.prereq === 'plan') + synergy * (params.prereq === 'plan' && params.branching === 3) + (draw('pow', rep, i, 'n') - 0.5) * 6 };
});
const hits = [0, 1, 2, 3, 4, 5].filter(rep => C.screen(synth(detectable, rep), { resamples: 80 }).interactions.some(x => x.pair.join() === 'prereq=plan,branching=3' && x.label === 'synergy')).length;
assert.ok(hits >= 3, 'synergy at the claimed detectable size found in ' + hits + '/6 replicates');
const found = withSynergy.interactions.filter(x => x.label !== 'none detected');
assert.deepEqual(found.map(x => x.pair), [['prereq=plan', 'branching=3']]);
assert.equal(found[0].label, 'synergy');
assert.ok(withSynergy.detectableInteraction > 0 && withSynergy.detectableInteraction < 3);
assert.equal(C.screen(synthetic(0), { resamples: 120 }).interactions.filter(x => x.label !== 'none detected').length, 0, 'no false synergies');
const mainPlan = withSynergy.mains.find(m => m.name === 'prereq=plan');
assert.ok(mainPlan.interval[0] > 0, 'main effect recovered');

// Ranking uses the fitted model over the full combination space.
assert.notEqual(C.nameFor({ ...scenarios.FAMILIES.compounding.baseline, prereq: 'plan' }, 'x'), C.nameFor({ ...scenarios.FAMILIES.compounding.baseline, prereq: 'plan-and-hold' }, 'x'), 'names do not collide');
const ranked = C.rankCombinations(withSynergy);
assert.equal(ranked.length, C.allCombinations().length);
assert.equal(ranked[0].params.prereq, 'plan');
assert.equal(ranked[0].params.branching, 3);

// Efficient search mechanics on a tiny subspace.
const combos = E.subspace({ prereq: 'ignore', discovery: 0, teamLimit: 4, learnerSlot: true, convergence: 'require-all', coverageInvestment: 0 });
assert.equal(combos.length, 6);
const domains = Object.keys(benchmark.DOMAINS).slice(0, 3);
const ref = E.reference(combos, { domains, seeds: [42000001], perDomain: 2 });
const cmp = E.compareWithReference(combos, ref, { domains, searchSeeds: [42000011], budget: 72 });
assert.deepEqual(cmp.methods.map(m => m.method), ['exhaustive', 'successive-halving', 'surrogate']);
assert.ok(typeof cmp.noiseThreshold === 'number');
for (const m of cmp.methods) {
  assert.ok(m.worlds <= 72 * 1.5, m.method + ' stays near the shared budget: ' + m.worlds);
  assert.ok(typeof m.withinNoise === 'boolean');
  assert.ok(m.regret >= 0 && m.worlds > 0 && m.plannerCalls > 0);
  assert.ok(combos.some(c => JSON.stringify(c) === JSON.stringify(m.chosen)));
}

// Sequential futility: a clearly harmful candidate stops early; a clearly
// helpful one runs to the end (no early stopping for benefit).
const seqDomains = Object.keys(benchmark.DOMAINS);
const harmful = E.sequentialFutility({ prereq: 'ignore', discovery: 0, teamLimit: 4, learnerSlot: false, branching: 1, convergence: 'opportunistic', propagation: 1 },
  scenarios.FAMILIES.compounding.baseline, { domains: seqDomains, seeds: [42000101, 42000102, 42000103], perBatchWorlds: 3 });
assert.equal(harmful.stopped, 'futility');
assert.ok(harmful.cost.worlds < 2 * seqDomains.length * 3 * 3);
const helpful = E.sequentialFutility({ ...scenarios.FAMILIES.compounding.baseline, prereq: 'plan' }, scenarios.FAMILIES.compounding.baseline,
  { domains: seqDomains, seeds: [42000101, 42000102, 42000103], perBatchWorlds: 3 });
assert.equal(helpful.stopped, null);
assert.equal(helpful.look, 3);

// End-to-end runner (quick smoke test) with persistent registry.
const { runCompoundingEvaluation, seedsFor } = require('../hpoe-compounding-evaluation');
const seen = new Set();
for (let run = 1; run <= 300; run++) for (const list of Object.values(seedsFor(run))) for (const s of list) { assert.ok(!seen.has(s)); seen.add(s); }
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hpoe-compounding-'));
const report = runCompoundingEvaluation({ stateDir: dir, quick: true });
assert.equal(report.evidence, 'synthetic-simulation');
assert.match(report.quickNote, /cannot be validated|nothing can be validated/);
assert.equal(report.allAdversarialRefused, true, JSON.stringify(report.adversarial));
assert.ok(report.measurement.validity.indicators.index.convergent > report.measurement.validity.indicators.activity.convergent);
assert.ok(report.screening.note.includes('does not mean none exist'));
assert.equal(report.registries.compounding.logIntact, true);
assert.equal(report.efficiency.smoke, true);
assert.equal(report.efficiency.replications[0].methods.length, 3, 'search comparison path runs in quick mode');
assert.ok(!report.validation?.activation?.activated, 'quick mode activates nothing');
assert.equal(runCompoundingEvaluation({ stateDir: dir, quick: true }).run, 2);
fs.rmSync(dir, { recursive: true, force: true });

console.log('HPOE combinatorial screening controls, efficient search and compounding runner checks passed');
