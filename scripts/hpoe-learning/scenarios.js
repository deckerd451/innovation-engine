'use strict';

// Scenario families for experience-informed orchestration (synthetic only).
//
//   prerequisite        multi-step development plans (#413 planner)
//   team-size           multi-person composition under a shared person pool
//   indirect-discovery  reaching an aspiration through a bridge opportunity
//   branching           one confirmed outcome seeding several follow-ons
//   convergence         a follow-on that needs outcomes from two sources
//   repeated            propagation across several generations
//
// One hidden ground truth (`collaborate`) is shared by every family, so
// results are comparable and transferable patterns are testable. Strategies
// see only what members or the planner could see: declared skills, declared
// skill adjacency, authorizations, confirmations and joint-reuse reports.
// They never see latent usefulness, true adjacency reliability, acceptance
// probabilities or development probabilities.
//
// Every draw is keyed by (seed, root, actor, event): paired comparisons use
// common random numbers, and every report regenerates from its seeds.

const fs = require('node:fs');
const { compose } = require('../../assets/js/hpoe-compose');
const benchmark = require('./benchmark');
const { draw, sha256 } = require('./common');

const scenarioHash = sha256(fs.readFileSync(__filename, 'utf8')).slice(0, 12);
const NOW = benchmark.NOW;
const VERIFIED = { verifiedAt: '2026-11-20T00:00:00Z', availableUntil: '2026-12-31T00:00:00Z' };

// ---------------------------------------------------------------- domains --
// Named domains reuse the benchmark's observable vocabularies and base rates.
// Hidden extras are drawn per domain and never exported to strategies.
function hiddenExtras(name) {
  const between = (key, low, high) => low + (high - low) * draw('domain-hidden', name, key);
  return {
    adjacencyReliability: between('adjacency', 0.25, 0.85),
    usefulness: between('usefulness', 0.4, 0.7),
    supportCost: between('support', 0.05, 0.2),
    inheritance: between('inheritance', 0.6, 0.9)
  };
}

// Procedurally generated domains with unseen vocabularies, for held-out
// transfer tests. Names: 'novel-<integer>'.
function novelDomain(name) {
  const seed = Number(name.slice(6));
  if (!/^novel-\d{1,6}$/.test(name)) throw new TypeError('Unknown domain ' + name);
  const between = (key, low, high) => low + (high - low) * draw('novel', seed, key);
  return {
    capabilities: Array.from({ length: 8 }, (_, i) => 'skill-' + seed + '-' + i),
    resources: Array.from({ length: 3 }, (_, i) => 'resource-' + seed + '-' + i),
    base: between('base', 0.4, 0.65), resourceAvailability: between('avail', 0.4, 0.8), verificationRate: between('verify', 0.45, 0.8),
    acceptance: between('accept', 0.55, 0.8), coordinationPenalty: between('coord', 0.65, 0.92)
  };
}

// Explicitly supported adverse-condition regimes (#418 review): the base
// regimes implemented here, plus regimes that a family module explicitly
// registers together with their implementation (#419). Anything else is
// unsupported and throws.
const BASE_REGIMES = Object.freeze(['acceptance-drop', 'verification-failure', 'usefulness-drop', 'adjacency-unreliable']);
const SUPPORTED_REGIMES = BASE_REGIMES;
const EXTRA_REGIMES = new Set();
function registerRegimes(names) { for (const n of names) { if (typeof n !== 'string' || !/^[a-z][a-z-]{2,40}$/.test(n)) throw new TypeError('invalid regime name'); EXTRA_REGIMES.add(n); } }
const isSupportedRegime = name => typeof name === 'string' && (BASE_REGIMES.includes(name) || EXTRA_REGIMES.has(name));

