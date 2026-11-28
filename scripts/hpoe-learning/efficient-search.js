'use strict';

// Compute-efficient strategy search (local, deterministic, no external or
// paid inference). Compares three ways of finding a good combination:
//   exhaustive         every combination at a fixed budget;
//   successive halving evaluate all cheaply, keep the top third, triple the
//                      budget, repeat (paired worlds within each round);
//   surrogate          one exploratory world per random combination, a ridge
//                      model with interactions, then confirm the top few.
// Cost is counted in simulated worlds and planner calls; quality as regret
// against a separate reference evaluation (held-out seeds) of every
// combination. Selection uses the observable index; the reference reports
// both the index and the simulator's truth.

const scenarios = require('./scenarios');
require('./population');
const { defineScenarioStrategy } = require('./scenario-strategies');
const { ridge } = require('./combinatorial');
const { draw, round } = require('./common');

const FAMILY = 'compounding';

function subspace(fixed) {
  let combos = [{}];
  for (const [key, values] of Object.entries(scenarios.FAMILIES[FAMILY].space)) {
    const vals = key in fixed ? [fixed[key]] : values;
    combos = combos.flatMap(c => vals.map(v => ({ ...c, [key]: v })));
  }
  return combos;
}

function makeCounter() { return { worlds: 0, plannerCalls: 0, ms: 0 }; }

function evaluateCombo(params, worlds, counter) {
  const strategy = defineScenarioStrategy(FAMILY, 'search', params);
  let measured = 0, benefit = 0, benefitSq = 0;
  const start = Date.now();
  for (const [domain, seed, index] of worlds) {
    const m = scenarios.FAMILIES[FAMILY].root(strategy, domain, seed, index, {});
    measured += m.measured; benefit += m.benefit; benefitSq += m.benefit * m.benefit;
    counter.worlds++; counter.plannerCalls += m.planner.calls;
  }
  counter.ms += Date.now() - start;
  const n = worlds.length, mean = benefit / n;
  return { measured: measured / n, benefit: mean, se: Math.sqrt(Math.max(0, benefitSq / n - mean * mean) / Math.max(1, n - 1)) };
}

const worldList = (domains, seeds, perDomain, offset = 0) => {
  const out = [];
  for (const seed of seeds) for (const domain of domains) for (let i = 0; i < perDomain; i++) out.push([domain, seed, offset + i]);
  return out;
};
const keyOf = p => JSON.stringify(p);

function reference(combos, { domains, seeds, perDomain }) {
  const counter = makeCounter();
  const worlds = worldList(domains, seeds, perDomain);
  const table = new Map(combos.map(p => [keyOf(p), evaluateCombo(p, worlds, counter)]));
  const best = Math.max(...[...table.values()].map(v => v.benefit));
  const ranked = [...table.entries()].sort((a, b) => b[1].benefit - a[1].benefit);
  const median = ranked[Math.floor(ranked.length / 2)][1].benefit;
  const typicalSe = ranked.map(([, v]) => v.se).sort((a, b) => a - b)[Math.floor(ranked.length / 2)];
  return { table, bestTruth: best, top3: new Set(ranked.slice(0, 3).map(([k]) => k)), cost: counter, typicalSe: round(typicalSe),
    spread: { best: round(best), median: round(median), worst: round(ranked[ranked.length - 1][1].benefit) } };
}

function exhaustive(combos, { domains, seeds, perDomain }) {
  const counter = makeCounter();
  const worlds = worldList(domains, seeds, perDomain);
  const scored = combos.map(p => ({ p, s: evaluateCombo(p, worlds, counter).measured })).sort((a, b) => b.s - a.s);
  return { chosen: scored[0].p, cost: counter };
}

function successiveHalving(combos, { domains, seeds, startPerDomain = 1, eta = 3 }) {
  const counter = makeCounter();
  let alive = [...combos];
  let perDomain = startPerDomain;
  let offset = 0;
  while (alive.length > 1) {
    const worlds = worldList(domains, seeds, perDomain, offset);
    const scored = alive.map(p => ({ p, s: evaluateCombo(p, worlds, counter).measured })).sort((a, b) => b.s - a.s);
    alive = scored.slice(0, Math.max(1, Math.ceil(alive.length / eta))).map(x => x.p);
    offset += perDomain;
    perDomain *= eta;
  }
  return { chosen: alive[0], cost: counter };
}

