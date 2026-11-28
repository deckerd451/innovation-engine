'use strict';

// Combinatorial strategy discovery on the multi-generation environment.
//
// 1. Screening: one exploratory world per randomly drawn combination of all
//    seven decisions; fit main effects plus every cross-decision pairwise
//    interaction, with domain fixed effects (ridge least squares) and a
//    world-level bootstrap. Bonferroni-adjusted intervals identify synergies
//    and conflicts.
// 2. Selection uses the OBSERVABLE developmental index (as real use would);
//    the simulator's truth is used only afterwards, as an oracle check that
//    real deployments would not have.
// 3. Confirmation: top predicted combinations and the best single-decision
//    changes are evaluated paired against the baseline on fresh seeds
//    (Bonferroni across candidates), then the best combination is compared
//    directly with the best single change: do combinations outperform
//    individual strategies?

const scenarios = require('./scenarios');
require('./population');
const { defineScenarioStrategy, baselineFor } = require('./scenario-strategies');
const { evaluatePaired } = require('./paired-evaluation');
const { draw, rng, round, zFor } = require('./common');

const FAMILY = 'compounding';

function spaceEntries(family = FAMILY) { return Object.entries(scenarios.FAMILIES[family].space); }
function baselineParams(family = FAMILY) { return scenarios.FAMILIES[family].baseline; }

function allCombinations(family = FAMILY) {
  let combos = [{}];
  for (const [key, values] of spaceEntries(family)) combos = combos.flatMap(c => values.map(v => ({ ...c, [key]: v })));
  return combos;
}

// Features: indicator per non-baseline value; interactions across decisions.
function featureSpec(family = FAMILY) {
  const base = baselineParams(family);
  const mains = [];
  for (const [key, values] of spaceEntries(family)) for (const value of values) if (value !== base[key]) mains.push({ key, value, name: key + '=' + value });
  const pairs = [];
  for (let i = 0; i < mains.length; i++) for (let j = i + 1; j < mains.length; j++) if (mains[i].key !== mains[j].key) pairs.push([i, j]);
  return { mains, pairs };
}

function featuresOf(params, spec, domain, domains) {
  const m = spec.mains.map(f => params[f.key] === f.value ? 1 : 0);
  return [1, ...domains.slice(1).map(d => d === domain ? 1 : 0), ...m, ...spec.pairs.map(([i, j]) => m[i] * m[j])];
}

function solve(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c] || 1e-12;
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / d; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((row, i) => row[n] / (row[i] || 1e-12));
}

function ridge(X, y, lambda = 1) {
  const p = X[0].length;
  const A = Array.from({ length: p }, () => new Array(p).fill(0));
  const b = new Array(p).fill(0);
  for (let i = 0; i < X.length; i++) for (let j = 0; j < p; j++) { b[j] += X[i][j] * y[i]; for (let k = 0; k < p; k++) A[j][k] += X[i][j] * X[i][k]; }
  for (let j = 1; j < p; j++) A[j][j] += lambda; // intercept unpenalized
  return solve(A, b);
}

function explore(suite, { perturbation, family = FAMILY } = {}) {
  const space = spaceEntries(family);
  const records = [];
  for (const seed of suite.seeds) for (const domain of suite.domains) for (let i = 0; i < suite.worldsPerDomain; i++) {
    const params = Object.fromEntries(space.map(([k, values]) => [k, values[Math.floor(draw('combo-explore', domain, seed, i, k) * values.length)]]));
    const strategy = defineScenarioStrategy(family, 'explore', params);
    const m = scenarios.FAMILIES[family].root(strategy, domain, seed, i, { perturbation });
    records.push({ family, domain, params, measured: m.measured, benefit: m.benefit, burden: m.burden, acceptances: m.acceptances, plannerCalls: m.planner.calls });
  }
  return records;
}

