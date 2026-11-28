'use strict';

// Cross-domain transferable-pattern learning (synthetic only).
//
// Instead of tuning a matching rule per domain, estimate each strategy
// choice's effect separately in every domain and ask whether it TRANSFERS:
//  - random-effects meta-analysis across domains (DerSimonian–Laird), with a
//    Bonferroni-adjusted confidence interval;
//  - heterogeneity (Cochran's Q, I²) and sign agreement across domains;
//  - a prediction interval for a NEW domain, which decides transferability.
// A choice is adopted only if it is beneficial on average AND a new domain is
// unlikely to be harmed. Transfer is then tested where it matters: on domains
// held out of training, and on procedurally generated domains with unseen
// vocabularies. A naive per-domain few-shot learner is the comparison.

const scenarios = require('./scenarios');
const { defineScenarioStrategy, baselineFor } = require('./scenario-strategies');
const { evaluatePaired, GATES } = require('./paired-evaluation');
const { draw, zFor, round, digest } = require('./common');

// Exploration with a randomized choice per root, recorded with its domain.
function explore(family, { domains, seeds, worldsPerDomain, perturbation }) {
  const spec = scenarios.FAMILIES[family];
  const records = [];
  for (const seed of seeds) for (const domain of domains) {
    // Each randomized arm keeps its own load, as if that strategy ran alone,
    // so one arm's load cannot spill into another's results (review of #418).
    const loads = new Map();
    const shared = spec.pool ? spec.pool(domain, seed, scenarios.domainSpec(domain, perturbation)) : null;
    for (let i = 0; i < worldsPerDomain; i++) {
      const parameters = Object.fromEntries(Object.entries(spec.space).map(([k, values]) =>
        [k, values[Math.floor(draw('explore', family, domain, seed, i, k) * values.length)]]));
      const strategy = defineScenarioStrategy(family, 'explore', parameters);
      if (!loads.has(strategy.version)) loads.set(strategy.version, new Map());
      const m = spec.root(strategy, domain, seed, i, { perturbation, load: loads.get(strategy.version), shared });
      records.push({ domain, parameters, benefit: m.benefit, burden: m.burden, acceptances: m.acceptances });
    }
  }
  return records;
}

function stats(values) {
  const n = values.length;
  const mean = n ? values.reduce((s, v) => s + v, 0) / n : 0;
  const variance = n > 1 ? values.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1) : 0;
  return { n, mean, variance };
}

// Two-sided 95% Student t quantiles; the new-domain prediction interval uses
// k−2 degrees of freedom (Higgins et al. 2009), not z (review of #418).
const T95 = [null, 12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.160, 2.145, 2.131,
  2.120, 2.110, 2.101, 2.093, 2.086, 2.080, 2.074, 2.069, 2.064, 2.060, 2.056, 2.052, 2.048, 2.045, 2.042];
const t95 = df => df >= T95.length ? 1.96 : T95[df];
const MIN_DOMAINS = 5;

function metaAnalysis(perDomain, alpha) {
  const usable = perDomain.filter(d => d.n1 >= 5 && d.n0 >= 5);
  const k = usable.length;
  if (k < MIN_DOMAINS) return null;
  const v = usable.map(d => Math.max(d.variance, 1e-4));
  const w = v.map(x => 1 / x);
  const sw = w.reduce((s, x) => s + x, 0);
  const fixed = usable.reduce((s, d, i) => s + w[i] * d.difference, 0) / sw;
  const q = usable.reduce((s, d, i) => s + w[i] * (d.difference - fixed) ** 2, 0);
  const tau2 = Math.max(0, (q - (k - 1)) / (sw - w.reduce((s, x) => s + x * x, 0) / sw));
  const wr = v.map(x => 1 / (x + tau2));
  const swr = wr.reduce((s, x) => s + x, 0);
  const estimate = usable.reduce((s, d, i) => s + wr[i] * d.difference, 0) / swr;
  const se = Math.sqrt(1 / swr);
  const z = zFor(alpha);
  const pi = t95(k - 2) * Math.sqrt(tau2 + se * se);  // 95% prediction interval for a new domain
  return {
    domains: k, estimate, interval: [estimate - z * se, estimate + z * se], prediction: [estimate - pi, estimate + pi],
    tau2, q, i2: q > 0 ? Math.max(0, (q - (k - 1)) / q) : 0,
    signAgreement: usable.filter(d => Math.sign(d.difference) === Math.sign(estimate)).length / k
  };
}

