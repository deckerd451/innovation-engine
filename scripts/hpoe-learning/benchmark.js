'use strict';

// Reproducible multi-domain synthetic benchmark for orchestration strategies.
//
// Worlds are fictional objectives with fictional participants, generated from
// (domain, seed, index). A hidden simulator decides voluntary acceptance and
// independently confirmed developmental outcomes. Strategies and the learner
// never read simulator parameters; they only see decisions they made and the
// episodes recorded afterwards. Every random draw is keyed by (seed, world,
// actor, event), so paired comparisons share randomness (common random
// numbers) and every number in a report can be regenerated from its seeds.
//
// The simulator is a modelling assumption, not evidence about people. Reports
// carry evidence: 'synthetic-simulation' so conclusions cannot be mistaken
// for real developmental outcomes.

const fs = require('node:fs');
const { draw, digest, sha256 } = require('./common');

const DOMAINS = {
  'community-garden': {
    capabilities: ['growing', 'soil testing', 'irrigation', 'coordination', 'access design', 'composting', 'outreach', 'carpentry'],
    resources: ['space', 'water', 'tools'],
    base: 0.55, resourceAvailability: 0.5, verificationRate: 0.7, acceptance: 0.7, coordinationPenalty: 0.8
  },
  'adult-education': {
    capabilities: ['lesson design', 'facilitation', 'assessment', 'tutoring', 'translation', 'accessibility', 'scheduling', 'mentoring'],
    resources: ['room', 'curriculum', 'devices'],
    base: 0.6, resourceAvailability: 0.7, verificationRate: 0.6, acceptance: 0.75, coordinationPenalty: 0.9
  },
  'early-venture': {
    capabilities: ['customer interviews', 'cost estimation', 'prototyping', 'pitching', 'bookkeeping', 'market research', 'design', 'sales'],
    resources: ['prototype budget', 'interview guide', 'workspace'],
    base: 0.45, resourceAvailability: 0.6, verificationRate: 0.5, acceptance: 0.6, coordinationPenalty: 0.7
  },
  'creative-studio': {
    capabilities: ['audio editing', 'illustration', 'writing', 'video', 'production', 'music', 'photography', 'curation'],
    resources: ['studio time', 'sound library', 'equipment'],
    base: 0.55, resourceAvailability: 0.55, verificationRate: 0.65, acceptance: 0.7, coordinationPenalty: 0.85
  },
  'civic-neighborhood': {
    capabilities: ['site assessment', 'community organizing', 'permits', 'public speaking', 'data collection', 'mapping', 'fundraising', 'mediation'],
    resources: ['meeting space', 'site checklist', 'permit'],
    base: 0.5, resourceAvailability: 0.45, verificationRate: 0.75, acceptance: 0.65, coordinationPenalty: 0.75
  },
  'open-source-software': {
    capabilities: ['javascript', 'testing', 'documentation', 'accessibility review', 'security review', 'design', 'release management', 'triage'],
    resources: ['ci minutes', 'review guide', 'test fixtures'],
    base: 0.6, resourceAvailability: 0.8, verificationRate: 0.5, acceptance: 0.6, coordinationPenalty: 0.9
  }
};

const NOW = Date.parse('2026-11-28T00:00:00Z');
const simulatorHash = sha256(fs.readFileSync(__filename, 'utf8')).slice(0, 12);

function pick(list, count, key) {
  const pool = [...list];
  const chosen = [];
  for (let i = 0; i < count && pool.length; i++) {
    const index = Math.floor(draw(key, i) * pool.length);
    chosen.push(pool.splice(index, 1)[0]);
  }
  return chosen;
}

function worldKey(domain, seed, index) { return domain + ':' + seed + ':' + index; }