// Fit on a chosen outcome; bootstrap coefficient intervals over worlds.
// Inference uses (near-)unpenalized least squares: ridge shrinkage biases
// interaction estimates toward zero and overstates power (#419 power check).
function screen(records, { outcome = 'measured', resamples = 200, alpha = 0.05, seed = 11, lambda = 1e-3 } = {}) {
  const family = records[0]?.family || FAMILY;
  const spec = featureSpec(family);
  const domains = [...new Set(records.map(r => r.domain))].sort();
  const X = records.map(r => featuresOf(r.params, spec, r.domain, domains));
  const y = records.map(r => r[outcome]);
  const beta = ridge(X, y, lambda);
  const next = rng(seed);
  const boots = [];
  for (let b = 0; b < resamples; b++) {
    const idx = records.map(() => Math.floor(next() * records.length));
    boots.push(ridge(idx.map(i => X[i]), idx.map(i => y[i]), lambda));
  }
  const offset = 1 + domains.length - 1;
  const nTests = spec.mains.length + spec.pairs.length;
  const z = zFor(alpha / nTests);
  const ci = j => {
    const vals = boots.map(bt => bt[j]);
    const m = vals.reduce((t, v) => t + v, 0) / vals.length;
    const sd = Math.sqrt(vals.reduce((t, v) => t + (v - m) ** 2, 0) / (vals.length - 1));
    return [round(beta[j] - z * sd), round(beta[j] + z * sd)];
  };
  const mains = spec.mains.map((f, i) => ({ name: f.name, key: f.key, value: f.value, effect: round(beta[offset + i]), interval: ci(offset + i) }));
  const interactions = spec.pairs.map(([i, j], k) => {
    const idx = offset + spec.mains.length + k;
    const interval = ci(idx);
    // Per-interaction 80%-power detectable size: rarer cells (e.g. two
    // three-level decisions) have larger SEs than the median.
    const se = (interval[1] - interval[0]) / (2 * z);
    return { pair: [spec.mains[i].name, spec.mains[j].name], effect: round(beta[idx]), interval, detectable: round((z + 0.8416) * se),
      label: interval[0] > 0 ? 'synergy' : interval[1] < 0 ? 'conflict' : 'none detected' };
  });
  const predict = params => {
    // Average over domains so the prediction is not tied to one domain.
    return domains.reduce((t, d) => t + featuresOf(params, spec, d, domains).reduce((u, x, j) => u + x * beta[j], 0), 0) / domains.length;
  };
  // Power statement at 80% power (#419 review): (z_{α/2m} + z_{0.80}) × SE,
  // using the median bootstrap SE across interaction terms. A half-width
  // alone corresponds to roughly 50% power.
  const sizes = interactions.map(i => i.detectable).sort((a, b) => a - b);
  const detectableInteraction = sizes[Math.floor(sizes.length / 2)];
  const detectableInteractionMax = sizes[sizes.length - 1];
  return { family, outcome, records: records.length, parameters: beta.length, mains, interactions, predict, detectableInteraction, detectableInteractionMax };
}

function rankCombinations(model, { exclude = [] } = {}) {
  return allCombinations(model.family || FAMILY).map(params => ({ params, predicted: model.predict(params) }))
    .filter(c => !exclude.some(e => JSON.stringify(e) === JSON.stringify(c.params)))
    .sort((a, b) => b.predicted - a.predicted || JSON.stringify(a.params).localeCompare(JSON.stringify(b.params)));
}

function singleChanges(family = FAMILY) {
  const base = baselineParams(family);
  const out = [];
  for (const [key, values] of spaceEntries(family)) for (const value of values) if (value !== base[key]) out.push({ ...base, [key]: value });
  return out;
}

// Readable prefix plus a short digest of the full parameters, so names never
// collide (plan and plan-and-hold were both 'prerplan'; #419 review).
const nameFor = (params, prefix, family = FAMILY) => (prefix + '-' + Object.entries(params).filter(([k, v]) => v !== baselineParams(family)[k]).map(([k, v]) => k.slice(0, 3) + String(v).replace(/-and-/, '').slice(0, 6)).join('-'))
  .toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 33) + '-' + require('./common').digest(params).slice(0, 6);