const HARM_MARGIN = -0.05; // a new domain should not plausibly lose more than this per root
const BURDEN_MARGIN = GATES.burdenRateNonInferiority;

function effects(family, records, { alpha = 0.05 } = {}) {
  const spec = scenarios.FAMILIES[family];
  const comparisons = [];
  for (const [key, values] of Object.entries(spec.space)) for (const value of values) {
    if (value !== spec.baseline[key]) comparisons.push({ key, value, base: spec.baseline[key] });
  }
  const adjusted = alpha / Math.max(1, comparisons.length);
  return comparisons.map(({ key, value, base }) => {
    const domains = [...new Set(records.map(r => r.domain))].sort();
    const perDomain = domains.map(domain => {
      const x1 = stats(records.filter(r => r.domain === domain && r.parameters[key] === value).map(r => r.benefit));
      const x0 = stats(records.filter(r => r.domain === domain && r.parameters[key] === base).map(r => r.benefit));
      return { domain, n1: x1.n, n0: x0.n, difference: x1.mean - x0.mean, variance: (x1.n ? x1.variance / x1.n : 1) + (x0.n ? x0.variance / x0.n : 1) };
    });
    const meta = metaAnalysis(perDomain, adjusted);
    // Guardrail transfer: the unproductive-acceptance RATE must also be
    // unlikely to rise beyond the evaluation margin in a new domain.
    const burdenPerDomain = domains.map(domain => {
      const rate = rows => { const a = rows.reduce((s, r) => s + r.acceptances, 0), u = rows.reduce((s, r) => s + r.burden, 0); return { a, p: a ? u / a : 0 }; };
      const r1 = rate(records.filter(r => r.domain === domain && r.parameters[key] === value));
      const r0 = rate(records.filter(r => r.domain === domain && r.parameters[key] === base));
      return { domain, n1: r1.a, n0: r0.a, difference: r1.p - r0.p,
        variance: (r1.a ? Math.max(r1.p * (1 - r1.p), 0.01) / r1.a : 1) + (r0.a ? Math.max(r0.p * (1 - r0.p), 0.01) / r0.a : 1) };
    });
    const burdenMeta = metaAnalysis(burdenPerDomain, adjusted);
    // Absolute burden per root must also transfer: its new-domain upper bound
    // may exceed the allowance only by maxBurdenPerBenefit × the benefit.
    const absolutePerDomain = domains.map(domain => {
      const x1 = stats(records.filter(r => r.domain === domain && r.parameters[key] === value).map(r => r.burden));
      const x0 = stats(records.filter(r => r.domain === domain && r.parameters[key] === base).map(r => r.burden));
      return { domain, n1: x1.n, n0: x0.n, difference: x1.mean - x0.mean, variance: (x1.n ? x1.variance / x1.n : 1) + (x0.n ? x0.variance / x0.n : 1) };
    });
    const absoluteMeta = metaAnalysis(absolutePerDomain, adjusted);
    // Exchange rate allowed: the baseline arm's own burden per outcome.
    const baseRows = records.filter(r => r.parameters[key] === base);
    const baseBenefit = baseRows.reduce((t, r) => t + r.benefit, 0), baseBurden = baseRows.reduce((t, r) => t + r.burden, 0);
    const baselineRatio = baseBenefit ? baseBurden / baseBenefit : 0;
    const absoluteSafe = Boolean(absoluteMeta && meta && absoluteMeta.prediction[1] <= GATES.burdenAbsoluteAllowance + baselineRatio * Math.max(0, meta.prediction[0]));
    const burdenSafe = Boolean(burdenMeta && burdenMeta.prediction[1] <= BURDEN_MARGIN) && absoluteSafe;
    let label = 'inconclusive';
    if (meta) {
      if (meta.interval[0] > 0 && meta.prediction[0] > HARM_MARGIN) label = 'transferable-beneficial';
      else if (meta.interval[1] < 0 && meta.prediction[1] < -HARM_MARGIN) label = 'transferable-harmful';
      else if (meta.i2 >= 0.5 && (meta.interval[0] > 0 || meta.interval[1] < 0 || perDomain.some(d => Math.abs(d.difference) > 2 * Math.sqrt(d.variance)))) label = 'domain-specific';
    }
    return {
      key, value, baseline: base, label,
      estimate: meta && round(meta.estimate), interval: meta && meta.interval.map(x => round(x)), prediction: meta && meta.prediction.map(x => round(x)),
      i2: meta && round(meta.i2), signAgreement: meta && round(meta.signAgreement),
      burden: burdenMeta ? { estimate: round(burdenMeta.estimate), prediction: burdenMeta.prediction.map(x => round(x)),
        perRoot: absoluteMeta ? { estimate: round(absoluteMeta.estimate), prediction: absoluteMeta.prediction.map(x => round(x)) } : null, safe: burdenSafe } : { safe: false },
      perDomain: perDomain.map(d => ({ domain: d.domain, difference: round(d.difference), n: d.n1 + d.n0 }))
    };
  });
}

