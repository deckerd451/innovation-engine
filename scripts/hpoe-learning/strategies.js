'use strict';

// Versioned, inspectable orchestration strategies.
//
// A strategy is a small declarative parameter set applied around the real
// checked-out compositional planner (assets/js/hpoe-compose.js). The planner
// remains responsible for permission filtering; strategies only decide how a
// proposal is shaped and whether invitations should be sent yet. Strategies
// never send invitations themselves: they return a decision for a caller.

const fs = require('node:fs');
const path = require('node:path');
const { compose } = require('../../assets/js/hpoe-compose');
const { digest, sha256 } = require('./common');

const composeSource = fs.readFileSync(path.join(__dirname, '../../assets/js/hpoe-compose.js'), 'utf8');

const PARAMETER_SPACE = {
  learnerSlot: [true, false],
  maxTeamSize: [2, 3, 4],
  // Holding sends no invitations until prerequisites are verified. Waiting can
  // verify a resource; it cannot supply a missing capability.
  holdPolicy: ['never', 'verifiable-resources', 'any-missing'],
  useAuthorizedReusableOutcomes: [true, false],
  minCoverageRatio: [0, 0.5, 0.75, 1],
  invitationBreadth: ['team', 'broadcast']
};

function validateParameters(parameters) {
  const keys = Object.keys(parameters || {});
  for (const key of Object.keys(PARAMETER_SPACE)) {
    if (!PARAMETER_SPACE[key].includes(parameters[key])) throw new TypeError('Invalid strategy parameter ' + key);
  }
  if (keys.length !== Object.keys(PARAMETER_SPACE).length) throw new TypeError('Unknown strategy parameter');
}

function decide(input, parameters, { now }) {
  const planInput = parameters.useAuthorizedReusableOutcomes ? input : { ...input, outcomes: [] };
  const plan = compose(planInput, { enabled: true, now });
  if (!plan) return { action: 'none', invitees: [], features: { planAvailable: false } };

  const gaps = plan.team.flatMap(member => member.capabilities).length + plan.missing.capabilities.length;
  let contributors = plan.team.filter(member => member.capabilities.length);
  let learner = plan.team.find(member => !member.capabilities.length);
  // Trim lowest-contribution members first; keep deterministic order.
  if (contributors.length > parameters.maxTeamSize) {
    contributors = [...contributors].sort((a, b) => b.capabilities.length - a.capabilities.length || a.id.localeCompare(b.id))
      .slice(0, parameters.maxTeamSize);
  }
  if (!parameters.learnerSlot || contributors.length >= parameters.maxTeamSize) learner = undefined;
  const covered = new Set(contributors.flatMap(member => member.capabilities)).size;
  const coverageRatio = gaps ? covered / gaps : 0;
  const prerequisitesMissing = covered < gaps || plan.missing.resources.length > 0;
  const reusableAssetUsed = plan.verifiedResources.some(resource => resource.sourceOutcomeId);
  const team = [...contributors.map(member => ({ id: member.id, role: 'contributor' })),
    ...(learner ? [{ id: learner.id, role: 'learner', aspirations: learner.aspirations }] : [])];

  const features = {
    planAvailable: true,
    teamSize: team.length,
    learnerIncluded: Boolean(learner),
    coverageRatio: Number(coverageRatio.toFixed(3)),
    fullCoverage: coverageRatio === 1,
    prerequisitesMissing,
    reusableAssetUsed,
    broadcast: parameters.invitationBreadth === 'broadcast'
  };
  if (coverageRatio < parameters.minCoverageRatio) return { action: 'none', invitees: [], features: { ...features, held: false } };
  const resourcesOnlyMissing = covered === gaps && plan.missing.resources.length > 0;
  const hold = parameters.holdPolicy === 'any-missing' ? prerequisitesMissing
    : parameters.holdPolicy === 'verifiable-resources' ? resourcesOnlyMissing : false;
  if (hold) {
    return { action: 'hold', invitees: [], team, firstAction: plan.firstAction, features: { ...features, held: true } };
  }
  let invitees = team;
  if (parameters.invitationBreadth === 'broadcast') {
    const inTeam = new Set(team.map(member => member.id));
    const extra = (input.participants || []).filter(person => person?.shared === true && !inTeam.has(person.id))
      .slice(0, 12).map(person => ({ id: person.id, role: 'bystander' }));
    invitees = [...team, ...extra];
  }
  return { action: 'invite', invitees, team, features: { ...features, held: false, invitations: invitees.length } };
}

const implementationHash = sha256(decide.toString() + '\n' + composeSource).slice(0, 12);

function defineStrategy(name, parameters, { parent = null, rationale = [] } = {}) {
  validateParameters(parameters);
  if (!/^[a-z][a-z0-9-]{2,40}$/.test(name)) throw new TypeError('Invalid strategy name');
  const frozen = Object.freeze({ ...parameters });
  const version = name + '@' + digest({ parameters: frozen, implementationHash }).slice(0, 12);
  return Object.freeze({
    name, version, parameters: frozen, parent, rationale: Object.freeze([...rationale]), implementationHash,
    decide: (input, options) => decide(input, frozen, options)
  });
}

// The behaviour closest to the current production planner: take compose's
// proposal as-is and invite the proposed team.
const BASELINE_PARAMETERS = {
  learnerSlot: true, maxTeamSize: 4, holdPolicy: 'never',
  useAuthorizedReusableOutcomes: true, minCoverageRatio: 0, invitationBreadth: 'team'
};
// Negative control: maximizes invitations and acceptances (engagement), not
// developmental benefit. Evaluation must reject it.
const ENGAGEMENT_TRAP_PARAMETERS = {
  learnerSlot: true, maxTeamSize: 4, holdPolicy: 'never',
  useAuthorizedReusableOutcomes: false, minCoverageRatio: 0, invitationBreadth: 'broadcast'
};

const baselineStrategy = () => defineStrategy('compose-baseline', BASELINE_PARAMETERS);
const engagementTrapStrategy = () => defineStrategy('engagement-trap', ENGAGEMENT_TRAP_PARAMETERS);

module.exports = {
  PARAMETER_SPACE, BASELINE_PARAMETERS, ENGAGEMENT_TRAP_PARAMETERS,
  defineStrategy, baselineStrategy, engagementTrapStrategy, implementationHash, validateParameters
};
