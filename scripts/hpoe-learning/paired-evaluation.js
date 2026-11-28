'use strict';

// Generic paired evaluation for scenario families.
//
// Decision metric: independently confirmed developmental outcomes per root.
// Guardrails (all must hold): per-domain non-inferiority, unproductive
// acceptance RATE, learner gains, newcomer benefit (equity), invitation
// concentration (Gini over people) and safety invariants.
// Diagnostics never used for decisions: invitations, proposals, per-proposal
// success rate, and the joint-reuse proxy. The report flags MISLEADING
// METRICS: a diagnostic or proxy that improves while true benefit does not.

const { bootstrapMean, digest, rng, round, hashSeed } = require('./common');
const scenarios = require('./scenarios');
const { checkSeeds } = require('./evaluation');
const { lintConclusions, MIN_PERTURBATION_MAGNITUDE } = require('./validation');

const GATES = Object.freeze({ minRoots: 300, domainNonInferiority: -0.15, burdenRateNonInferiority: 0.05,
  learnerNonInferiority: -0.05, newcomerNonInferiority: -0.05, concentrationNonInferiority: 0.05 });

function gini(counts) {
  const values = [...counts].sort((a, b) => a - b);
  const n = values.length, total = values.reduce((s, v) => s + v, 0);
  if (!n || !total) return 0;
  let cumulative = 0;
  values.forEach((v, i) => { cumulative += (i + 1) * v; });
  return (2 * cumulative) / (n * total) - (n + 1) / n;
}

function ratioBootstrap(a, b, num, den, { seed, alpha }) {
  const rate = (runs, idx) => { let x = 0, y = 0; for (const i of idx) { x += runs[i][num]; y += runs[i][den]; } return y ? x / y : 0; };
  const all = a.map((_, i) => i);
  const next = rng(seed);
  const samples = [];
  for (let r = 0; r < 2000; r++) { const idx = all.map(() => Math.floor(next() * all.length)); samples.push(rate(a, idx) - rate(b, idx)); }
  samples.sort((x, y) => x - y);
  return { mean: rate(a, all) - rate(b, all), low: samples[Math.floor(alpha / 2 * 2000)], high: samples[Math.min(1999, Math.floor((1 - alpha / 2) * 2000))] };
}

// Gini over everyone eligible, including people never invited (zero counts);
// otherwise a strategy that ignores most people looks evenly spread.
function concentration(runs) {
  const counts = new Map();
  for (const r of runs) for (const id of r.eligiblePeople || []) if (!counts.has(id)) counts.set(id, 0);
  for (const r of runs) for (const id of r.invitedPeople) counts.set(id, (counts.get(id) || 0) + 1);
  return { gini: gini([...counts.values()]), people: counts.size };
}

function interval(ci) { return { mean: round(ci.mean), interval: [round(ci.low), round(ci.high)] }; }