// Candidate built only from transferable-beneficial choices (main effects).
function learnTransferable(family, effectList) {
  const spec = scenarios.FAMILIES[family];
  const parameters = { ...spec.baseline };
  const rationale = [];
  for (const key of Object.keys(spec.space)) {
    // Adopt only choices that transfer on benefit AND on the burden guardrail.
    const best = effectList.filter(e => e.key === key && e.label === 'transferable-beneficial' && e.burden.safe).sort((a, b) => b.estimate - a.estimate)[0];
    if (best) { parameters[key] = best.value; rationale.push({ key, value: best.value, estimate: best.estimate, prediction: best.prediction, i2: best.i2, burdenPrediction: best.burden.prediction }); }
  }
  if (!rationale.length) return null;
  return { strategy: defineScenarioStrategy(family, 'transfer-' + family, parameters), rationale };
}

// Naive comparison: argmax of in-sample mean benefit per choice in one domain.
function learnLocal(family, records) {
  const spec = scenarios.FAMILIES[family];
  const parameters = {};
  for (const [key, values] of Object.entries(spec.space)) {
    const means = values.map(v => ({ v, s: stats(records.filter(r => r.parameters[key] === v).map(r => r.benefit)) }));
    parameters[key] = means.filter(m => m.s.n).sort((a, b) => b.s.mean - a.s.mean || String(a.v).localeCompare(String(b.v)))[0]?.v ?? spec.baseline[key];
  }
  return defineScenarioStrategy(family, 'local-' + family, parameters);
}

function summarizeEval(report) {
  return { verdict: report.verdict, benefit: report.pairedDifferences.benefit, harmful: report.verdict === 'reject' };
}

function leaveOneDomainOut(family, { domains, trainSeeds, evalSeeds, worldsPerDomain, evalWorlds, fewShotWorlds }) {
  const baseline = baselineFor(family);
  const gates = { ...GATES, minRoots: Math.min(GATES.minRoots, evalSeeds.length * evalWorlds) };
  return domains.map(heldOut => {
    const training = explore(family, { domains: domains.filter(d => d !== heldOut), seeds: trainSeeds, worldsPerDomain });
    const learned = learnTransferable(family, effects(family, training));
    const evalSuite = { domains: [heldOut], seeds: evalSeeds, worldsPerDomain: evalWorlds };
    const transfer = learned ? summarizeEval(evaluatePaired(family, learned.strategy, baseline, evalSuite, { gates, label: 'held-out-domain' }))
      : { verdict: 'no-change', benefit: { mean: 0, interval: [0, 0] }, harmful: false };
    const local = learnLocal(family, explore(family, { domains: [heldOut], seeds: trainSeeds, worldsPerDomain: fewShotWorlds }));
    const localEval = digest(local.parameters) === digest(baseline.parameters)
      ? { verdict: 'no-change', benefit: { mean: 0, interval: [0, 0] }, harmful: false }
      : summarizeEval(evaluatePaired(family, local, baseline, evalSuite, { gates, label: 'held-out-domain-local' }));
    return { heldOut, transferParameters: learned?.strategy.parameters || null, transfer, localParameters: local.parameters, local: localEval };
  });
}

