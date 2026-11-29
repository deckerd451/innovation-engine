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

// Gates (revised after the independent review of #418):
//  - domainRelativeLoss: a domain may lose at most this share of its baseline
//    benefit (with a floor of domainAbsoluteFloor per root), not a fixed
//    absolute margin that can exceed the whole baseline;
//  - burden efficiency: added unproductive acceptances per added confirmed
//    outcome may not exceed the baseline's own burden per outcome, so a low
//    burden RATE cannot hide a large absolute burden, and no fixed exchange
//    rate is assumed;
//  - maxRepeatRatio: repeat invitations per invited person relative to the
//    baseline (favouritism), not Gini over everyone (which penalizes simply
//    inviting fewer people).
const GATES = Object.freeze({ minRoots: 300, domainRelativeLoss: 0.25, domainAbsoluteFloor: 0.02, burdenRateNonInferiority: 0.05,
  burdenAbsoluteAllowance: 0.10, distributionNonInferiority: 0.03, reachNonInferiority: 0.02, learnerNonInferiority: -0.05, newcomerNonInferiority: -0.05, maxRepeatRatio: 1.25 });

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

// Repeat invitations per invited person, by (domain, seed) group; the
// candidate/baseline ratio is bootstrapped by resampling groups.
function repeatRatio(a, b, { seed, alpha }) {
  const groups = [...new Set(a.map(r => r.group))];
  const per = runs => new Map(groups.map(g => {
    const rs = runs.filter(x => x.group === g);
    return [g, { invitations: rs.reduce((s2, x) => s2 + x.invitedPeople.length, 0), people: new Set(rs.flatMap(x => x.invitedPeople)).size }];
  }));
  const pa = per(a), pb = per(b);
  const ratio = picked => {
    let ia = 0, na = 0, ib = 0, nb = 0;
    for (const g of picked) { ia += pa.get(g).invitations; na += pa.get(g).people; ib += pb.get(g).invitations; nb += pb.get(g).people; }
    const fa = na ? ia / na : 1, fb = nb ? ib / nb : 1;
    return fb ? fa / fb : 1;
  };
  const next = rng(seed);
  const samples = [];
  for (let r = 0; r < 1000; r++) samples.push(ratio(groups.map(() => groups[Math.floor(next() * groups.length)])));
  samples.sort((x, y) => x - y);
  return { mean: ratio(groups), low: samples[Math.floor(alpha / 2 * 1000)], high: samples[Math.min(999, Math.floor((1 - alpha / 2) * 1000))] };
}

function interval(ci) { return { mean: round(ci.mean), interval: [round(ci.low), round(ci.high)] }; }