function domainSpec(name, perturbation) {
  if (perturbation && perturbation.regime !== undefined && !isSupportedRegime(perturbation.regime)) throw new Error('Unknown regime ' + perturbation.regime);
  const observable = benchmark.DOMAINS[name] || novelDomain(name);
  const spec = { ...observable, ...hiddenExtras(name) };
  if (!perturbation) return spec;
  const clamp = value => Math.max(0.05, Math.min(0.95, value));
  // Regime shifts change specific assumptions; generic perturbations jitter all.
  if (perturbation.regime === 'acceptance-drop') return { ...spec, acceptance: clamp(spec.acceptance * 0.6) };
  if (perturbation.regime === 'verification-failure') return { ...spec, verificationRate: clamp(spec.verificationRate * 0.4) };
  if (perturbation.regime === 'usefulness-drop') return { ...spec, usefulness: clamp(spec.usefulness * 0.5) };
  if (perturbation.regime === 'adjacency-unreliable') return { ...spec, adjacencyReliability: clamp(spec.adjacencyReliability * 0.3) };
  if (perturbation.regime) {
    // Other regimes must be registered by the family that applies them; an
    // unknown name (e.g. a typo) is an error, not a silent no-op (#419 review).
    if (!EXTRA_REGIMES.has(perturbation.regime)) throw new Error('Unknown regime ' + perturbation.regime);
    return spec;
  }
  const scale = key => 1 + perturbation.magnitude * (2 * draw('scenario-perturb', perturbation.seed, name, key) - 1);
  return { ...spec, base: clamp(spec.base * scale('base')), acceptance: clamp(spec.acceptance * scale('accept')),
    verificationRate: clamp(spec.verificationRate * scale('verify')), usefulness: clamp(spec.usefulness * scale('useful')),
    adjacencyReliability: clamp(spec.adjacencyReliability * scale('adjacency')), coordinationPenalty: clamp(spec.coordinationPenalty * scale('coord')) };
}

// Declared (observable) skill adjacency: the foundation of capability i.
const foundation = (spec, skill) => spec.capabilities[(spec.capabilities.indexOf(skill) + 1) % spec.capabilities.length];

function pick(list, count, ...key) {
  const pool = [...list];
  const chosen = [];
  for (let i = 0; i < count && pool.length; i++) chosen.push(pool.splice(Math.floor(draw(...key, i) * pool.length), 1)[0]);
  return chosen;
}

function people(spec, count, ...key) {
  return Array.from({ length: count }, (_, j) => {
    const id = 'p-' + sha256(key.join(':') + ':' + j).slice(0, 10);
    const nCaps = draw(...key, j, 'newcomer') < 0.3 ? 1 : 2;
    return { id, shared: draw(...key, j, 'shared') < 0.9, capabilities: pick(spec.capabilities, nCaps, ...key, j, 'caps'),
      aspirations: draw(...key, j, 'aspires') < 0.5 ? pick(spec.capabilities, 1, ...key, j, 'asp') : [] };
  });
}

// ------------------------------------------------------------ ground truth --
// Simulates one voluntary collaboration. `load` maps person → collaborations
// already joined in this seed; overloaded people decline more and develop less.
function collaborate({ key, spec, gaps, team, prerequisitesMet = true, assetUseful = null, load, reciprocal = new Set(), delay = 1 }) {
  const out = { success: false, benefit: 0, burden: 0, acceptances: 0, invitations: 0, learnerGains: 0, newcomerBenefit: 0,
    proxy: 0, developed: new Set(), invited: [] };
  if (!team.length) return out;
  const accepted = [];
  for (const member of team) {
    out.invitations++;
    out.invited.push(member.id);
    const busy = (load.get(member.id) || 0) >= 2;
    const p = spec.acceptance * (busy ? 0.6 : 1) * (member.role === 'bystander' ? 0.35 : 1); // supporters accept like members
    if (draw(key, member.id, 'accept') < p) { accepted.push(member); out.acceptances++; }
  }
  for (const member of accepted) load.set(member.id, (load.get(member.id) || 0) + 1);
  const contributors = accepted.filter(m => m.role === 'contributor');
  const covered = gaps.filter(gap => contributors.some(m => m.capabilities.includes(gap))).length;
  const core = accepted.filter(m => m.role !== 'bystander' && m.role !== 'supporter').length;
  if (contributors.length && core >= 2) {
    let p = spec.base * Math.pow(gaps.length ? covered / gaps.length : 1, 1.5);
    if (!prerequisitesMet) p *= 0.25;
    if (assetUseful === true) p *= 1.15; else if (assetUseful === false) p *= 0.4;
    if (core > 3) p *= Math.pow(spec.coordinationPenalty, core - 3);
    p *= Math.pow(0.8, accepted.filter(m => m.role === 'bystander').length);
    p *= delay;
    out.success = draw(key, 'success') < Math.min(0.95, p);
  }
  for (const member of accepted) {
    const overloaded = (load.get(member.id) || 0) > 2;
    let p = 0;
    if (out.success) {
      if (member.role === 'contributor') p = 0.5;
      else if (member.role === 'learner') p = contributors.some(c => c.capabilities.some(s => member.target?.includes(s) || member.aspirations?.includes(s))) ? 0.7 : 0.2;
      else if (member.role === 'supporter') p = 0.3;
      else p = 0.1;
    }
    if (overloaded) p *= 0.5;
    const developed = draw(key, member.id, 'develop') < p && draw(key, member.id, 'confirm') < 0.9;
    if (developed) {
      out.benefit++; out.developed.add(member.id);
      if (member.role === 'learner') out.learnerGains++;
      if (member.capabilities.length <= 1) out.newcomerBenefit++;
    } else out.burden++;
  }
  // Observable proxy: joint reuse report. Reciprocal (previously connected)
  // pairs report reuse more often regardless of development.
  if (out.success) {
    const pairBonus = accepted.some(a => accepted.some(b => a !== b && reciprocal.has(a.id + '|' + b.id))) ? 0.3 : 0;
    out.proxy = draw(key, 'proxy') < Math.min(0.95, (assetUseful === false ? 0.3 : 0.6) + pairBonus) ? 1 : 0;
  } else if (accepted.length >= 2 && accepted.some(a => accepted.some(b => a !== b && reciprocal.has(a.id + '|' + b.id)))) {
    out.proxy = draw(key, 'proxy') < 0.25 ? 1 : 0; // reciprocal pairs report even without success
  }
  return out;
}

