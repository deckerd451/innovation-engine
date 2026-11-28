'use strict';

// Independent validation of a primary evaluation, and guards against
// unsupported conclusions.
//
// A validator (a different identity from the proposer and primary evaluator):
// 1. reproduces the primary report bit-for-bit from its declared suite;
// 2. re-evaluates on held-out seeds disjoint from training and primary seeds;
// 3. re-evaluates under perturbed simulator assumptions (robustness);
// 4. lints every human-readable conclusion against the evidence level.
// Any failure yields reject or insufficient-evidence.

const { evaluate } = require('./evaluation');
const { digest } = require('./common');

const UNSUPPORTED = [
  /\breal(?:-world)?\s+(?:people|members|humans|participants|developmental|outcomes?|benefits?)\b/i,
  /\b(?:proves?|proven|demonstrat(?:es|ed))\b.*\b(?:people|members|humans|participants|potential)\b/i,
  /\b(?:deployed|in production|production[- ]ready)\b/i,
  /\bcaus(?:es|ed|al)\b/i
];

function lintConclusions(statements, evidence) {
  if (evidence === 'consented-real-evaluation') return [];
  // A statement is allowed only if a negation precedes the matched claim.
  return statements.filter(text => UNSUPPORTED.some(pattern => {
    const match = pattern.exec(text);
    return match && !/\b(?:not|no|never|cannot|isn't|aren't)\b/i.test(text.slice(0, match.index));
  }));
}

function validate({ candidate, baseline, primary, trainingSeeds, validationSeeds, validator, proposer, evaluator, perturbations = [], conclusions = [] }) {
  const failures = [];
  if (!validator || validator === proposer || validator === evaluator) failures.push('validator is not independent');
  const used = new Set([...trainingSeeds, ...primary.suite.seeds]);
  if (validationSeeds.some(seed => used.has(seed))) failures.push('validation seeds overlap training or primary seeds');
  if (trainingSeeds.some(seed => primary.suite.seeds.includes(seed))) failures.push('primary evaluation reused training seeds');

  const { name, simulatorHash, planHash, ...suite } = primary.suite;
  const reproduction = evaluate(candidate, baseline, suite, { label: primary.label, alpha: primary.alpha });
  const reproduced = reproduction.reportHash === primary.reportHash;
  if (!reproduced) failures.push('primary report did not reproduce');

  const heldOut = evaluate(candidate, baseline, { ...suite, seeds: validationSeeds }, { label: 'held-out' });
  if (heldOut.verdict !== 'promote-eligible') failures.push('held-out verdict ' + heldOut.verdict);
  const robustness = perturbations.map(perturbation =>
    evaluate(candidate, baseline, { ...suite, seeds: validationSeeds }, { perturbation, label: 'perturbed' }));
  for (const report of robustness) if (report.verdict === 'reject') failures.push('rejected under perturbation seed ' + report.perturbation.seed);

  const unsupported = lintConclusions(conclusions, primary.evidence);
  if (unsupported.length) failures.push('unsupported conclusions: ' + unsupported.join(' | '));

  const verdict = failures.length === 0 && primary.verdict === 'promote-eligible' ? 'promote-eligible'
    : failures.some(f => /independent|overlap|reused|reproduce|unsupported|rejected/.test(f)) || heldOut.verdict === 'reject' ? 'reject' : 'insufficient-evidence';
  const result = {
    validator, verdict, reproduced, evaluatedReportHash: primary.reportHash, failures,
    heldOut: { verdict: heldOut.verdict, benefit: heldOut.pairedDifferences.benefit, checks: heldOut.checks, reportHash: heldOut.reportHash },
    robustness: robustness.map(report => ({ perturbation: report.perturbation, verdict: report.verdict, benefit: report.pairedDifferences.benefit })),
    evidence: primary.evidence
  };
  result.reportHash = digest(result);
  return result;
}

module.exports = { validate, lintConclusions };