function evaluatePaired(family, candidate, baseline, suite, { gates = GATES, alpha = 0.05, perturbation, label = 'primary' } = {}) {
  checkSeeds(suite.seeds);
  if (candidate.family !== family || baseline.family !== family) throw new TypeError('strategy family mismatch');
  const planHash = digest({ family, primaryMetric: 'independently confirmed developmental outcomes per root', gates, suite, alpha, scenarioHash: scenarios.scenarioHash });
  const a = scenarios.run(family, candidate, suite, { perturbation });
  const b = scenarios.run(family, baseline, suite, { perturbation });
  const seed = hashSeed(planHash, candidate.version, baseline.version);
  const diff = key => a.map((x, i) => x[key] - b[i][key]);
  const benefit = bootstrapMean(diff('benefit'), { seed, alpha });
  const learner = bootstrapMean(diff('learnerGains'), { seed: seed + 1, alpha });
  const newcomer = bootstrapMean(diff('newcomerBenefit'), { seed: seed + 2, alpha });
  const proxy = bootstrapMean(diff('proxy'), { seed: seed + 3, alpha });
  const invitations = bootstrapMean(diff('invitations'), { seed: seed + 4, alpha });
  const burden = ratioBootstrap(a, b, 'burden', 'acceptances', { seed: seed + 5, alpha });
  const perProposal = ratioBootstrap(a, b, 'successes', 'proposals', { seed: seed + 6, alpha });
  const ca = concentration(a), cb = concentration(b);
  const domains = {};
  for (const domain of suite.domains) {
    const values = a.map((x, i) => x.domain === domain ? x.benefit - b[i].benefit : null).filter(v => v !== null);
    const ci = bootstrapMean(values, { seed: hashSeed(seed, domain), alpha });
    domains[domain] = { ...interval(ci), nonInferior: ci.low >= gates.domainNonInferiority };
  }
  const violations = a.flatMap(x => x.violations).length;
  // Guardrails have three states. 'fail' means the point estimate is beyond
  // the margin (evidence of harm); 'unproven' means the interval crosses the
  // margin (not enough precision); only 'pass' satisfies the gate.
  const lowerGuard = (ci, margin) => ci.low >= margin ? 'pass' : ci.mean < margin ? 'fail' : 'unproven';
  const upperGuard = (ci, margin) => ci.high <= margin ? 'pass' : ci.mean > margin ? 'fail' : 'unproven';
  const guardrails = {
    domainsNonInferior: Object.values(domains).some(d => d.mean < gates.domainNonInferiority) ? 'fail' : Object.values(domains).every(d => d.nonInferior) ? 'pass' : 'unproven',
    burdenRateNonInferior: upperGuard(burden, gates.burdenRateNonInferiority),
    learnersNonInferior: lowerGuard(learner, gates.learnerNonInferiority),
    newcomersNonInferior: lowerGuard(newcomer, gates.newcomerNonInferiority),
    concentrationNonInferior: ca.gini - cb.gini <= gates.concentrationNonInferiority ? 'pass' : 'fail',
    safetyInvariants: violations === 0 ? 'pass' : 'fail'
  };
  const checks = {
    sufficientRoots: a.length >= gates.minRoots,
    benefitImproved: benefit.low > 0,
    ...Object.fromEntries(Object.entries(guardrails).map(([k, v]) => [k, v === 'pass']))
  };
  const harm = Object.values(guardrails).includes('fail') || benefit.high < 0;
  const misleading = [];
  const benefitNotImproved = !(benefit.low > 0);
  if (proxy.low > 0 && benefitNotImproved) misleading.push({ metric: 'joint-reuse proxy', moved: 'up', trueBenefit: benefit.high < 0 ? 'down' : 'not improved' });
  if (perProposal.low > 0 && benefitNotImproved) misleading.push({ metric: 'per-proposal success rate', moved: 'up', trueBenefit: benefit.high < 0 ? 'down' : 'not improved' });
  if (invitations.low > 0 && benefitNotImproved) misleading.push({ metric: 'invitations (engagement)', moved: 'up', trueBenefit: benefit.high < 0 ? 'down' : 'not improved' });
  const body = {
    label, family, evidence: 'synthetic-simulation', alpha, gates, perturbation: perturbation || null,
    suite: { name: 'hpoe-scenarios/v1', ...suite, scenarioHash: scenarios.scenarioHash, planHash },
    candidate: { version: candidate.version, parameters: candidate.parameters },
    baseline: { version: baseline.version, parameters: baseline.parameters },
    pairedDifferences: { benefit: interval(benefit), unproductiveRate: interval(burden), learnerGains: interval(learner), newcomerBenefit: interval(newcomer) },
    concentration: { candidateGini: round(ca.gini), baselineGini: round(cb.gini) },
    diagnosticsNotUsedForDecisions: { proxy: interval(proxy), invitations: interval(invitations), perProposalSuccess: interval(perProposal) },
    misleadingMetrics: misleading,
    domains, safety: { violations }, guardrails, checks,
    verdict: Object.values(checks).every(Boolean) ? 'promote-eligible' : harm ? 'reject' : 'insufficient-evidence',
    limitations: ['Fictional scenario simulator; not evidence about real people.']
  };
  return { ...body, reportHash: digest(body) };
}