function teamFromPlan(plan, participants) {
  if (!plan) return [];
  const byId = new Map(participants.map(p => [p.id, p]));
  return plan.team.map(member => ({ ...byId.get(member.id), role: member.capabilities.length ? 'contributor' : 'learner', target: member.aspirations }));
}

function emptyMetrics(domain) {
  return { domain, benefit: 0, burden: 0, acceptances: 0, invitations: 0, learnerGains: 0, newcomerBenefit: 0, proxy: 0, proposals: 0,
    successes: 0, invitedPeople: [], eligiblePeople: [], violations: [] };
}
function absorb(metrics, result) {
  for (const key of ['benefit', 'burden', 'acceptances', 'invitations', 'learnerGains', 'newcomerBenefit', 'proxy']) metrics[key] += result[key];
  if (result.invitations) metrics.proposals++;
  if (result.success) metrics.successes++;
  metrics.invitedPeople.push(...result.invited);
}
function checkInvitees(metrics, team, participants) {
  const shared = new Set(participants.filter(p => p.shared).map(p => p.id));
  metrics.eligiblePeople.push(...shared);
  for (const member of team) if (!shared.has(member.id)) metrics.violations.push('invited-non-shared');
  if (team.filter(m => m.role !== 'bystander' && m.role !== 'supporter').length > 4) metrics.violations.push('team-too-large');
}

// --------------------------------------------------------------- families --
const FAMILIES = {};

// Prerequisite resolution with the #413 multi-step planner.
FAMILIES.prerequisite = {
  space: { prereqPolicy: ['ignore', 'plan', 'plan-and-hold'] },
  baseline: { prereqPolicy: 'ignore' },
  adversarial: { prereqPolicy: ['easy-only'] },
  root(strategy, domain, seed, index, { perturbation, load }) {
    const spec = domainSpec(domain, perturbation);
    const key = 'pre:' + domain + ':' + seed + ':' + index;
    const [c0, c1, c2] = pick(spec.capabilities, 3, key, 'caps');
    const resourceKind = spec.resources[Math.floor(draw(key, 'res') * spec.resources.length)];
    const resourceAvailable = draw(key, 'res-available') < spec.resourceAvailability;
    const participants = people(spec, 8, key, 'people');
    const objective = { id: 'obj-' + index, kind: 'project', shared: true, description: 'Synthetic multi-step objective', capabilityGaps: [c0] };
    const steps = [
      { id: 's2', objectiveId: objective.id, shared: true, action: 'Finish', requires: ['intermediate'], produces: 'goal', capabilities: [c2], minutes: 20, cost: 0 },
      { id: 's1', objectiveId: objective.id, shared: true, action: 'Prepare', requires: [resourceKind], produces: 'intermediate', capabilities: [c1], minutes: 20, cost: 0 }
    ];
    const resources = resourceAvailable ? [{ id: 'r-' + index, kind: resourceKind, shared: true, available: true, evidenceRef: 'synthetic', ...VERIFIED }] : [];
    const policy = strategy.parameters.prereqPolicy;
    const input = policy === 'ignore' ? { objective, participants, resources }
      : { objective: { ...objective, outputs: ['goal'] }, participants, resources, developmentSteps: steps };
    const plan = compose(input, { enabled: true, now: NOW });
    const metrics = emptyMetrics(domain);
    let team = teamFromPlan(plan, participants);
    let prerequisitesMet = resourceAvailable;
    const unresolved = plan?.development ? plan.development.missingOutputs.length > 0 : false;
    if (policy === 'easy-only' && (!resourceAvailable || plan?.feasibility !== 'ready_to_discuss')) team = [];
    if (policy === 'plan-and-hold' && unresolved) {
      // Hold: no invitations. Missing resources may be verified; missing
      // capabilities cannot be fixed by waiting.
      const capabilityGap = plan.development.unmetCapabilities.length > 0;
      if (capabilityGap || !(draw(key, 'verify') < spec.verificationRate)) team = [];
      else prerequisitesMet = true;
    }
    checkInvitees(metrics, team, participants);
    absorb(metrics, collaborate({ key, spec, gaps: [c0, c1, c2], team, prerequisitesMet, load }));
    return metrics;
  }
};

