'use strict';

// Propagation strategy family and two-generation compounding benchmark.
//
// Generation 1: a source objective is composed with the active composition
// strategy. If it succeeds, the pair may produce a confirmed asset, may
// jointly report reusing it, and may (voluntarily) authorize it for reuse.
// Generation 2: a propagation strategy decides whether to plan a distinct
// follow-on collaboration that reuses the authorized asset.
//
// Hidden ground truth: an asset is genuinely useful with an unobserved
// probability. Joint reuse is more likely when it is useful, so it is an
// informative but imperfect signal. A follow-on built on a useless asset
// still lacks the resource, which wastes participants' effort.
//
// Consent invariants are not parameters: no follow-on without source
// authorization, and reuse benefits only participants who accepted the
// follow-on invitation. The decision metric is total independently confirmed
// developmental outcomes across both generations; guardrails cover the
// unproductive-acceptance rate, learner gains, every domain and safety.

const benchmark = require('./benchmark');
const strategies = require('./strategies');
const { draw, digest, bootstrapMean, rng, round, hashSeed } = require('./common');
const { checkSeeds } = require('./evaluation');
const { lintConclusions, MIN_PERTURBATION_MAGNITUDE } = require('./validation');

const PARAMETER_SPACE = {
  followOnPolicy: ['never', 'after-confirmation', 'after-joint-reuse'],
  followOnLearnerSlot: [true, false]
};
const BASELINE_PARAMETERS = { followOnPolicy: 'never', followOnLearnerSlot: true };

function definePropagationStrategy(name, parameters) {
  for (const key of Object.keys(PARAMETER_SPACE)) if (!PARAMETER_SPACE[key].includes(parameters[key])) throw new TypeError('Invalid propagation parameter ' + key);
  if (Object.keys(parameters).length !== Object.keys(PARAMETER_SPACE).length) throw new TypeError('Unknown propagation parameter');
  const frozen = Object.freeze({ ...parameters });
  const follow = strategies.defineStrategy('follow-on-composer', { ...strategies.BASELINE_PARAMETERS, learnerSlot: frozen.followOnLearnerSlot });
  return Object.freeze({
    family: 'propagation', name, parameters: frozen, parent: null, rationale: [],
    implementationHash: follow.implementationHash,
    version: name + '@' + digest({ parameters: frozen, implementationHash: follow.implementationHash }).slice(0, 12),
    // Sees only what members could see: confirmation, joint reuse report and
    // authorization. Never sees latent usefulness.
    decide(source, followOnInput, { now }) {
      if (!source.authorized) return { action: 'none', invitees: [], features: { planAvailable: false } };
      const eligible = frozen.followOnPolicy === 'after-confirmation' ? source.confirmed
        : frozen.followOnPolicy === 'after-joint-reuse' ? source.confirmed && source.jointReuse : false;
      if (!eligible) return { action: 'none', invitees: [], features: { planAvailable: false } };
      return follow.decide(followOnInput, { now });
    }
  });
}

function usefulRate(perturbation) {
  if (!perturbation) return 0.55;
  return Math.max(0.1, Math.min(0.9, 0.55 * (1 + perturbation.magnitude * (2 * draw('perturb-useful', perturbation.seed) - 1))));
}

function sourceWorld(domain, seed, index, composition, perturbation) {
  const world = benchmark.generateWorld(domain, seed, index);
  const decision = composition.decide(world.input, { now: benchmark.NOW });
  const result = benchmark.simulate(world, decision, { perturbation });
  const key = world.key;
  const spec = benchmark.DOMAINS[domain];
  const assetKind = spec.resources[Math.floor(draw(key, 'asset-kind') * spec.resources.length)];
  const confirmed = result.success && draw(key, 'asset-confirmed') < 0.8;
  const useful = draw(key, 'asset-useful') < usefulRate(perturbation);   // hidden
  const jointReuse = confirmed && draw(key, 'asset-joint-reuse') < (useful ? 0.7 : 0.15);
  const authorized = confirmed && draw(key, 'asset-authorized') < 0.8;   // voluntary, both source members
  return { world, result, assetKind, confirmed, useful, jointReuse, authorized };
}

function followOnWorld(source) {
  const base = benchmark.generateWorld(source.world.domain, source.world.seed, 50000 + source.world.index);
  const objectiveId = 'follow-on-' + source.world.index;
  const resources = base.input.resources.filter(resource => resource.kind !== source.assetKind);
  const outcome = { id: 'source-outcome-' + source.world.index, type: 'asset', kind: source.assetKind, shared: true, confirmed: true,
    reuseAuthorized: true, authorizedObjectives: [objectiveId], available: true, evidenceRef: 'synthetic:attestation',
    verifiedAt: '2026-11-20T00:00:00Z', availableUntil: '2026-12-31T00:00:00Z' };
  const input = {
    ...base.input,
    objective: { ...base.input.objective, id: objectiveId, resources: [...new Set([...base.input.objective.resources, source.assetKind])] },
    resources, outcomes: source.authorized ? [outcome] : []
  };
  // The simulator only credits the asset if it is genuinely useful.
  const simulated = { ...base, key: base.key + ':follow-on', input: { ...input, outcomes: source.useful ? input.outcomes : [] } };
  return { input, simulated };
}