// Confirmatory comparison: top-K combinations and best singles vs baseline.
function confirm(model, suite, { topCombos = 3, topSingles = 2, metric = 'measured', familyAlpha = 0.05 } = {}) {
  const family = model.family || FAMILY;
  const base = baselineFor(family);
  const singles = singleChanges(family).map(params => ({ params, predicted: model.predict(params) })).sort((a, b) => b.predicted - a.predicted).slice(0, topSingles);
  const multi = rankCombinations(model).filter(c => Object.entries(c.params).filter(([k, v]) => v !== baselineParams(family)[k]).length >= 2).slice(0, topCombos);
  const candidates = [...multi.map(c => ({ ...c, kind: 'combination' })), ...singles.map(c => ({ ...c, kind: 'single' }))];
  const alpha = familyAlpha / candidates.length;
  return candidates.map(c => {
    const strategy = defineScenarioStrategy(family, nameFor(c.params, c.kind === 'single' ? 'single' : 'combo', family), c.params);
    const report = evaluatePaired(family, strategy, base, suite, { alpha, metric, label: 'confirm-' + c.kind });
    return { kind: c.kind, strategy, params: c.params, predicted: round(c.predicted), report };
  });
}

// Does the best confirmed combination beat the best confirmed single change?
// The winners are chosen on the confirmation seeds, so the head-to-head test
// must use FRESH seeds, and the conclusion follows the verdict, not the
// interval alone (#419 review).
function combinationVsSingle(confirmed, freshSuite, { metric = 'measured' } = {}) {
  const bestOf = kind => confirmed.filter(c => c.kind === kind).sort((a, b) => b.report.pairedDifferences.benefit.mean - a.report.pairedDifferences.benefit.mean)[0];
  const combo = bestOf('combination'), single = bestOf('single');
  if (!combo || !single) return null;
  if (freshSuite.seeds.some(seed => combo.report.suite.seeds.includes(seed))) throw new Error('combination-vs-single requires seeds not used for selection');
  const head = evaluatePaired(combo.strategy.family, combo.strategy, { ...single.strategy }, freshSuite, { metric, label: 'combination-vs-single' });
  const conclusion = head.verdict === 'promote-eligible' ? 'combination outperforms best single change, with all guardrails passing'
    : head.pairedDifferences.benefit.interval[1] < 0 ? 'best single change outperforms combination'
    : head.pairedDifferences.benefit.interval[0] > 0 ? 'combination has higher index but fails or has unproven guardrails (' + Object.entries(head.guardrails).filter(([, v]) => v !== 'pass').map(([k, v]) => k + ':' + v).join(', ') + ')'
    : 'no detectable difference';
  return { combination: combo.params, single: single.params, seeds: freshSuite.seeds, difference: head.pairedDifferences.benefit, verdict: head.verdict, guardrails: head.guardrails, conclusion };
}

// Robust discovery: screen separately under nominal conditions and each
// changed assumption (regime), then rank combinations by their WORST-CASE
// predicted improvement over the baseline across those conditions. This
// targets strategies that stay beneficial when assumptions shift, instead of
// the nominal optimum that validation may reject under a regime shift.
function robustScreen(suite, regimes, { outcome = 'measured', resamples = 120 } = {}) {
  const conditions = [{ name: 'nominal', perturbation: undefined }, ...regimes.map(regime => ({ name: regime, perturbation: { regime } }))];
  const models = conditions.map(c => ({ name: c.name, model: screen(explore(suite, { perturbation: c.perturbation }), { outcome, resamples }) }));
  const base = baselineParams();
  const ranked = allCombinations().map(params => {
    const gains = models.map(({ name, model }) => ({ name, gain: model.predict(params) - model.predict(base) }));
    const worst = gains.reduce((m, g) => g.gain < m.gain ? g : m);
    return { params, worstGain: worst.gain, worstCondition: worst.name, gains };
  }).sort((a, b) => b.worstGain - a.worstGain || JSON.stringify(a.params).localeCompare(JSON.stringify(b.params)));
  return { conditions: conditions.map(c => c.name), ranked, models: models.map(({ name, model }) => ({ name, mains: model.mains, detectableInteraction: model.detectableInteraction })) };
}

module.exports = { robustScreen, FAMILY, allCombinations, featureSpec, explore, screen, rankCombinations, singleChanges, confirm, combinationVsSingle, ridge, nameFor };
