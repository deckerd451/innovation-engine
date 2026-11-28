'use strict';

// Propose a candidate strategy from recognized patterns. Only conclusive
// patterns change a parameter; each change cites its pattern and interval.
// The learner proposes; it can never evaluate or activate its own candidate.

const { defineStrategy } = require('./strategies');

const RULES = {
  // The hypothesis is measured only where capability coverage is full, so the
  // change it licenses is scoped to that case: evidence scope = change scope.
  'hold-when-prerequisites-missing': { successful: { holdPolicy: 'verifiable-resources' }, unsuccessful: { holdPolicy: 'never' } },
  'include-learner': { successful: { learnerSlot: true }, unsuccessful: { learnerSlot: false } },
  'large-team': { unsuccessful: { maxTeamSize: 3 }, successful: { maxTeamSize: 4 } },
  'use-authorized-reusable-asset': { successful: { useAuthorizedReusableOutcomes: true } },
  'broadcast-invitations': { unsuccessful: { invitationBreadth: 'team' } },
  'low-coverage-invitation': { unsuccessful: { minCoverageRatio: 0.75 } }
};

function proposeCandidate(patterns, parent, { name = 'experience-informed' } = {}) {
  const parameters = { ...parent.parameters };
  const rationale = [];
  for (const pattern of patterns) {
    const change = RULES[pattern.id]?.[pattern.label];
    if (!change) continue;
    const effective = Object.entries(change).filter(([key, value]) => parameters[key] !== value);
    if (!effective.length) continue;
    for (const [key, value] of effective) parameters[key] = value;
    rationale.push({ pattern: pattern.id, label: pattern.label, interval: pattern.interval, support: pattern.support, change: Object.fromEntries(effective) });
  }
  if (!rationale.length) return { candidate: null, reason: 'no conclusive pattern implies a change' };
  return { candidate: defineStrategy(name, parameters, { parent: parent.version, rationale }) };
}

// One candidate per conclusive change, plus their combination, so a harmful
// inference cannot hide a helpful one. Callers must correct for multiplicity.
function proposeCandidates(patterns, parent) {
  const combined = proposeCandidate(patterns, parent);
  if (!combined.candidate) return [];
  const singles = combined.candidate.rationale.map(step =>
    defineStrategy('experience-' + step.pattern.slice(0, 28), { ...parent.parameters, ...step.change }, { parent: parent.version, rationale: [step] }));
  const unique = new Map(singles.map(candidate => [candidate.version, candidate]));
  if (singles.length > 1) unique.set(combined.candidate.version, combined.candidate);
  return [...unique.values()];
}

module.exports = { proposeCandidate, proposeCandidates, RULES };