function novelDomainTransfer(family, { domains, novel, trainSeeds, evalSeeds, worldsPerDomain, evalWorlds }) {
  const baseline = baselineFor(family);
  const learned = learnTransferable(family, effects(family, explore(family, { domains, seeds: trainSeeds, worldsPerDomain })));
  if (!learned) return { family, verdict: 'no-change' };
  const report = evaluatePaired(family, learned.strategy, baseline, { domains: novel, seeds: evalSeeds, worldsPerDomain: evalWorlds }, { label: 'novel-domains' });
  return { family, parameters: learned.strategy.parameters, ...summarizeEval(report), domains: report.domains };
}

// Cross-family principles: a principle is "supported" only if every linked
// strategy choice is transferable-beneficial in its own family.
const PRINCIPLES = [
  { id: 'resolve-verifiable-prerequisites-before-committing-people', links: [['prerequisite', 'prereqPolicy', 'plan-and-hold'], ['convergence', 'convergencePolicy', 'wait-then-opportunistic']] },
  { id: 'plan-explicit-intermediate-steps', links: [['prerequisite', 'prereqPolicy', 'plan']] },
  { id: 'gate-further-propagation-on-observed-success', links: [['repeated', 'generationPolicy', 'until-no-signal']] },
  { id: 'spread-confirmed-outcomes-moderately', links: [['branching', 'branchFactor', 2]] },
  { id: 'reach-aspirations-through-adjacent-capabilities', links: [['indirect-discovery', 'discoveryDepth', 1]] }
];

// Replication: a principle counts as supported only if it is supported in
// every independent exploration sample (guards against chance patterns).
function replicatedPrinciples(samples) {
  const statuses = samples.map(principleStatus);
  return PRINCIPLES.map((p, i) => {
    const each = statuses.map(s => s[i].status);
    const status = each.every(x => x === 'supported-across-domains') ? 'supported-and-replicated'
      : each.some(x => x === 'contradicted') ? 'contradicted'
      : each.some(x => x === 'supported-across-domains') ? 'not-replicated' : each[0];
    return { id: p.id, status, samples: each, linked: statuses.map(s => s[i].linked) };
  });
}

function principleStatus(effectsByFamily) {
  return PRINCIPLES.map(p => {
    const linked = p.links.map(([family, key, value]) => {
      const e = (effectsByFamily[family] || []).find(x => x.key === key && x.value === value);
      return { family, key, value, label: e?.label || 'not-evaluated', estimate: e?.estimate ?? null, prediction: e?.prediction ?? null, burdenSafe: e?.burden?.safe ?? false };
    });
    const status = linked.every(l => l.label === 'transferable-beneficial' && l.burdenSafe) ? 'supported-across-domains'
      : linked.every(l => l.label === 'transferable-beneficial') ? 'beneficial-but-burden-unproven'
      : linked.some(l => l.label === 'transferable-harmful') ? 'contradicted'
      : linked.some(l => l.label === 'domain-specific') ? 'domain-specific' : 'not-established';
    return { id: p.id, status, linked };
  });
}

module.exports = { explore, effects, metaAnalysis, learnTransferable, learnLocal, leaveOneDomainOut, novelDomainTransfer, principleStatus, replicatedPrinciples, PRINCIPLES, HARM_MARGIN, BURDEN_MARGIN, MIN_DOMAINS, t95 };