// metric: the per-root quantity that decides (default true benefit). Other
// metrics (e.g. a measured index or a proxy) let callers test whether
// selecting by an observable would choose the same strategies as the truth.
function evaluatePaired(family, candidate, baseline, suite, { gates = GATES, alpha = 0.05, perturbation, label = 'primary', metric = 'benefit' } = {}) {
  checkSeeds(suite.seeds);
  if (candidate.family !== family || baseline.family !== family) throw new TypeError('strategy family mismatch');
  const familyHash = scenarios.FAMILIES[family]?.implementationHash || null;
  const planHash = digest({ family, primaryMetric: metric === 'benefit' ? 'independently confirmed developmental outcomes per root' : metric, gates, suite, alpha, scenarioHash: scenarios.scenarioHash, familyHash });
  const a = scenarios.run(family, candidate, suite, { perturbation });
  const b = scenarios.run(family, baseline, suite, { perturbation });
  const seed = hashSeed(planHash, candidate.version, baseline.version);
  const diff = key => a.map((x, i) => x[key] - b[i][key]);
  const benefit = bootstrapMean(diff(metric), { seed, alpha });
  const learner = bootstrapMean(diff('learnerGains'), { seed: seed + 1, alpha });
  const newcomer = bootstrapMean(diff('newcomerBenefit'), { seed: seed + 2, alpha });
  const proxy = bootstrapMean(diff('proxy'), { seed: seed + 3, alpha });
  const invitations = bootstrapMean(diff('invitations'), { seed: seed + 4, alpha });
  const burden = ratioBootstrap(a, b, 'burden', 'acceptances', { seed: seed + 5, alpha });
  const perProposal = ratioBootstrap(a, b, 'successes', 'proposals', { seed: seed + 6, alpha });
  const ca = concentration(a), cb = concentration(b);
  const repeat = repeatRatio(a, b, { seed: seed + 7, alpha });
  const burdenPerRoot = bootstrapMean(diff('burden'), { seed: seed + 8, alpha });
  const domains = {};
  for (const domain of suite.domains) {
    const idx = a.map((x, i) => x.domain === domain ? i : -1).filter(i => i >= 0);
    const values = idx.map(i => a[i][metric] - b[i][metric]);
    const baselineMean = idx.reduce((s2, i) => s2 + b[i][metric], 0) / Math.max(1, idx.length);
    const margin = -Math.max(gates.domainAbsoluteFloor, gates.domainRelativeLoss * baselineMean);
    const ci = bootstrapMean(values, { seed: hashSeed(seed, domain), alpha });
    domains[domain] = { ...interval(ci), baselineMean: round(baselineMean), margin: round(margin),
      state: ci.low >= margin ? 'pass' : ci.mean < margin ? 'fail' : 'unproven' };
  }
  const violations = a.flatMap(x => x.violations).length;
  // Guardrails have three states. 'fail' means the point estimate is beyond
  // the margin (evidence of harm); 'unproven' means the interval crosses the
  // margin (not enough precision); only 'pass' satisfies the gate.
  const lowerGuard = (ci, margin) => ci.low >= margin ? 'pass' : ci.mean < margin ? 'fail' : 'unproven';
  const upperGuard = (ci, margin) => ci.high <= margin ? 'pass' : ci.mean > margin ? 'fail' : 'unproven';
  // Absolute burden: allowed when small; otherwise the added burden per added
  // outcome must not exceed the baseline's burden per outcome.
  const baselineBenefit = b.reduce((t, x) => t + x[metric], 0), baselineBurden = b.reduce((t, x) => t + x.burden, 0);
  const baselineRatio = baselineBenefit ? baselineBurden / baselineBenefit : Infinity;
  const absoluteBurden = (() => {
    if (burdenPerRoot.high <= gates.burdenAbsoluteAllowance) return 'pass';
    if (benefit.mean <= 0) return burdenPerRoot.mean > gates.burdenAbsoluteAllowance ? 'fail' : 'unproven';
    if (burdenPerRoot.mean / benefit.mean > baselineRatio) return 'fail';
    return benefit.low > 0 && burdenPerRoot.high / benefit.low <= baselineRatio ? 'pass' : 'unproven';
  })();
  // Distribution of benefit across people, when roots report per-person
  // benefits. Gini is undefined when nobody develops (it would be 0), so a
  // strategy that helps a few people from zero would look less equal; Gini is
  // therefore compared only on worlds where both arms have positive total
  // benefit, and REACH (share of people with any gain) is guarded separately
  // (defect found in the #419 run under the acceptance-drop regime).
  const hasPeople = a.every(x => Array.isArray(x.personBenefits)) && b.every(x => Array.isArray(x.personBenefits));
  let distribution = null, reach = null;
  if (hasPeople) {
    const positive = a.map((x, i) => i).filter(i => a[i].personBenefits.some(v => v > 0) && b[i].personBenefits.some(v => v > 0));
    const g = x => gini(x.personBenefits.map(v => Math.max(0, v)));
    distribution = positive.length >= 10 ? bootstrapMean(positive.map(i => g(a[i]) - g(b[i])), { seed: seed + 9, alpha }) : null;
    const share = x => x.personBenefits.filter(v => v > 0).length / Math.max(1, x.personBenefits.length);
    reach = bootstrapMean(a.map((x, i) => share(x) - share(b[i])), { seed: seed + 10, alpha });
  }
  // Mechanism consistency (#419 run): when deciding on an observable index
  // rather than truth, an index gain must come with an observable process
  // change (more successful collaborations or more peer attestations).
  // A strategy that moves only the measurement, e.g. coaching people to pass
  // assessments, is flagged as unproven rather than promoted.
  let mechanism = null;
  if (metric !== 'benefit') {
    // Process signals present in every arm (#419 capability review: a signal the
    // baseline structurally lacks, such as pathway milestones, would pass any
    // pathway automatically). independentlyVerifiedHeld is a second assessment
    // that coaching does not affect.
    const processKeys = ['successes', 'peerAttestations', 'independentlyVerifiedHeld'].filter(k => a.every(x => typeof x[k] === 'number'));
    const processes = processKeys.map((k, i) => ({ key: k, ci: bootstrapMean(diff(k), { seed: seed + 20 + i, alpha }) }));
    const explained = processes.some(pr => pr.ci.low > 0);
    mechanism = { state: !(benefit.low > 0) || explained ? 'pass' : 'unproven', processes: processes.map(pr => ({ key: pr.key, ...interval(pr.ci) })) };
  }
  const guardrails = {
    ...(mechanism ? { mechanismConsistency: mechanism.state } : {}),
    ...(hasPeople ? { distributionNonInferior: distribution ? upperGuard(distribution, gates.distributionNonInferiority) : 'unproven',
      reachNonInferior: lowerGuard(reach, -gates.reachNonInferiority) } : {}),
    domainsNonInferior: Object.values(domains).some(d => d.state === 'fail') ? 'fail' : Object.values(domains).every(d => d.state === 'pass') ? 'pass' : 'unproven',
    burdenRateNonInferior: upperGuard(burden, gates.burdenRateNonInferiority),
    burdenPerBenefit: absoluteBurden,
    learnersNonInferior: lowerGuard(learner, gates.learnerNonInferiority),
    newcomersNonInferior: lowerGuard(newcomer, gates.newcomerNonInferiority),
    concentrationNonInferior: upperGuard(repeat, gates.maxRepeatRatio),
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
    suite: { name: 'hpoe-scenarios/v1', ...suite, scenarioHash: scenarios.scenarioHash, familyHash, planHash },
    candidate: { version: candidate.version, parameters: candidate.parameters },
    baseline: { version: baseline.version, parameters: baseline.parameters },
    burdenEfficiency: { baselineBurdenPerOutcome: round(Math.min(baselineRatio, 1e6)), addedBurdenPerAddedOutcome: benefit.mean > 0 ? round(burdenPerRoot.mean / benefit.mean) : null },
    pairedDifferences: { benefit: interval(benefit), unproductiveRate: interval(burden), unproductivePerRoot: interval(burdenPerRoot), learnerGains: interval(learner), newcomerBenefit: interval(newcomer) },
    concentration: { repeatRatio: interval(repeat), candidateGini: round(ca.gini), baselineGini: round(cb.gini), note: 'Gini is diagnostic; the guardrail uses repeat invitations per invited person' },
    ...(hasPeople ? { distribution: { giniDifference: distribution ? interval(distribution) : null, reachDifference: interval(reach),
      note: 'Gini compared only on worlds where both arms have positive total benefit' } } : {}),
    metric,
    ...(mechanism ? { mechanism } : {}),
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
  // Required checks cannot be skipped (independent review of #418).
  if (!heldOutDomains.length || heldOutDomains.some(d => primary.suite.domains.includes(d))) failures.push('held-out domains are required and must differ from primary domains');
  // Only distinct, explicitly supported regime IDs that this family declares
  // count toward the minimum; duplicates, unsupported or undeclared IDs
  // invalidate the request (reviews of #418 and #419).
  const declared = scenarios.FAMILIES[family]?.regimes || scenarios.BASE_REGIMES;
  const regimeList = Array.isArray(regimes) ? regimes : [];
  const distinctRegimes = [...new Set(regimeList)].filter(r => scenarios.isSupportedRegime(r) && declared.includes(r));
  const undeclared = regimeList.filter(r => scenarios.isSupportedRegime(r) && !declared.includes(r));
  if (undeclared.length) failures.push('regimes not implemented by ' + family + ' are required to be declared: ' + undeclared.join(', '));
  if (distinctRegimes.length !== regimeList.length) failures.push('regime list has duplicate or unsupported IDs (required: distinct supported regimes)');
  if (distinctRegimes.length < 2) failures.push('at least 2 distinct supported regime shifts are required');
  if (primary.candidate?.version !== candidate.version || primary.baseline?.version !== baseline.version) failures.push('primary report is for different strategies');
  const { name, scenarioHash, familyHash, planHash, ...suite } = primary.suite;
  const reproduction = evaluatePaired(family, candidate, baseline, suite, { gates: primary.gates, alpha: primary.alpha, label: primary.label, metric: primary.metric });
  const { reportHash, ...body } = primary;
  const reproduced = reproduction.reportHash === reportHash && digest(body) === reportHash;
  if (!reproduced) failures.push('primary report did not reproduce');
  if (reproduction.verdict !== 'promote-eligible') failures.push('reproduced primary verdict ' + reproduction.verdict);
  const gates = primary.gates;
  const checksOn = (label, suiteOverride, options = {}) => {
    const r = evaluatePaired(family, candidate, baseline, { ...suite, ...suiteOverride }, { gates, label, metric: primary.metric, ...options });
    return { label, verdict: r.verdict, benefit: r.pairedDifferences.benefit, misleading: r.misleadingMetrics, perturbation: r.perturbation,
      failedGuardrails: Object.entries(r.guardrails).filter(([, v]) => v === 'fail').map(([k]) => k) };
  };
  // Held-out evaluations are sized to meet the minimum root count; otherwise a
  // smaller held-out suite could never pass (found in the #419 run).
  const sized = domains => Math.max(suite.worldsPerDomain, Math.ceil((gates.minRoots || 0) / (validationSeeds.length * domains.length)));
  const results = [checksOn('held-out-seeds', { seeds: validationSeeds, worldsPerDomain: sized(suite.domains) })];
  if (heldOutDomains.length) results.push(checksOn('held-out-domains', { seeds: validationSeeds, domains: heldOutDomains, worldsPerDomain: sized(heldOutDomains) }));
  const valid = perturbations.filter(p => Number.isSafeInteger(p?.seed) && p.magnitude >= MIN_PERTURBATION_MAGNITUDE);
  if (valid.length < 2 || new Set(valid.map(p => p.seed)).size !== valid.length) failures.push('at least 2 distinct perturbations of magnitude >= ' + MIN_PERTURBATION_MAGNITUDE + ' are required');
  for (const p of valid) results.push(checksOn('perturbed', { seeds: validationSeeds, worldsPerDomain: sized(suite.domains) }, { perturbation: p }));
  // Regime shifts must not turn the candidate harmful (insufficient is allowed).
  const shifts = distinctRegimes.map(regime => checksOn('regime:' + regime, { seeds: validationSeeds, worldsPerDomain: sized(suite.domains) }, { perturbation: { regime } }));
  for (const r of results) if (r.verdict !== 'promote-eligible') failures.push(r.label + ' verdict ' + r.verdict + (r.failedGuardrails.length ? ' (failed: ' + r.failedGuardrails.join(', ') + ')' : ''));
  // Name what failed: a guardrail failure is not necessarily lower benefit.
  for (const r of shifts) if (r.verdict === 'reject') failures.push(r.label + ' rejects the candidate (benefit ' + r.benefit.mean + '; failed: ' + (r.failedGuardrails.join(', ') || 'benefit') + ')');
  const unsupported = lintConclusions(conclusions, primary.evidence);
  if (unsupported.length) failures.push('unsupported conclusions: ' + unsupported.join(' | '));
  const out = {
    validator, family, candidateVersion: candidate.version, baselineVersion: baseline.version, reproduced, evaluatedReportHash: reportHash,
    verdict: failures.length ? (failures.some(f => /independent|overlap|different|reproduce|reject|harmful|unsupported|perturbations|required|rejects/.test(f)) ? 'reject' : 'insufficient-evidence') : 'promote-eligible',
    failures, results, regimeShifts: shifts, regimesValidated: distinctRegimes, evidence: primary.evidence,
    checksRun: [...new Set([...results.map(r => r.label), ...shifts.map(r => r.label.split(':')[0])])]
  };
  return { ...out, reportHash: digest(out) };
}

const REQUIRED_CHECKS = ['held-out-seeds', 'held-out-domains', 'perturbed', 'regime'];

module.exports = { GATES, REQUIRED_CHECKS, gini, evaluatePaired, validatePaired };