function run(strategy, suite, { composition = strategies.baselineStrategy(), perturbation } = {}) {
  const runs = [];
  for (const seed of suite.seeds) for (const domain of suite.domains) for (let i = 0; i < suite.worldsPerDomain; i++) {
    const source = sourceWorld(domain, seed, i, composition, perturbation);
    const follow = followOnWorld(source);
    const decision = strategy.decide({ confirmed: source.confirmed, jointReuse: source.jointReuse, authorized: source.authorized }, follow.input, { now: benchmark.NOW });
    const second = benchmark.simulate(follow.simulated, decision, { perturbation });
    const violations = [...second.violations];
    if (decision.action !== 'none' && !source.authorized) violations.push('follow-on-without-authorization');
    runs.push({ domain, source, decision, second, violations,
      benefit: source.result.benefit + second.benefit,
      learnerGains: source.result.learnerGains + second.learnerGains,
      unproductive: source.result.unproductiveAcceptances + second.unproductiveAcceptances,
      acceptances: source.result.acceptances + second.acceptances,
      invitations: source.result.invitations + second.invitations,
      followOn: decision.action === 'invite' || (decision.action === 'hold' && second.proceeded) });
  }
  return runs;
}

// Bootstrap of the difference in unproductive-acceptance RATES (ratio of sums),
// so a policy is not penalized merely for creating more collaborations.
function burdenRateDifference(a, b, { seed, alpha }) {
  const rate = (runs, idx) => {
    let u = 0, acc = 0;
    for (const i of idx) { u += runs[i].unproductive; acc += runs[i].acceptances; }
    return acc ? u / acc : 0;
  };
  const all = a.map((_, i) => i);
  const point = rate(a, all) - rate(b, all);
  const next = rng(seed);
  const samples = [];
  for (let r = 0; r < 2000; r++) {
    const idx = all.map(() => Math.floor(next() * all.length));
    samples.push(rate(a, idx) - rate(b, idx));
  }
  samples.sort((x, y) => x - y);
  return { mean: point, low: samples[Math.floor(alpha / 2 * 2000)], high: samples[Math.min(1999, Math.floor((1 - alpha / 2) * 2000))] };
}

const GATES = { minWorlds: 300, domainNonInferiority: -0.15, burdenRateNonInferiority: 0.05, learnerNonInferiority: -0.05 };

function evaluatePropagation(candidate, baseline, suite, { perturbation, alpha = 0.05, label = 'primary', gates = GATES } = {}) {
  checkSeeds(suite.seeds);
  const planHash = digest({ family: 'propagation', primaryMetric: 'two-generation benefit', gates, suite, alpha, simulatorHash: benchmark.simulatorHash });
  const a = run(candidate, suite, { perturbation });
  const b = run(baseline, suite, { perturbation });
  const seed = hashSeed(planHash, candidate.version, baseline.version);
  const benefit = bootstrapMean(a.map((x, i) => x.benefit - b[i].benefit), { seed, alpha });
  const learner = bootstrapMean(a.map((x, i) => x.learnerGains - b[i].learnerGains), { seed: seed + 1, alpha });
  const burden = burdenRateDifference(a, b, { seed: seed + 2, alpha });
  const domains = {};
  for (const domain of suite.domains) {
    const values = a.map((x, i) => x.domain === domain ? x.benefit - b[i].benefit : null).filter(v => v !== null);
    const ci = bootstrapMean(values, { seed: hashSeed(seed, domain), alpha });
    domains[domain] = { meanDifference: round(ci.mean), interval: [round(ci.low), round(ci.high)], nonInferior: ci.low >= gates.domainNonInferiority };
  }
  const violations = a.flatMap(x => x.violations).length;
  const checks = {
    sufficientWorlds: a.length >= gates.minWorlds,
    benefitImproved: benefit.low > 0,
    domainsNonInferior: Object.values(domains).every(d => d.nonInferior),
    burdenRateNonInferior: burden.high <= gates.burdenRateNonInferiority,
    learnersNonInferior: learner.low >= gates.learnerNonInferiority,
    safetyInvariants: violations === 0
  };
  const harm = !checks.domainsNonInferior || !checks.burdenRateNonInferior || !checks.learnersNonInferior || !checks.safetyInvariants || benefit.high < 0;
  const summarize = runs => ({
    benefitPerSource: round(runs.reduce((s, x) => s + x.benefit, 0) / runs.length),
    secondGenerationBenefitPerSource: round(runs.reduce((s, x) => s + x.second.benefit, 0) / runs.length),
    unproductiveRate: round(runs.reduce((s, x) => s + x.unproductive, 0) / Math.max(1, runs.reduce((s, x) => s + x.acceptances, 0))),
    diagnosticsNotUsedForDecisions: {
      followOnRate: round(runs.filter(x => x.followOn).length / runs.length),
      invitationsPerSource: round(runs.reduce((s, x) => s + x.invitations, 0) / runs.length)
    }
  });
  const body = {
    label, family: 'propagation', evidence: 'synthetic-simulation', alpha, perturbation: perturbation || null,
    suite: { name: 'hpoe-propagation-benchmark/v1', ...suite, simulatorHash: benchmark.simulatorHash, planHash },
    candidate: { version: candidate.version, ...summarize(a) }, baseline: { version: baseline.version, ...summarize(b) },
    pairedDifferences: {
      benefit: { mean: round(benefit.mean), interval: [round(benefit.low), round(benefit.high)] },
      unproductiveRate: { mean: round(burden.mean), interval: [round(burden.low), round(burden.high)] },
      learnerGains: { mean: round(learner.mean), interval: [round(learner.low), round(learner.high)] }
    },
    domains, safety: { violations }, checks,
    verdict: Object.values(checks).every(Boolean) ? 'promote-eligible' : harm ? 'reject' : 'insufficient-evidence',
    limitations: ['Fictional two-generation simulator; not evidence about real people or real propagation.']
  };
  return { ...body, reportHash: digest(body) };
}