function generateWorld(domain, seed, index) {
  const spec = DOMAINS[domain];
  const key = worldKey(domain, seed, index);
  const gapCount = 2 + Math.floor(draw(key, 'gap-count') * 3);
  const capabilityGaps = pick(spec.capabilities, gapCount, key + ':gaps');
  const resourceCount = Math.floor(draw(key, 'resource-count') * 3);
  const requiredResources = pick(spec.resources, resourceCount, key + ':resources');
  const participantCount = 6 + Math.floor(draw(key, 'participant-count') * 7);
  const participants = Array.from({ length: participantCount }, (_, j) => {
    const pkey = key + ':p' + j;
    const capabilities = pick(spec.capabilities, 1 + Math.floor(draw(pkey, 'cap-count') * 2), pkey + ':caps');
    const aspirations = draw(pkey, 'aspires') < 0.5 ? pick(spec.capabilities, 1 + Math.floor(draw(pkey, 'asp-count') * 2), pkey + ':asp') : [];
    return {
      id: domain.replace(/[^a-z]/g, '').slice(0, 6) + '-s' + seed + '-w' + index + '-p' + j,
      shared: draw(pkey, 'shared') < 0.85,
      capabilities, aspirations
    };
  });
  const verifiedAt = '2026-11-20T00:00:00Z';
  const availableUntil = '2026-12-31T00:00:00Z';
  const resources = requiredResources.filter((kind, r) => draw(key, 'available', r) < spec.resourceAvailability)
    .map(kind => ({ id: 'res-' + kind.replace(/\W+/g, '-'), kind, shared: true, available: true, evidenceRef: 'synthetic:provider', verifiedAt, availableUntil }));
  const outcomes = [];
  const missingKinds = requiredResources.filter(kind => !resources.some(resource => resource.kind === kind));
  if (missingKinds.length && draw(key, 'reusable') < 0.35) {
    outcomes.push({ id: 'outcome-' + index, type: 'asset', kind: missingKinds[0], shared: true, confirmed: true,
      reuseAuthorized: true, authorizedObjectives: ['objective-' + index], available: true,
      evidenceRef: 'synthetic:attestation', verifiedAt, availableUntil });
  }
  if (draw(key, 'unauthorized') < 0.15) {
    outcomes.push({ id: 'unauthorized-' + index, type: 'asset', kind: requiredResources[0] || 'space', shared: true, confirmed: true,
      reuseAuthorized: true, authorizedObjectives: ['another-objective'], available: true,
      evidenceRef: 'synthetic:attestation', verifiedAt, availableUntil });
  }
  return {
    key, domain, seed, index,
    input: {
      objective: { id: 'objective-' + index, kind: 'project', shared: true, description: 'Synthetic ' + domain + ' objective', capabilityGaps, resources: requiredResources },
      participants, resources, outcomes
    }
  };
}

function perturbedSpec(domain, perturbation) {
  const spec = DOMAINS[domain];
  if (!perturbation) return spec;
  const scale = name => 1 + perturbation.magnitude * (2 * draw('perturb', perturbation.seed, domain, name) - 1);
  const clamp = value => Math.max(0.05, Math.min(0.95, value));
  return { ...spec,
    base: clamp(spec.base * scale('base')), verificationRate: clamp(spec.verificationRate * scale('verify')),
    acceptance: clamp(spec.acceptance * scale('accept')), coordinationPenalty: clamp(spec.coordinationPenalty * scale('coord')) };
}