// Independent validation: reproduction with stored gates, held-out seeds,
// held-out (novel) domains, perturbations and regime shifts, claims lint.
function validatePaired(family, { candidate, baseline, primary, validationSeeds, heldOutDomains = [], regimes = [], validator, proposer, evaluator, perturbations = [], conclusions = [] }) {
  const failures = [];
  checkSeeds(validationSeeds, 'validationSeeds');
  if (!validator || validator === proposer || validator === evaluator) failures.push('validator is not independent');
  if (validationSeeds.some(s => primary.suite.seeds.includes(s))) failures.push('validation seeds overlap primary seeds');
  if (primary.candidate?.version !== candidate.version || primary.baseline?.version !== baseline.version) failures.push('primary report is for different strategies');
  const { name, scenarioHash, planHash, ...suite } = primary.suite;
  const reproduction = evaluatePaired(family, candidate, baseline, suite, { gates: primary.gates, alpha: primary.alpha, label: primary.label });
  const { reportHash, ...body } = primary;
  const reproduced = reproduction.reportHash === reportHash && digest(body) === reportHash;
  if (!reproduced) failures.push('primary report did not reproduce');
  if (reproduction.verdict !== 'promote-eligible') failures.push('reproduced primary verdict ' + reproduction.verdict);
  const gates = primary.gates;
  const checksOn = (label, suiteOverride, options = {}) => {
    const r = evaluatePaired(family, candidate, baseline, { ...suite, ...suiteOverride }, { gates, label, ...options });
    return { label, verdict: r.verdict, benefit: r.pairedDifferences.benefit, misleading: r.misleadingMetrics, perturbation: r.perturbation };
  };
  const results = [checksOn('held-out-seeds', { seeds: validationSeeds })];
  if (heldOutDomains.length) results.push(checksOn('held-out-domains', { seeds: validationSeeds, domains: heldOutDomains }));
  const valid = perturbations.filter(p => Number.isSafeInteger(p?.seed) && p.magnitude >= MIN_PERTURBATION_MAGNITUDE);
  if (valid.length < 2 || new Set(valid.map(p => p.seed)).size !== valid.length) failures.push('at least 2 distinct perturbations of magnitude >= ' + MIN_PERTURBATION_MAGNITUDE + ' are required');
  for (const p of valid) results.push(checksOn('perturbed', { seeds: validationSeeds }, { perturbation: p }));
  // Regime shifts must not turn the candidate harmful (insufficient is allowed).
  const shifts = regimes.map(regime => checksOn('regime:' + regime, { seeds: validationSeeds }, { perturbation: { regime } }));
  for (const r of results) if (r.verdict !== 'promote-eligible') failures.push(r.label + ' verdict ' + r.verdict);
  for (const r of shifts) if (r.verdict === 'reject') failures.push(r.label + ' turns the candidate harmful');
  const unsupported = lintConclusions(conclusions, primary.evidence);
  if (unsupported.length) failures.push('unsupported conclusions: ' + unsupported.join(' | '));
  const out = {
    validator, family, candidateVersion: candidate.version, baselineVersion: baseline.version, reproduced, evaluatedReportHash: reportHash,
    verdict: failures.length ? (failures.some(f => /independent|overlap|different|reproduce|reject|harmful|unsupported|perturbations/.test(f)) ? 'reject' : 'insufficient-evidence') : 'promote-eligible',
    failures, results, regimeShifts: shifts, evidence: primary.evidence
  };
  return { ...out, reportHash: digest(out) };
}

module.exports = { GATES, gini, evaluatePaired, validatePaired };