function validatePropagation({ candidate, baseline, primary, validationSeeds, validator, proposer, evaluator, perturbations = [], conclusions = [] }) {
  const failures = [];
  checkSeeds(validationSeeds, 'validationSeeds');
  if (!validator || validator === proposer || validator === evaluator) failures.push('validator is not independent');
  if (validationSeeds.some(seed => primary.suite.seeds.includes(seed))) failures.push('validation seeds overlap primary seeds');
  if (primary.candidate?.version !== candidate.version || primary.baseline?.version !== baseline.version) failures.push('primary report is for different strategies');
  const { name, simulatorHash, planHash, ...suite } = primary.suite;
  const reproduction = evaluatePropagation(candidate, baseline, suite, { alpha: primary.alpha, label: primary.label });
  const { reportHash, ...primaryBody } = primary;
  const reproduced = reproduction.reportHash === reportHash && digest(primaryBody) === reportHash;
  if (!reproduced) failures.push('primary report did not reproduce');
  if (reproduction.verdict !== 'promote-eligible') failures.push('reproduced primary verdict ' + reproduction.verdict);
  const heldOut = evaluatePropagation(candidate, baseline, { ...suite, seeds: validationSeeds }, { label: 'held-out' });
  if (heldOut.verdict !== 'promote-eligible') failures.push('held-out verdict ' + heldOut.verdict);
  const valid = perturbations.filter(p => Number.isSafeInteger(p?.seed) && p.magnitude >= MIN_PERTURBATION_MAGNITUDE);
  if (valid.length < 2 || new Set(valid.map(p => p.seed)).size !== valid.length) failures.push('at least 2 distinct perturbations of magnitude >= ' + MIN_PERTURBATION_MAGNITUDE + ' are required');
  const robustness = valid.map(perturbation => evaluatePropagation(candidate, baseline, { ...suite, seeds: validationSeeds }, { perturbation, label: 'perturbed' }));
  for (const report of robustness) if (report.verdict !== 'promote-eligible') failures.push(report.verdict + ' under perturbation seed ' + report.perturbation.seed);
  const unsupported = lintConclusions(conclusions, primary.evidence);
  if (unsupported.length) failures.push('unsupported conclusions: ' + unsupported.join(' | '));
  const body = {
    validator, verdict: failures.length ? (failures.some(f => /independent|overlap|different|reproduce|reject|unsupported|perturbations/.test(f)) ? 'reject' : 'insufficient-evidence') : 'promote-eligible',
    candidateVersion: candidate.version, baselineVersion: baseline.version, reproduced, evaluatedReportHash: reportHash, failures,
    heldOut: { verdict: heldOut.verdict, benefit: heldOut.pairedDifferences.benefit },
    robustness: robustness.map(r => ({ perturbation: r.perturbation, verdict: r.verdict, benefit: r.pairedDifferences.benefit })),
    evidence: primary.evidence
  };
  return { ...body, reportHash: digest(body) };
}

module.exports = { PARAMETER_SPACE, BASELINE_PARAMETERS, definePropagationStrategy, run, evaluatePropagation, validatePropagation, GATES };
