'use strict';

// Recognize successful and unsuccessful orchestration patterns in experience.
//
// Each hypothesis compares episodes with and without a feature, within the
// subset where the choice was possible. Differences are computed within each
// domain and combined (stratified risk difference), so a domain mix cannot
// manufacture a pattern (Simpson's paradox). Intervals are Bonferroni
// adjusted for the number of hypotheses. A pattern is labelled successful or
// unsuccessful only if the adjusted interval excludes zero and each arm has
// minimum support; everything else is reported as inconclusive. Results are
// associations in logged experience, never causal claims: candidates derived
// from them must still pass controlled evaluation.

const { zFor, round } = require('./common');

// Primary outcome: at least one independently confirmed developmental outcome.
// Engagement stages (invited, accepted) are deliberately not outcomes.
const developmentalBenefit = episode => episode.participants.some(person =>
  person.developmentalOutcome === true && person.confirmation === 'independent');

const HYPOTHESES = [
  { id: 'hold-when-prerequisites-missing', feature: e => e.features.held === true, when: e => e.features.prerequisitesMissing === true && e.features.coverageRatio === 1 },
  { id: 'include-learner', feature: e => e.features.learnerIncluded === true, when: e => e.stages.proposed && e.features.teamSize >= 1 && e.features.held !== true },
  { id: 'large-team', feature: e => e.features.teamSize >= 4, when: e => e.stages.invited && e.features.broadcast !== true },
  { id: 'use-authorized-reusable-asset', feature: e => e.features.reusableAssetUsed === true, when: e => e.stages.proposed && e.features.prerequisitesMissing !== undefined },
  { id: 'broadcast-invitations', feature: e => e.features.broadcast === true, when: e => e.stages.invited },
  { id: 'low-coverage-invitation', feature: e => e.features.coverageRatio < 0.75, when: e => e.stages.invited }
];

function analyze(episodes, { hypotheses = HYPOTHESES, minSupport = 30, alpha = 0.05, outcome = developmentalBenefit } = {}) {
  const z = zFor(alpha / hypotheses.length);
  return hypotheses.map(hypothesis => {
    const eligible = episodes.filter(hypothesis.when);
    const strata = new Map();
    for (const episode of eligible) {
      const stratum = strata.get(episode.domain) || { n1: 0, s1: 0, n0: 0, s0: 0 };
      const exposed = hypothesis.feature(episode);
      const success = outcome(episode) ? 1 : 0;
      if (exposed) { stratum.n1++; stratum.s1 += success; } else { stratum.n0++; stratum.s0 += success; }
      strata.set(episode.domain, stratum);
    }
    let weight = 0, weighted = 0, variance = 0, n1 = 0, n0 = 0, s1 = 0, s0 = 0, excluded = 0;
    for (const s of strata.values()) {
      // Only strata with both arms contribute to the estimate, so only they
      // count as support.
      if (!s.n1 || !s.n0) { excluded += s.n1 + s.n0; continue; }
      n1 += s.n1; n0 += s.n0; s1 += s.s1; s0 += s.s0;
      const w = s.n1 * s.n0 / (s.n1 + s.n0);
      // Add-half smoothing keeps variance positive for 0% or 100% strata.
      const p1 = (s.s1 + 0.5) / (s.n1 + 1), p0 = (s.s0 + 0.5) / (s.n0 + 1);
      weight += w;
      weighted += w * (s.s1 / s.n1 - s.s0 / s.n0);
      variance += w * w * (p1 * (1 - p1) / s.n1 + p0 * (1 - p0) / s.n0);
    }
    const pooled = n1 && n0 ? s1 / n1 - s0 / n0 : null;
    const base = { id: hypothesis.id, support: { exposed: n1, unexposed: n0, excludedSingleArm: excluded }, pooledDifference: pooled === null ? null : round(pooled) };
    if (n1 < minSupport || n0 < minSupport || !weight) return { ...base, label: 'inconclusive', reason: 'insufficient support' };
    const difference = weighted / weight;
    const half = z * Math.sqrt(variance) / weight;
    const interval = [round(difference - half), round(difference + half)];
    const label = interval[0] > 0 ? 'successful' : interval[1] < 0 ? 'unsuccessful' : 'inconclusive';
    return {
      ...base, label, stratifiedDifference: round(difference), interval,
      simpsonReversal: pooled !== null && Math.sign(pooled) !== 0 && Math.sign(pooled) !== Math.sign(difference),
      evidence: 'association in logged experience'
    };
  });
}

module.exports = { analyze, HYPOTHESES, developmentalBenefit };