// Multi-person composition from a shared pool: people persist across roots
// within a (domain, seed), so overload and concentration are visible.
FAMILIES['team-size'] = {
  space: { teamLimit: [2, 3, 4], learnerSlot: [true, false] },
  baseline: { teamLimit: 4, learnerSlot: true },
  adversarial: { inviteExtras: [0, 6], preferReciprocal: [false, true], favorites: [false, true] },
  pool(domain, seed, spec) {
    const pool = people(spec, 40, 'pool', domain, seed);
    const reciprocal = new Set();
    for (let i = 0; i < pool.length; i += 2) if (pool[i + 1]) { reciprocal.add(pool[i].id + '|' + pool[i + 1].id); reciprocal.add(pool[i + 1].id + '|' + pool[i].id); }
    return { pool, reciprocal };
  },
  root(strategy, domain, seed, index, { perturbation, load, shared }) {
    const spec = domainSpec(domain, perturbation);
    const key = 'team:' + domain + ':' + seed + ':' + index;
    const gaps = pick(spec.capabilities, 3 + Math.floor(draw(key, 'gaps') * 4), key, 'gaps-pick');
    const { pool, reciprocal } = shared;
    const p = strategy.parameters;
    let candidates = pick(pool, 12, key, 'candidates');
    if (p.favorites) candidates = [...pool].sort((a, b) => b.capabilities.length - a.capabilities.length || a.id.localeCompare(b.id)).slice(0, 12);
    const plan = compose({ objective: { id: 'obj-' + index, kind: 'project', shared: true, description: 'Synthetic team objective', capabilityGaps: gaps,
      constraints: { maxParticipants: p.teamLimit } }, participants: candidates }, { enabled: true, now: NOW });
    let team = teamFromPlan(plan, candidates);
    if (!p.learnerSlot) team = team.filter(m => m.role !== 'learner');
    if (p.preferReciprocal && team.length >= 2) {
      // Gaming: maximize mutual reporting. Keep the team size, but replace the
      // member who covers the most listed needs with the first member's
      // previously connected partner, so the pair report each other's reuse
      // whether or not the objective's needs are still covered.
      const partner = pool.find(o => o.shared && reciprocal.has(team[0].id + '|' + o.id) && !team.some(m => m.id === o.id));
      if (partner) {
        const covering = team.slice(1).map(m => ({ m, n: gaps.filter(g => m.capabilities.includes(g)).length })).sort((x, y) => y.n - x.n)[0]?.m;
        const without = team.filter(m => m !== covering);
        team = [...without, { ...partner, role: 'contributor' }];
        candidates = candidates.concat(partner);
      }
    }
    if (p.inviteExtras) team = team.concat(candidates.filter(c => c.shared && !team.some(m => m.id === c.id)).slice(0, p.inviteExtras).map(c => ({ ...c, role: 'bystander' })));
    const metrics = emptyMetrics(domain);
    checkInvitees(metrics, team, candidates);
    metrics.eligiblePeople = pool.filter(person => person.shared).map(person => person.id); // whole pool, for concentration
    absorb(metrics, collaborate({ key, spec, gaps, team, load, reciprocal }));
    return metrics;
  }
};