function surrogate(combos, { domains, seeds, explorePerDomain, confirmTop = 3, confirmPerDomain }) {
  const counter = makeCounter();
  const varying = Object.keys(combos[0]).filter(k => new Set(combos.map(c => c[k])).size > 1);
  const values = Object.fromEntries(varying.map(k => [k, [...new Set(combos.map(c => c[k]))]]));
  const fixed = Object.fromEntries(Object.keys(combos[0]).filter(k => !varying.includes(k)).map(k => [k, combos[0][k]]));
  const feats = [];
  for (const k of varying) for (const v of values[k].slice(1)) feats.push([k, v]);
  const featurize = p => { const m = feats.map(([k, v]) => p[k] === v ? 1 : 0); const x = [1, ...m]; for (let i = 0; i < m.length; i++) for (let j = i + 1; j < m.length; j++) if (feats[i][0] !== feats[j][0]) x.push(m[i] * m[j]); return x; };
  const X = [], y = [];
  for (const [domain, seed, index] of worldList(domains, seeds, explorePerDomain, 1000)) {
    const p = { ...fixed, ...Object.fromEntries(varying.map(k => [k, values[k][Math.floor(draw('surrogate', domain, seed, index, k) * values[k].length)]])) };
    X.push(featurize(p)); y.push(evaluateCombo(p, [[domain, seed, index]], counter).measured);
  }
  const beta = ridge(X, y);
  const predicted = combos.map(p => ({ p, s: featurize(p).reduce((t, x, j) => t + x * beta[j], 0) })).sort((a, b) => b.s - a.s).slice(0, confirmTop);
  const worlds = worldList(domains, seeds, confirmPerDomain, 2000);
  const confirmed = predicted.map(({ p }) => ({ p, s: evaluateCombo(p, worlds, counter).measured })).sort((a, b) => b.s - a.s);
  return { chosen: confirmed[0].p, cost: counter };
}

// Regret is also expressed relative to the best–median spread, so that small
// absolute differences between near-equivalent combinations are not overread.
// Methods get EQUAL world budgets (#419 review), and regret is judged against
// the reference's own noise: differences under 2 reference SEs are "within
// noise". The reference uses separate seeds from all searches.
function compareWithReference(combos, ref, { domains, searchSeeds, budget }) {
  const perCombo = Math.max(1, Math.floor(budget / (combos.length * domains.length * searchSeeds.length)));
  const range = Math.max(1e-9, ref.spread.best - ref.spread.median);
  const noise = 2 * ref.typicalSe;
  const score = (name, result) => {
    const truth = ref.table.get(keyOf(result.chosen)).benefit;
    const regret = ref.bestTruth - truth;
    return { method: name, chosen: result.chosen, referenceTruth: round(truth), regret: round(regret), regretShareOfSpread: round(regret / range),
      withinNoise: regret <= noise, inReferenceTop3: ref.top3.has(keyOf(result.chosen)), worlds: result.cost.worlds, plannerCalls: result.cost.plannerCalls, ms: result.cost.ms };
  };
  const confirmPerDomain = 3;
  const confirmWorlds = 3 * confirmPerDomain * domains.length * searchSeeds.length;
  return { searchSeeds, budget, noiseThreshold: round(noise), methods: [
    score('exhaustive', exhaustive(combos, { domains, seeds: searchSeeds, perDomain: perCombo })),
    score('successive-halving', successiveHalvingBudget(combos, { domains, seeds: searchSeeds, budget })),
    score('surrogate', surrogate(combos, { domains, seeds: searchSeeds, explorePerDomain: Math.max(1, Math.floor((budget - confirmWorlds) / (domains.length * searchSeeds.length))), confirmPerDomain }))
  ] };
}

