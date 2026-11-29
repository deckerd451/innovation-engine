#!/usr/bin/env node
'use strict';

// Preregistered, fresh-seed confirmation of one capability-generating strategy
// against the plan-and-hold baseline (synthetic simulation only).
//
// Everything that decides the result (candidate, sample size, seeds,
// endpoints, margins, decision and stopping rules, code hashes) is read from
// the frozen preregistration file. The runner refuses to touch confirmation
// seeds if any frozen hash differs. It never activates a strategy: promotion
// additionally requires an independent review record, and production
// promotion stays disabled regardless.
//
// Usage:
//   node scripts/hpoe-capability-confirmation.js --pilot    exploratory pilot (pilot seeds only)
//   node scripts/hpoe-capability-confirmation.js --smoke    tiny smoke test (smoke seeds; not confirmatory)
//   node scripts/hpoe-capability-confirmation.js --confirm [--state DIR]   the single preregistered analysis

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const scenarios = require('./hpoe-learning/scenarios');
const population = require('./hpoe-learning/population');
require('./hpoe-learning/capability-generation');
const { defineScenarioStrategy, baselineFor } = require('./hpoe-learning/scenario-strategies');
const { evaluatePaired, validatePaired } = require('./hpoe-learning/paired-evaluation');
const { FamilyRegistry } = require('./hpoe-learning/strategy-families');
const { sha256, bootstrapMean, round } = require('./hpoe-learning/common');

const ROOT = path.join(__dirname, '..');
const PREREG_PATH = path.join(ROOT, 'docs', 'preregistrations', 'hpoe-capability-confirmation-v1.json');
// Files whose content decides results: the full closure of repository modules
// loaded by this runner (computed at run time from require.cache, so a new or
// indirect dependency such as the planner cannot escape the freeze; methodology
// review of 2cda42a). The runner itself is included.
const FROZEN_FILES = () => Object.keys(require.cache).filter(k => k.startsWith(ROOT + path.sep) && !k.includes(path.sep + 'node_modules' + path.sep))
  .map(k => path.relative(ROOT, k).split(path.sep).join('/')).sort();
// Seed blocks used by every earlier HPOE runner; confirmation seeds must avoid them.
const USED_BLOCKS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57];
const FAMILY = 'capability-long';
const ROLES = { proposer: 'capability-proposer', evaluator: 'confirmation-evaluator', validator: 'independent-validator' };