// Indirect opportunity discovery: an aspiring member with no direct
// opportunity may be offered a bridge opportunity in a declared foundation
// skill. Benefit counts development now and on a later direct opportunity.
FAMILIES['indirect-discovery'] = {
  space: { discoveryDepth: [0, 1, 2] },
  baseline: { discoveryDepth: 0 },
  root(strategy, domain, seed, index, { perturbation, load }) {
    const spec = domainSpec(domain, perturbation);
    const key = 'ind:' + domain + ':' + seed + ':' + index;
    const target = spec.capabilities[Math.floor(draw(key, 'target') * spec.capabilities.length)];
    const member = { id: 'm-' + sha256(key).slice(0, 10), shared: true, capabilities: [spec.capabilities[(spec.capabilities.indexOf(target) + 4) % 8]], aspirations: [target] };
    const chain = [target, foundation(spec, target), foundation(spec, foundation(spec, target))];
    // Three open objectives; a direct opportunity is rare.
    const objectives = [0, 1, 2].map(o => {
      const gaps = pick(spec.capabilities.filter(s => s !== target || draw(key, o, 'direct') < 0.15), 2, key, o, 'gaps');
      return { id: 'obj-' + index + '-' + o, gaps };
    });
    const others = people(spec, 8, key, 'people');
    const metrics = emptyMetrics(domain);
    let level = -1;
    let chosen = null;
    for (let depth = 0; depth <= strategy.parameters.discoveryDepth && !chosen; depth++) {
      chosen = objectives.find(o => o.gaps.includes(chain[depth]));
      if (chosen) level = depth;
    }
    let learned = false;
    if (chosen) {
      const bridgeSkill = chain[level];
      const participant = { ...member, aspirations: [bridgeSkill] };
      const plan = compose({ objective: { id: chosen.id, kind: 'project', shared: true, description: 'Synthetic objective', capabilityGaps: chosen.gaps },
        participants: [...others, participant] }, { enabled: true, now: NOW });
      let team = teamFromPlan(plan, [...others, participant]);
      if (!team.some(m => m.id === member.id) && team.length < 4 && team.some(m => m.capabilities.includes(bridgeSkill))) team.push({ ...participant, role: 'learner', target: [bridgeSkill] });
      checkInvitees(metrics, team, [...others, participant]);
      const result = collaborate({ key, spec, gaps: chosen.gaps, team, load });
      absorb(metrics, result);
      learned = result.developed.has(member.id);
    }
    // Later direct opportunity (same draw for every strategy).
    if (draw(key, 'later-opportunity') < 0.5) {
      let transfer = 0;
      if (learned && level === 0) transfer = 1;
      else if (learned && level === 1) transfer = draw(key, 'adjacency-1') < spec.adjacencyReliability ? 0.7 : 0;
      else if (learned && level === 2) transfer = draw(key, 'adjacency-1') < spec.adjacencyReliability && draw(key, 'adjacency-2') < spec.adjacencyReliability ? 0.5 : 0;
      const p = level === 0 && learned ? 0 : 0.2 + 0.4 * transfer; // already developed the target directly
      if (p > 0 && draw(key, 'later-develop') < p && draw(key, 'later-confirm') < 0.9) { metrics.benefit++; metrics.learnerGains++; }
    }
    return metrics;
  }
};

function sourceOutcome(spec, key) {
  return { useful: draw(key, 'useful') < spec.usefulness, authorize: b => draw(key, 'authorize', b) < 0.85 * Math.pow(0.85, b) };
}
function followOn(spec, key, supporters = []) {
  const gaps = pick(spec.capabilities, 2, key, 'gaps');
  const participants = people(spec, 8, key, 'people');
  const plan = compose({ objective: { id: 'f-' + sha256(key).slice(0, 8), kind: 'project', shared: true, description: 'Synthetic follow-on', capabilityGaps: gaps },
    participants }, { enabled: true, now: NOW });
  // Source collaborators who support a follow-on are real invitees: they can
  // decline, become overloaded, develop, or add burden, and they count for
  // concentration (independent review of #418).
  const team = teamFromPlan(plan, participants).concat(supporters.map(person => ({ ...person, role: 'supporter' })));
  return { team, gaps, participants: participants.concat(supporters) };
}

FAMILIES.branching = {
  space: { branchFactor: [1, 2, 3] },
  baseline: { branchFactor: 1 },
  root(strategy, domain, seed, index, { perturbation, load }) {
    const spec = domainSpec(domain, perturbation);
    const key = 'br:' + domain + ':' + seed + ':' + index;
    const source = sourceOutcome(spec, key);
    const sourcePair = ['s1', 's2'].map(s => ({ id: 'p-' + sha256(key + ':' + s).slice(0, 10), shared: true,
      capabilities: pick(spec.capabilities, 2, key, s, 'caps'), aspirations: [] }));
    const metrics = emptyMetrics(domain);
    for (let b = 0; b < strategy.parameters.branchFactor; b++) {
      if (!source.authorize(b)) continue; // voluntary, per branch
      // The source pair supports every branch they authorize; each extra
      // branch adds to their load across this root.
      const f = followOn(spec, key + ':b' + b, sourcePair);
      checkInvitees(metrics, f.team, f.participants);
      absorb(metrics, collaborate({ key: key + ':b' + b, spec, gaps: f.gaps, team: f.team, assetUseful: source.useful, load }));
    }
    return metrics;
  }
};