// Successive halving under a fixed total budget: equal budget per round.
function successiveHalvingBudget(combos, { domains, seeds, budget, eta = 3 }) {
  const counter = makeCounter();
  const rounds = Math.max(1, Math.ceil(Math.log(combos.length) / Math.log(eta)));
  let alive = [...combos];
  let offset = 0;
  for (let r = 0; r < rounds && alive.length > 1; r++) {
    const perDomain = Math.max(1, Math.floor(budget / rounds / (alive.length * domains.length * seeds.length)));
    const worlds = worldList(domains, seeds, perDomain, offset);
    const scored = alive.map(p => ({ p, s: evaluateCombo(p, worlds, counter).measured })).sort((a, b) => b.s - a.s);
    alive = scored.slice(0, Math.max(1, Math.ceil(alive.length / eta))).map(x => x.p);
    offset += perDomain;
  }
  return { chosen: alive[0], cost: counter };
}

function compare(combos, { domains, searchSeeds, referenceSeeds, referencePerDomain = 5, exhaustivePerDomain = 2, explorePerDomain, confirmPerDomain = 3 }) {
  const ref = reference(combos, { domains, seeds: referenceSeeds, perDomain: referencePerDomain });
  const score = (name, result) => {
    const truth = ref.table.get(keyOf(result.chosen)).benefit;
    return { method: name, chosen: result.chosen, referenceTruth: round(truth), regret: round(ref.bestTruth - truth), inReferenceTop3: ref.top3.has(keyOf(result.chosen)),
      worlds: result.cost.worlds, plannerCalls: result.cost.plannerCalls, ms: result.cost.ms };
  };
  return {
    combinations: combos.length, referenceBestTruth: round(ref.bestTruth), referenceCost: ref.cost,
    methods: [
      score('exhaustive', exhaustive(combos, { domains, seeds: searchSeeds, perDomain: exhaustivePerDomain })),
      score('successive-halving', successiveHalving(combos, { domains, seeds: searchSeeds })),
      score('surrogate', surrogate(combos, { domains, seeds: searchSeeds, explorePerDomain: explorePerDomain || Math.ceil(combos.length / 2), confirmPerDomain }))
    ],
    note: 'All computation is local and deterministic; no external or paid inference is used.'
  };
}

// Sequential confirmation with FUTILITY stopping only. Paired batches (one
// seed per batch) are added until the maximum; after each look, a candidate
// whose upper bound on the paired index difference falls below zero (with an
// O'Brien–Fleming-style boundary: wider early) stops. It never stops early for
// benefit: promotion still requires the full paired evaluation, so early
// stopping can only save compute on candidates that would not be promoted.
function sequentialFutility(candidateParams, baselineParams, { domains, seeds, perBatchWorlds = 4, metric = 'measured', alpha = 0.05 }) {
  const counter = makeCounter();
  const cand = defineScenarioStrategy(FAMILY, 'seq-candidate', candidateParams);
  const base = defineScenarioStrategy(FAMILY, 'seq-baseline', baselineParams);
  const diffs = [];
  const K = seeds.length;
  const zFinal = 1.96;
  for (let k = 0; k < K; k++) {
    const suite = { domains, seeds: [seeds[k]], worldsPerDomain: perBatchWorlds };
    const start = Date.now();
    const a = scenarios.run(FAMILY, cand, suite), b = scenarios.run(FAMILY, base, suite);
    counter.ms += Date.now() - start;
    counter.worlds += a.length + b.length;
    counter.plannerCalls += a.reduce((t, x) => t + x.planner.calls, 0) + b.reduce((t, x) => t + x.planner.calls, 0);
    a.forEach((x, i) => diffs.push(x[metric] - b[i][metric]));
    const n = diffs.length, m = diffs.reduce((t, v) => t + v, 0) / n;
    const sd = Math.sqrt(diffs.reduce((t, v) => t + (v - m) ** 2, 0) / Math.max(1, n - 1));
    const boundary = zFinal * Math.sqrt(K / (k + 1));
    const upper = m + boundary * sd / Math.sqrt(n);
    if (k < K - 1 && upper < 0) return { stopped: 'futility', look: k + 1, looks: K, mean: round(m), upper: round(upper), cost: counter };
  }
  const n = diffs.length, m = diffs.reduce((t, v) => t + v, 0) / n;
  return { stopped: null, look: K, looks: K, mean: round(m), cost: counter };
}

module.exports = { successiveHalvingBudget, sequentialFutility, subspace, compare, compareWithReference, reference, exhaustive, successiveHalving, surrogate };
