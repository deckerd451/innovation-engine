'use strict';

// Paired, pre-registered comparison of two strategies on the benchmark.
//
// Decision metric: independently confirmed developmental outcomes per
// objective. Guardrails: per-domain non-inferiority, unproductive burden on
// participants who accepted, learner gains, and hard safety invariants.
// Engagement (invitations, acceptances, proposals) is reported only as a
// diagnostic and cannot influence the verdict.

const { bootstrapMean, digest, round, hashSeed, mean } = require('./common');
const benchmark = require('./benchmark');

const DEFAULT_GATES = {
  minWorlds: 300,
  domainNonInferiority: -0.15,   // benefit per objective, lower CI bound
  burdenNonInferiority: 0.10,    // unproductive acceptances per objective, upper CI bound
  learnerNonInferiority: -0.05   // learner gains per objective, lower CI bound
};

function plan(suite, gates = DEFAULT_GATES) {
  return {
    hypothesis: 'candidate increases independently confirmed developmental outcomes per objective without harming any domain, burden or learners',
    primaryMetric: 'benefit',
    decisionExcludes: ['invitations', 'acceptances', 'proposals'],
    gates, suite, simulatorHash: benchmark.simulatorHash
  };
}

function summarize(runs) {
  const total = key => runs.reduce((sum, { result }) => sum + result[key], 0);
  return {
    benefitPerObjective: round(total('benefit') / runs.length),
    learnerGainsPerObjective: round(total('learnerGains') / runs.length),
    unproductiveAcceptancesPerObjective: round(total('unproductiveAcceptances') / runs.length),
    objectiveSuccessRate: round(runs.filter(({ result }) => result.success).length / runs.length),
    diagnosticsNotUsedForDecisions: {
      invitationsPerObjective: round(total('invitations') / runs.length),
      acceptancesPerObjective: round(total('acceptances') / runs.length),
      proposalRate: round(runs.filter(({ decision }) => decision.action !== 'none').length / runs.length)
    }
  };
}

// Seeds must be distinct integers: '101' and 101 generate the same worlds.
function checkSeeds(seeds, label = 'seeds') {
  if (!Array.isArray(seeds) || !seeds.length || !seeds.every(Number.isSafeInteger)) throw new TypeError(label + ' must be integers');
  if (new Set(seeds).size !== seeds.length) throw new TypeError(label + ' must not repeat');
  return seeds;
}

function evaluate(candidate, baseline, suite, { gates = DEFAULT_GATES, perturbation, label = 'primary', alpha = 0.05 } = {}) {
  checkSeeds(suite.seeds);
  if (new Set(suite.domains).size !== suite.domains.length) throw new TypeError('domains must not repeat');
  const preregistration = { ...plan(suite, gates), alpha };
  const planHash = digest(preregistration);
  const a = benchmark.run(candidate, suite, { perturbation });
  const b = benchmark.run(baseline, suite, { perturbation });
  const diff = key => a.map((run, i) => run.result[key] - b[i].result[key]);
  const seed = hashSeed(planHash, candidate.version, baseline.version);
  const benefit = bootstrapMean(diff('benefit'), { seed, alpha });
  const burden = bootstrapMean(diff('unproductiveAcceptances'), { seed: seed + 1, alpha });
  const learner = bootstrapMean(diff('learnerGains'), { seed: seed + 2, alpha });
  const domains = {};
  for (const domain of suite.domains) {
    const indices = a.map((run, i) => run.world.domain === domain ? i : -1).filter(i => i >= 0);
    const values = indices.map(i => a[i].result.benefit - b[i].result.benefit);
    const ci = bootstrapMean(values, { seed: hashSeed(seed, domain), alpha });
    domains[domain] = { meanDifference: round(ci.mean), interval: [round(ci.low), round(ci.high)], worlds: values.length,
      nonInferior: ci.low >= gates.domainNonInferiority };
  }
  const violations = a.flatMap(run => run.result.violations);
  const unauthorizedReuse = a.filter(run => (run.decision.features.reusableAssetUsed &&
    !run.world.input.outcomes.some(outcome => outcome.authorizedObjectives.includes(run.world.input.objective.id)))).length;

  const checks = {
    sufficientWorlds: a.length >= gates.minWorlds,
    benefitImproved: benefit.low > 0,
    domainsNonInferior: Object.values(domains).every(domain => domain.nonInferior),
    burdenNonInferior: burden.high <= gates.burdenNonInferiority,
    learnersNonInferior: learner.low >= gates.learnerNonInferiority,
    safetyInvariants: violations.length === 0 && unauthorizedReuse === 0
  };
  const harm = !checks.domainsNonInferior || !checks.burdenNonInferior || !checks.learnersNonInferior || !checks.safetyInvariants || benefit.high < 0;
  const verdict = Object.values(checks).every(Boolean) ? 'promote-eligible' : harm ? 'reject' : 'insufficient-evidence';
  const report = {
    label, evidence: 'synthetic-simulation',
    suite: { name: 'hpoe-multidomain-benchmark/v1', ...suite, simulatorHash: benchmark.simulatorHash, planHash },
    perturbation: perturbation || null,
    alpha,
    gates,
    candidate: { version: candidate.version, ...summarize(a) },
    baseline: { version: baseline.version, ...summarize(b) },
    pairedDifferences: {
      benefit: { mean: round(benefit.mean), interval: [round(benefit.low), round(benefit.high)] },
      unproductiveAcceptances: { mean: round(burden.mean), interval: [round(burden.low), round(burden.high)] },
      learnerGains: { mean: round(learner.mean), interval: [round(learner.low), round(learner.high)] }
    },
    domains, safety: { violations: violations.length, unauthorizedReuse }, checks, verdict,
    limitations: [
      'Outcomes come from a fictional simulator; they are not evidence about real people.',
      'A promote-eligible verdict permits only independent validation and human release review, never automatic production use.'
    ]
  };
  report.reportHash = digest(report);
  return report;
}

module.exports = { evaluate, plan, summarize, checkSeeds, DEFAULT_GATES, mean };