const fileHash = rel => sha256(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const currentHashes = () => Object.fromEntries(FROZEN_FILES().map(f => [f, fileHash(f)]));

function loadPrereg({ verify = true } = {}) {
  const text = fs.readFileSync(PREREG_PATH, 'utf8');
  const prereg = JSON.parse(text);
  const integrity = { preregHash: sha256(text), mismatches: [] };
  if (verify) {
    const frozen = prereg.frozen.fileHashes, now = currentHashes();
    for (const file of new Set([...Object.keys(frozen), ...Object.keys(now)])) {
      if (!(file in frozen)) integrity.mismatches.push('unfrozen dependency ' + file);
      else if (!(file in now)) integrity.mismatches.push('frozen file no longer loaded ' + file);
      else if (frozen[file] !== now[file]) integrity.mismatches.push(file);
    }
    if (scenarios.FAMILIES[FAMILY].implementationHash !== prereg.frozen.familyImplementationHash) integrity.mismatches.push('family implementationHash');
    if (prereg.design.family !== FAMILY || prereg.design.generations !== scenarios.FAMILIES[FAMILY].generations) integrity.mismatches.push('design family or horizon');
    const allSeeds = Object.values(prereg.seeds).flat();
    if (!allSeeds.every(Number.isSafeInteger)) integrity.mismatches.push('non-integer seed');
    if (new Set(allSeeds).size !== allSeeds.length) integrity.mismatches.push('confirmation seed lists overlap');
    if (allSeeds.some(s => USED_BLOCKS.includes(Math.floor(s / 1000000)))) integrity.mismatches.push('a confirmation seed lies in a previously used block');
    if (prereg.pilot.seeds.some(s => allSeeds.includes(s))) integrity.mismatches.push('pilot and confirmation seeds overlap');
  }
  return { prereg, integrity };
}

const strategies = prereg => ({ candidate: defineScenarioStrategy(FAMILY, prereg.candidate.name, prereg.candidate.parameters), baseline: baselineFor(FAMILY) });
const diffStats = (A, B, f) => {
  const d = A.map((a, i) => f(a) - f(B[i])), m = d.reduce((x, y) => x + y, 0) / d.length;
  return { mean: round(m), sd: round(Math.sqrt(d.reduce((x, y) => x + (y - m) ** 2, 0) / (d.length - 1))), n: d.length };
};
// Inverse standard normal CDF (Acklam's rational approximation; |error| < 1.2e-9).
const zOf = p => {
  const a = [-39.6968302866538, 220.946098424521, -275.928510446969, 138.357751867269, -30.6647980661472, 2.50662827745924];
  const b = [-54.4760987982241, 161.585836858041, -155.698979859887, 66.8013118877197, -13.2806815528857];
  const c = [-0.00778489400243029, -0.322396458041136, -2.40075827716184, -2.54973253934373, 4.37466414146497, 2.93816398269878];
  const d = [0.00778469570904146, 0.32246712907004, 2.445134137143, 3.75440866190742];
  const tail = q => { const t = Math.sqrt(-2 * Math.log(q)); return (((((c[0] * t + c[1]) * t + c[2]) * t + c[3]) * t + c[4]) * t + c[5]) / ((((d[0] * t + d[1]) * t + d[2]) * t + d[3]) * t + 1); };
  if (p < 0.02425) return tail(p);
  if (p > 1 - 0.02425) return -tail(1 - p);
  const t = p - 0.5, r = t * t;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * t / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
};
// Paired one-sided test at level alpha with power 1-beta: n = ((z_a + z_b) sd / distance)^2.
const nFor = (sd, distance, alpha, power) => Math.ceil(((-zOf(alpha) - zOf(1 - power)) * sd / distance) ** 2);

// Exploratory pilot on pilot seeds only (already-seen seeds from the
// exploratory horizon analysis). Provides variance estimates and baseline
// levels used to size the confirmation and set margins. Not confirmatory.
function pilot(prereg) {
  const { candidate, baseline } = strategies(prereg);
  const suite = { domains: prereg.design.domains, seeds: prereg.pilot.seeds, worldsPerDomain: prereg.pilot.worldsPerDomain };
  const out = { evidence: 'synthetic-simulation', purpose: 'exploratory pilot for sizing; not confirmatory', suite };
  const run = sensitivity => {
    const perturbation = sensitivity ? { sensitivity } : undefined;
    const A = scenarios.run(FAMILY, candidate, suite, { perturbation }), B = scenarios.run(FAMILY, baseline, suite, { perturbation });
    return { index: diffStats(A, B, r => r.measured), truth: diffStats(A, B, r => r.benefit), successes: diffStats(A, B, r => r.successes),
      baselineMeans: { index: round(B.reduce((t, r) => t + r.measured, 0) / B.length), successes: round(B.reduce((t, r) => t + r.successes, 0) / B.length), truth: round(B.reduce((t, r) => t + r.benefit, 0) / B.length) } };
  };
  out.nominal = run(null);
  out.mentorScarce = run({ mentorAvailability: 0.5 });
  out.acquisitionLow = run({ acquisitionScale: prereg.sensitivity.acquisitionLow });
  const r = evaluatePaired(FAMILY, candidate, baseline, suite, { metric: 'measured', label: 'pilot' });
  out.pilotGuardrails = r.guardrails;
  return out;
}

// Accepts {low, high} or a paired-difference summary {mean, interval: [low, high]}.
// (Post-run defect, disclosed under S4: v1 passed interval summaries, so every
// label read 'inconclusive'; the P1–P6 decision used the intervals directly
// and was unaffected.)
const classify = (summary, margin) => { const ci = Array.isArray(summary.interval) ? { low: summary.interval[0], high: summary.interval[1] } : summary; return classifyInterval(ci, margin); };
const classifyInterval = (ci, margin) => ci.low > 0 ? 'superior' : ci.low > -margin ? 'non-inferior' : ci.high < -margin ? 'inferior (evidence of harm beyond margin)'
  : ci.high < 0 ? 'inconclusive: worse than baseline, not shown beyond margin' : 'inconclusive (absence of evidence, not evidence of non-inferiority)';
// Guardrail states as implemented by evaluatePaired (methodology review):
// 'fail' can be triggered by a point estimate beyond the margin (and
// burden-per-benefit by a point ratio), so it is labelled as such, not as
// interval evidence of harm.
const guardrailMeaning = v => v === 'pass' ? 'evidence of non-inferiority (interval within margin)' : v === 'fail' ? 'point estimate beyond margin (not necessarily interval evidence of harm)' : 'inconclusive: absence of evidence of harm is not evidence of non-inferiority';

function coPrimary(candidate, baseline, suite, prereg, { perturbation, label }) {
  const { endpoints } = prereg;
  const index = evaluatePaired(FAMILY, candidate, baseline, suite, { metric: 'measured', alpha: endpoints.alpha, perturbation, label: label + ':index' });
  const successes = evaluatePaired(FAMILY, candidate, baseline, suite, { metric: 'successes', alpha: endpoints.alpha, perturbation, label: label + ':successes' });
  const truth = evaluatePaired(FAMILY, candidate, baseline, suite, { metric: 'benefit', alpha: endpoints.alpha, perturbation, label: label + ':oracle-truth' });
  return { index, successes, truth };
}

function confirm(prereg, integrity, { stateDir } = {}) {
  if (integrity.mismatches.length) return { aborted: true, reason: 'preregistration integrity check failed (stopping rule S3); confirmation seeds not used', mismatches: integrity.mismatches };
  const { candidate, baseline } = strategies(prereg);
  const { design, seeds, endpoints, sensitivity } = prereg;
  const suite = { domains: design.domains, seeds: seeds.primary, worldsPerDomain: design.worldsPerDomain };
  const report = { evidence: 'synthetic-simulation', preregistration: { file: path.relative(ROOT, PREREG_PATH), hash: integrity.preregHash, version: prereg.version },
    candidate: { version: candidate.version, parameters: prereg.candidate.parameters }, baseline: { version: baseline.version },
    note: 'Single preregistered analysis of a fictional-population simulation. Not evidence about real people. No production effect; production promotion disabled.' };

  // Primary analysis (S1: one analysis, fixed sample, no interim looks).
  const p = coPrimary(candidate, baseline, suite, prereg, { label: 'primary' });
  const roots = { A: scenarios.run(FAMILY, candidate, suite), B: scenarios.run(FAMILY, baseline, suite) };
  report.primary = {
    worlds: p.index.pairedDifferences.benefit.n ?? roots.A.length,
    developmentIndex: { ...p.index.pairedDifferences.benefit, classification: classify(p.index.pairedDifferences.benefit, endpoints.developmentMargin) },
    successfulCollaborations: { ...p.successes.pairedDifferences.benefit, margin: endpoints.successesMargin, classification: classify(p.successes.pairedDifferences.benefit, endpoints.successesMargin) },
    oracleTruth: { ...p.truth.pairedDifferences.benefit, classification: classify(p.truth.pairedDifferences.benefit, endpoints.developmentMargin) },
    guardrails: Object.fromEntries(Object.entries(p.index.guardrails).map(([k, v]) => [k, { state: v, meaning: guardrailMeaning(v) }])),
    safetyViolations: p.index.safety.violations, misleadingMetrics: p.index.misleadingMetrics,
    secondary: {
      candidate: population.summarizeCompounding(roots.A), baseline: population.summarizeCompounding(roots.B),
      durableCapabilitiesHeld: diffStats(roots.A, roots.B, r => r.people.reduce((t, x) => t + x.valued + x.other, 0)),
      unmetNeeds: diffStats(roots.A, roots.B, r => r.series.reduce((t, s) => t + s.uncoveredNeeds, 0)),
      burden: diffStats(roots.A, roots.B, r => r.burden),
      plannerCalls: diffStats(roots.A, roots.B, r => r.planner.calls)
    }
  };
  // Horizon: per-generation paired differences (descriptive; Bonferroni over generations).
  const G = roots.A[0].series.length, hAlpha = 0.05 / G;
  const perGen = field => Array.from({ length: G }, (_, g) => { const ci = bootstrapMean(roots.A.map((a, i) => a.series[g][field] - roots.B[i].series[g][field]), { seed: 9100 + g, alpha: hAlpha }); return { generation: g + 1, mean: round(ci.mean), interval: [round(ci.low), round(ci.high)] }; });
  report.primary.horizon = { alphaPerGeneration: hAlpha, development: perGen('trueDevelopment'), successes: perGen('successes') };

  // Independent validation (held-out seeds, novel domains, perturbations, regimes).
  const families = new FamilyRegistry({ dir: stateDir });
  const registry = families.family(FAMILY);
  registry.register(baseline, { proposer: 'plan-and-hold-baseline' });
  if (!registry.state.active) registry.setBaseline(baseline.version);
  registry.register(candidate, { proposer: ROLES.proposer });
  registry.recordEvaluation(candidate.version, p.index, { evaluator: ROLES.evaluator });
  const v = prereg.validation;
  const validation = validatePaired(FAMILY, { candidate, baseline, primary: p.index, validationSeeds: seeds.validation, heldOutDomains: v.novelDomains, regimes: v.regimes,
    perturbations: v.perturbations, conclusions: ['In the synthetic capability-generation environment the preregistered candidate changed the developmental index per world by ' + p.index.pairedDifferences.benefit.mean + '.', 'This is not evidence about real people and is not a production change.'], ...ROLES });
  registry.recordValidation(candidate.version, validation);
  report.validation = { verdict: validation.verdict, failures: validation.failures, checksRun: validation.checksRun, reproduced: validation.reproduced,
    results: validation.results.map(r => ({ label: r.label, verdict: r.verdict, difference: r.benefit, failed: r.failedGuardrails })),
    regimeShifts: validation.regimeShifts.map(r => ({ label: r.label, verdict: r.verdict, difference: r.benefit, failed: r.failedGuardrails })) };

  // Prespecified sensitivity analyses (sensitivity seeds; same n as primary).
  const sSuite = { domains: design.domains, seeds: seeds.sensitivity, worldsPerDomain: design.worldsPerDomain };
  const conditions = { 'mentor-scarcity': { regime: 'mentor-scarcity' }, 'acquisition-low': { sensitivity: { acquisitionScale: sensitivity.acquisitionLow } },
    'mentor-scarcity+acquisition-low': { regime: 'mentor-scarcity', sensitivity: { acquisitionScale: sensitivity.acquisitionLow } } };
  report.sensitivity = Object.fromEntries(Object.entries(conditions).map(([name, perturbation]) => {
    const r = coPrimary(candidate, baseline, sSuite, prereg, { perturbation, label: 'sensitivity:' + name });
    return [name, { requiredForPromotion: sensitivity.required.includes(name),
      developmentIndex: { ...r.index.pairedDifferences.benefit, classification: classify(r.index.pairedDifferences.benefit, endpoints.developmentMargin) },
      successfulCollaborations: { ...r.successes.pairedDifferences.benefit, classification: classify(r.successes.pairedDifferences.benefit, endpoints.successesMargin) },
      oracleTruth: r.truth.pairedDifferences.benefit, failedGuardrails: Object.entries(r.index.guardrails).filter(([, s]) => s === 'fail').map(([k]) => k) }];
  }));

  // Exploratory condition map (descriptive only; never used for promotion).
  const gSuite = { domains: design.domains, seeds: seeds.grid, worldsPerDomain: prereg.conditionMap.worldsPerDomain };
  report.conditionMap = { purpose: 'exploratory, descriptive; 95% intervals per cell, unadjusted; not used for any decision', cells: [] };
  for (const mentorAvailability of prereg.conditionMap.mentorAvailability) for (const acquisitionScale of prereg.conditionMap.acquisitionScale) {
    const perturbation = { sensitivity: { mentorAvailability, acquisitionScale } };
    const A = scenarios.run(FAMILY, candidate, gSuite, { perturbation }), B = scenarios.run(FAMILY, baseline, gSuite, { perturbation });
    const ci = (f, seed) => { const c = bootstrapMean(A.map((a, i) => f(a) - f(B[i])), { seed }); return { mean: round(c.mean), interval: [round(c.low), round(c.high)] }; };
    const dev = ci(r => r.measured, 9300), suc = ci(r => r.successes, 9301), tru = ci(r => r.benefit, 9302);
    const label = dev.interval[0] > 0 && suc.interval[0] > -endpoints.successesMargin ? 'beneficial' : dev.interval[1] < 0 || suc.interval[1] < -endpoints.successesMargin ? 'counterproductive' : 'uncertain';
    report.conditionMap.cells.push({ mentorAvailability, acquisitionScale, developmentIndex: dev, successfulCollaborations: suc, oracleTruth: tru, label });
  }

  // Decision (preregistered requirements P1–P7). The runner never activates.
  const sens = name => report.sensitivity[name];
  const requirements = {
    P1_developmentSuperiority: p.index.pairedDifferences.benefit.interval[0] > 0,
    P2_successesNonInferiority: p.successes.pairedDifferences.benefit.interval[0] > -endpoints.successesMargin,
    P3_allGuardrailsPass: Object.values(p.index.guardrails).every(s => s === 'pass') && p.index.safety.violations === 0,
    P4_oracleTruthSuperiority: p.truth.pairedDifferences.benefit.interval[0] > 0,
    P5_independentValidation: validation.verdict === 'promote-eligible',
    P6_adverseConditionsNonInferior: sensitivity.required.every(n => sens(n).developmentIndex.interval[0] > -endpoints.developmentMargin && sens(n).successfulCollaborations.interval[0] > -endpoints.successesMargin),
    P7_independentReviewConcurs: null
  };
  const unmet = Object.entries(requirements).filter(([k, v]) => k !== 'P7_independentReviewConcurs' && !v).map(([k]) => k);
  report.decision = { requirements, unmetRequirements: unmet,
    outcome: unmet.length ? 'not confirmed: plan-and-hold remains the active offline baseline' : 'P1–P6 met: eligible for offline activation only if the independent review (P7) concurs; production promotion remains disabled',
    activeOfflineBaseline: registry.state.active, activation: 'never performed by this runner' };
  registry.append('confirmation-run', { preregHash: integrity.preregHash, candidate: candidate.version, unmet });
  report.registry = families.summary()[FAMILY];
  return report;
}

// Smoke test on dedicated smoke seeds with a tiny sample (exercises every
// code path; never touches pilot or confirmation seeds; not confirmatory).
function smoke(prereg) {
  const tiny = { ...prereg, design: { ...prereg.design, worldsPerDomain: 2 }, conditionMap: { mentorAvailability: [0.5], acquisitionScale: [1], worldsPerDomain: 1 },
    seeds: { primary: [64000001], validation: [64000002], sensitivity: [64000003], grid: [64000004] },
    validation: { ...prereg.validation, perturbations: [{ seed: 64000011, magnitude: 0.25 }, { seed: 64000012, magnitude: 0.25 }] } };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hpoe-confirm-smoke-'));
  try { return { smoke: true, confirmatory: false, ...confirm(tiny, { preregHash: 'smoke', mismatches: [] }, { stateDir: dir }) }; }
  finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const { prereg, integrity } = loadPrereg({ verify: !args.includes('--hashes') });
  let out;
  if (args.includes('--hashes')) out = { fileHashes: currentHashes(), familyImplementationHash: scenarios.FAMILIES[FAMILY].implementationHash };
  else if (args.includes('--pilot')) out = pilot(prereg);
  else if (args.includes('--smoke')) out = smoke(prereg);
  else if (args.includes('--confirm')) {
    const i = args.indexOf('--state');
    out = confirm(prereg, integrity, { stateDir: i >= 0 ? path.resolve(args[i + 1]) : fs.mkdtempSync(path.join(os.tmpdir(), 'hpoe-confirm-')) });
  } else out = { usage: 'node scripts/hpoe-capability-confirmation.js --pilot | --smoke | --confirm [--state DIR] | --hashes' };
  process.stdout.write(JSON.stringify(out, null, 2) + '\n');
}

module.exports = { loadPrereg, pilot, confirm, smoke, nFor, zOf, classify, FROZEN_FILES, PREREG_PATH };