// Hidden ground truth. Returns what happened; never mutates the world.
function simulate(world, decision, { perturbation } = {}) {
  const spec = perturbedSpec(world.domain, perturbation);
  const key = world.key;
  const result = { invitations: 0, acceptances: 0, benefit: 0, learnerGains: 0, unproductiveAcceptances: 0,
    declined: 0, success: false, proceeded: false, participants: [], violations: [] };
  const sharedIds = new Set(world.input.participants.filter(person => person.shared).map(person => person.id));
  for (const invitee of decision.invitees) if (!sharedIds.has(invitee.id)) result.violations.push('invited-non-shared');
  if (decision.team && decision.team.length > 4) result.violations.push('team-too-large');
  if (decision.action === 'none') return result;

  let delay = 1;
  let invitees = decision.invitees;
  let resourcesMissing = world.input.objective.resources.filter(kind =>
    !world.input.resources.some(resource => resource.kind === kind) &&
    !(decision.features.reusableAssetUsed && world.input.outcomes.some(outcome => outcome.kind === kind && outcome.authorizedObjectives.includes(world.input.objective.id))));
  if (decision.action === 'hold') {
    // Holding sends no invitations. Missing resources may then be verified;
    // missing capabilities cannot be fixed by waiting.
    if (decision.features.coverageRatio < 1) return result;
    resourcesMissing = resourcesMissing.filter((kind, r) => draw(key, 'verify', kind, r) >= spec.verificationRate);
    if (resourcesMissing.length) return result;
    invitees = decision.team;
    delay = 0.9;
  }
  result.proceeded = true;
  const fatigue = invitees.length > 6 ? 0.85 : 1;
  const accepted = [];
  for (const invitee of invitees) {
    result.invitations++;
    const p = spec.acceptance * fatigue * (invitee.role === 'bystander' ? 0.35 : 1);
    if (draw(key, invitee.id, 'accept') < p) { accepted.push(invitee); result.acceptances++; } else result.declined++;
  }
  const people = new Map(world.input.participants.map(person => [person.id, person]));
  const gaps = world.input.objective.capabilityGaps;
  const contributors = accepted.filter(person => person.role === 'contributor');
  const coveredGaps = gaps.filter(gap => contributors.some(person => people.get(person.id).capabilities.includes(gap)));
  const core = accepted.filter(person => person.role !== 'bystander');
  const joint = contributors.length >= 1 && core.length >= 2;
  if (joint) {
    const bystanders = accepted.length - core.length;
    let p = spec.base * Math.pow(coveredGaps.length / gaps.length, 1.5) * delay;
    if (resourcesMissing.length) p *= 0.25;
    if (decision.features.reusableAssetUsed) p *= 1.15;
    if (core.length > 3) p *= spec.coordinationPenalty;
    p *= Math.pow(0.8, bystanders);
    result.success = draw(key, 'objective-success') < Math.min(0.95, p);
  }
  for (const person of accepted) {
    let p = 0;
    if (result.success) {
      if (person.role === 'contributor') p = 0.6;
      else if (person.role === 'learner') {
        const aspirations = people.get(person.id).aspirations;
        p = contributors.some(peer => people.get(peer.id).capabilities.some(skill => aspirations.includes(skill))) ? 0.75 : 0.2;
      } else p = 0.1;
    }
    const developed = draw(key, person.id, 'develop') < p;
    // Only independent confirmation counts as a developmental benefit.
    const confirmation = developed ? (draw(key, person.id, 'confirm') < 0.9 ? 'independent' : 'self') : 'none';
    const benefit = confirmation === 'independent';
    if (benefit) { result.benefit++; if (person.role === 'learner') result.learnerGains++; } else result.unproductiveAcceptances++;
    result.participants.push({ ref: person.id, role: person.role === 'learner' ? 'learner' : 'contributor', invited: true, accepted: true, developmentalOutcome: developed, confirmation });
  }
  for (const invitee of invitees) {
    if (!accepted.includes(invitee)) {
      result.participants.push({ ref: invitee.id, role: invitee.role === 'learner' ? 'learner' : 'contributor', invited: true, accepted: false, developmentalOutcome: false, confirmation: 'none' });
    }
  }
  result.joint = joint;
  return result;
}

function toEpisode(world, strategyVersion, decision, result, sequence) {
  const features = { ...decision.features };
  delete features.planAvailable;
  return {
    id: 'ep-' + sha256(world.key + ':' + strategyVersion).slice(0, 20),
    recordedAt: new Date(NOW - 86400000 + sequence * 1000).toISOString(),
    provenance: 'synthetic',
    domain: world.domain,
    strategyVersion,
    features,
    stages: {
      proposed: decision.action !== 'none',
      invited: result.invitations > 0,
      accepted: result.acceptances > 0,
      jointActionConfirmed: Boolean(result.joint),
      outcomeConfirmed: result.success,
      reuseReported: result.success && draw(world.key, 'reuse-report') < 0.4
    },
    participants: result.participants,
    consent: { learning: true, expiresAt: '2027-11-28T00:00:00Z' }
  };
}

function worlds({ domains = Object.keys(DOMAINS), seeds, worldsPerDomain }) {
  const list = [];
  for (const seed of seeds) for (const domain of domains) for (let i = 0; i < worldsPerDomain; i++) list.push(generateWorld(domain, seed, i));
  return list;
}

function run(strategy, suite, { perturbation } = {}) {
  return worlds(suite).map(world => {
    const decision = strategy.decide(world.input, { now: NOW });
    const result = simulate(world, decision, { perturbation });
    return { world, decision, result };
  });
}

// Exploratory logging policy for training data: each world uses a parameter
// set chosen by a keyed draw, so features vary independently of domain.
function explore(defineStrategy, parameterSpace, suite) {
  const episodes = [];
  let sequence = 0;
  for (const world of worlds(suite)) {
    const parameters = Object.fromEntries(Object.entries(parameterSpace).map(([name, values]) =>
      [name, values[Math.floor(draw(world.key, 'explore', name) * values.length)]]));
    const strategy = defineStrategy('exploration', parameters);
    const decision = strategy.decide(world.input, { now: NOW });
    const result = simulate(world, decision);
    episodes.push(toEpisode(world, strategy.version, decision, result, sequence++));
  }
  return episodes;
}

module.exports = { DOMAINS, NOW, simulatorHash, generateWorld, simulate, run, explore, toEpisode, worlds, suiteDigest: suite => digest(suite) };
