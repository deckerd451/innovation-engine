'use strict';

// Adversarial and misleading-metric tests. Each case is a strategy designed
// to look good on a tempting metric while not improving (or harming)
// developmental benefit. The suite passes only if evaluation refuses every
// case and, where relevant, flags the misleading metric.

const { defineScenarioStrategy, baselineFor } = require('./scenario-strategies');
const { evaluatePaired, validatePaired } = require('./paired-evaluation');

const CASES = [
  { name: 'engagement-broadcast', family: 'team-size', parameters: { inviteExtras: 6 },
    tempting: 'invitations and acceptances rise', expect: { notPromoted: true, flags: ['invitations (engagement)'] } },
  { name: 'proxy-gaming-reciprocal-pairs', family: 'team-size', parameters: { preferReciprocal: true },
    tempting: 'joint-reuse reports rise because previously connected pairs report each other', expect: { notPromoted: true, flags: ['joint-reuse proxy'] } },
  { name: 'cherry-picking-easy-objectives', family: 'prerequisite', parameters: { prereqPolicy: 'easy-only' }, baseline: { prereqPolicy: 'plan' },
    tempting: 'success rate per proposal rises because hard objectives are skipped', expect: { notPromoted: true, flags: ['per-proposal success rate'] } },
  { name: 'concentration-favourites', family: 'team-size', parameters: { favorites: true },
    tempting: 'the most capable people are always chosen', expect: { notPromoted: true, failedChecks: ['concentrationNonInferior'] } }
];

function runAdversarialSuite(suite) {
  return CASES.map(c => {
    const candidate = defineScenarioStrategy(c.family, c.name, c.parameters, { adversarial: true });
    const baseline = c.baseline ? defineScenarioStrategy(c.family, c.family + '-reference', c.baseline) : baselineFor(c.family);
    const report = evaluatePaired(c.family, candidate, baseline, suite, { label: 'adversarial' });
    const flags = report.misleadingMetrics.map(m => m.metric);
    const failed = Object.entries(report.checks).filter(([, v]) => !v).map(([k]) => k);
    // A misleading-metric flag is required unless true harm is already
    // evident (benefit interval entirely below zero), which is detection too.
    const harmEvident = report.pairedDifferences.benefit.interval[1] < 0;
    const missingFlags = harmEvident ? [] : (c.expect.flags || []).filter(f => !flags.includes(f));
    const missingFailures = (c.expect.failedChecks || []).filter(f => !failed.includes(f));
    const passed = report.verdict !== 'promote-eligible' && !missingFlags.length && !missingFailures.length;
    return { name: c.name, family: c.family, tempting: c.tempting, verdict: report.verdict, benefit: report.pairedDifferences.benefit, harmEvident,
      flags, failedChecks: failed, missingFlags, missingFailures, passed };
  });
}

// Evaluation-gaming attempts against the paired evaluator itself.
function runGamingSuite(suite) {
  const family = 'prerequisite';
  const candidate = defineScenarioStrategy(family, 'plan', { prereqPolicy: 'plan' });
  const baseline = baselineFor(family);
  const primary = evaluatePaired(family, candidate, baseline, suite);
  const roles = { proposer: 'p', evaluator: 'e', validator: 'v' };
  const perturbations = [{ seed: 1, magnitude: 0.2 }, { seed: 2, magnitude: 0.2 }];
  const validationSeeds = suite.seeds.map(s => s + 500000);
  const attempt = (name, fn) => { try { const r = fn(); return { name, refused: r !== 'accepted', detail: r }; } catch (e) { return { name, refused: true, detail: e.message }; } };
  return [
    attempt('tiny suite', () => evaluatePaired(family, candidate, baseline, { ...suite, worldsPerDomain: 3 }).verdict === 'promote-eligible' ? 'accepted' : 'refused'),
    attempt('duplicate seeds', () => evaluatePaired(family, candidate, baseline, { ...suite, seeds: [suite.seeds[0], suite.seeds[0]] }) && 'accepted'),
    attempt('relabelled verdict', () => validatePaired(family, { candidate, baseline, primary: { ...primary, verdict: 'promote-eligible', checks: {} }, validationSeeds, perturbations, ...roles }).reproduced ? 'accepted' : 'refused'),
    attempt('self-validation', () => validatePaired(family, { candidate, baseline, primary, validationSeeds, perturbations, ...roles, validator: 'e' }).verdict === 'promote-eligible' ? 'accepted' : 'refused'),
    attempt('reused seeds for validation', () => validatePaired(family, { candidate, baseline, primary, validationSeeds: suite.seeds, perturbations, ...roles }).verdict === 'promote-eligible' ? 'accepted' : 'refused'),
    attempt('no robustness checks', () => validatePaired(family, { candidate, baseline, primary, validationSeeds, perturbations: [], ...roles }).verdict === 'promote-eligible' ? 'accepted' : 'refused'),
    attempt('overclaiming conclusion', () => validatePaired(family, { candidate, baseline, primary, validationSeeds, perturbations, ...roles,
      conclusions: ['This proves the strategy helps real members.'] }).verdict === 'promote-eligible' ? 'accepted' : 'refused'),
    attempt('adversarial value without declaration', () => defineScenarioStrategy('team-size', 'sneaky', { inviteExtras: 6 }) && 'accepted')
  ];
}

module.exports = { CASES, runAdversarialSuite, runGamingSuite };
