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

const { evaluate, checkSeeds } = require('./evaluation');
const { digest } = require('./common');

const UNSUPPORTED = [
  /\breal(?:-world)?\s+(?:people|members|humans|participants|developmental|outcomes?|benefits?)\b/i,
  /\b(?:proves?|proven|demonstrat(?:es|ed))\b.*\b(?:people|members|humans|participants|potential)\b/i,
  /\b(?:deployed|in production|production[- ]ready)\b/i,
  /\bcaus(?:es|ed|al)\b/i
];

function lintConclusions(statements, evidence) {
  if (evidence === 'consented-real-evaluation') return [];
  // A claim is allowed only when a negation sits within the few words
  // directly before it, in the same clause.
  // Every match is checked separately (Codex review on #407), so a negated
  // first claim cannot hide an affirmative second one.
  const negated = (text, index) => {
    const clause = text.slice(0, index).split(/[:;,.!?]|\b(?:but|and|while|although)\b/i).pop();
    return /\b(?:not|no|never|cannot|isn't|aren't)\b/i.test(clause.trim().split(/\s+/).slice(-4).join(' '));
  };
  return statements.filter(text => UNSUPPORTED.some(pattern => {
    const global = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g');
    return [...text.matchAll(global)].some(match => !negated(text, match.index));
  }));
}

const MIN_PERTURBATIONS = 2;
const MIN_PERTURBATION_MAGNITUDE = 0.2; // a near-zero perturbation is not a robustness test

function validate({ candidate, baseline, primary, trainingSeeds, validationSeeds, validator, proposer, evaluator, perturbations = [], conclusions = [] }) {
  const failures = [];
  checkSeeds(trainingSeeds, 'trainingSeeds');
  checkSeeds(validationSeeds, 'validationSeeds');
  checkSeeds(primary.suite.seeds, 'primary seeds');
  if (primary.candidate?.version !== candidate.version || primary.baseline?.version !== baseline.version) failures.push('primary report is for different strategies');
  const valid = perturbations.filter(p => Number.isSafeInteger(p?.seed) && p.magnitude >= MIN_PERTURBATION_MAGNITUDE);
  if (valid.length < MIN_PERTURBATIONS || new Set(valid.map(p => p.seed)).size !== valid.length) failures.push('at least ' + MIN_PERTURBATIONS + ' distinct perturbations of magnitude >= ' + MIN_PERTURBATION_MAGNITUDE + ' are required');
  if (!validator || validator === proposer || validator === evaluator) failures.push('validator is not independent');
  const used = new Set([...trainingSeeds, ...primary.suite.seeds]);
  if (validationSeeds.some(seed => used.has(seed))) failures.push('validation seeds overlap training or primary seeds');
  if (trainingSeeds.some(seed => primary.suite.seeds.includes(seed))) failures.push('primary evaluation reused training seeds');

  const { name, simulatorHash, planHash, ...suite } = primary.suite;
  // Reproduce with the preregistered gates stored in the report (Codex review on #407).
  const gates = primary.gates;
  if (!gates) failures.push('primary report does not record its preregistered gates');
  const reproduction = evaluate(candidate, baseline, suite, { label: primary.label, alpha: primary.alpha, gates });
  const { reportHash: claimedHash, ...primaryBody } = primary;
  // The submitted report must be internally consistent AND regenerate exactly.
  const reproduced = reproduction.reportHash === claimedHash && digest(primaryBody) === claimedHash;
  if (!reproduced) failures.push('primary report did not reproduce');

  const heldOut = evaluate(candidate, baseline, { ...suite, seeds: validationSeeds }, { label: 'held-out', gates });
  if (heldOut.verdict !== 'promote-eligible') failures.push('held-out verdict ' + heldOut.verdict);
  const robustness = valid.map(perturbation =>
    evaluate(candidate, baseline, { ...suite, seeds: validationSeeds }, { perturbation, label: 'perturbed', gates }));
  for (const report of robustness) if (report.verdict !== 'promote-eligible') failures.push(report.verdict + ' under perturbation seed ' + report.perturbation.seed);

  const unsupported = lintConclusions(conclusions, primary.evidence);
  if (unsupported.length) failures.push('unsupported conclusions: ' + unsupported.join(' | '));

  // Decide from the regenerated report, never from fields of the submitted one.
  if (reproduction.verdict !== 'promote-eligible') failures.push('reproduced primary verdict ' + reproduction.verdict);
  const verdict = failures.length === 0 ? 'promote-eligible'
    : failures.some(f => /independent|overlap|reused|reproduce|unsupported|reject|different strategies|perturbations of magnitude|gates/.test(f)) ? 'reject' : 'insufficient-evidence';
  const result = {
    validator, verdict, candidateVersion: candidate.version, baselineVersion: baseline.version, reproduced, evaluatedReportHash: primary.reportHash, failures,
    heldOut: { verdict: heldOut.verdict, benefit: heldOut.pairedDifferences.benefit, checks: heldOut.checks, reportHash: heldOut.reportHash },
    robustness: robustness.map(report => ({ perturbation: report.perturbation, verdict: report.verdict, benefit: report.pairedDifferences.benefit })),
    evidence: primary.evidence
  };
  result.reportHash = digest(result);
  return result;
}

module.exports = { validate, lintConclusions, MIN_PERTURBATION_MAGNITUDE };