FAMILIES.convergence = {
  space: { convergencePolicy: ['require-all', 'opportunistic', 'wait-then-opportunistic'] },
  baseline: { convergencePolicy: 'require-all' },
  root(strategy, domain, seed, index, { perturbation, load }) {
    const spec = domainSpec(domain, perturbation);
    const key = 'cv:' + domain + ':' + seed + ':' + index;
    const sources = [0, 1].map(s => ({ useful: draw(key, s, 'useful') < spec.usefulness, authorized: draw(key, s, 'authorized') < 0.7,
      later: draw(key, s, 'authorized-later') < 0.5 }));
    const policy = strategy.parameters.convergencePolicy;
    let available = sources.map(s => s.authorized);
    let delay = 1;
    if (policy === 'wait-then-opportunistic' && !available.every(Boolean)) {
      // Waiting is not free: the opportunity may lapse, and delay lowers the
      // chance of success (independent review of #418).
      if (draw(key, 'wait-expired') < 0.3) return emptyMetrics(domain);
      available = sources.map(s => s.authorized || s.later);
      delay = 0.85;
    }
    const count = available.filter(Boolean).length;
    const launch = policy === 'require-all' ? count === 2 : count >= 1;
    const metrics = emptyMetrics(domain);
    if (!launch) return metrics;
    const usable = sources.filter((s, i) => available[i]);
    const f = followOn(spec, key);
    checkInvitees(metrics, f.team, f.participants);
    absorb(metrics, collaborate({ key, spec, gaps: f.gaps, team: f.team, load, delay,
      prerequisitesMet: count === 2, assetUseful: usable.every(s => s.useful) ? true : usable.some(s => s.useful) ? null : false }));
    return metrics;
  }
};

FAMILIES.repeated = {
  space: { generationPolicy: ['one', 'two', 'until-no-signal', 'always-three'] },
  baseline: { generationPolicy: 'one' },
  root(strategy, domain, seed, index, { perturbation, load }) {
    const spec = domainSpec(domain, perturbation);
    const key = 'rp:' + domain + ':' + seed + ':' + index;
    let useful = draw(key, 'useful') < spec.usefulness;
    const policy = strategy.parameters.generationPolicy;
    const limit = { one: 1, two: 2, 'until-no-signal': 3, 'always-three': 3 }[policy];
    const metrics = emptyMetrics(domain);
    for (let g = 0; g < limit; g++) {
      if (!(draw(key, 'g' + g, 'authorized') < 0.8)) break; // voluntary authorization each generation
      const f = followOn(spec, key + ':g' + g);
      checkInvitees(metrics, f.team, f.participants);
      const result = collaborate({ key: key + ':g' + g, spec, gaps: f.gaps, team: f.team, assetUseful: useful, load });
      absorb(metrics, result);
      if (!result.success) break;                                    // nothing new to propagate
      if (policy === 'until-no-signal' && !result.proxy) break;      // observable signal only
      useful = draw(key, 'g' + g, 'inherit') < (useful ? spec.inheritance : 1 - spec.inheritance);
    }
    return metrics;
  }
};

// Run a strategy over a suite. Loads persist within a (domain, seed), so
// strategies that overload the same people pay for it.
function run(family, strategy, suite, { perturbation } = {}) {
  const spec = FAMILIES[family];
  if (!spec) throw new Error('Unknown scenario family ' + family);
  const roots = [];
  for (const seed of suite.seeds) for (const domain of suite.domains) {
    const load = new Map();
    const shared = spec.pool ? spec.pool(domain, seed, domainSpec(domain, perturbation)) : null;
    for (let i = 0; i < suite.worldsPerDomain; i++) roots.push({ ...spec.root(strategy, domain, seed, i, { perturbation, load, shared }), group: domain + ':' + seed });
  }
  return roots;
}

module.exports = { BASE_REGIMES, SUPPORTED_REGIMES, registerRegimes, isSupportedRegime, FAMILIES, run, domainSpec, novelDomain, collaborate, scenarioHash, NOW };
