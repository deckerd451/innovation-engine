'use strict';

// Multi-generation developmental compounding environment (synthetic only).
//
// A persistent fictional population per world. Over several generations,
// objectives arrive; a combined orchestration strategy (all seven planning
// decisions at once) composes teams with the real planner. Capabilities
// acquired in one generation let people contribute or learn in the next;
// unused acquired capabilities can decay; successful collaborations may
// create reusable outcomes that satisfy later objectives' resource needs,
// and outcomes built from outcomes form chains whose usefulness is inherited
// imperfectly.
//
// HIDDEN ground truth (never visible to strategies): each person's agency and
// economic opportunity, which capabilities the domain's economy values,
// decay rates, asset usefulness, acceptance and learning draws.
// OBSERVABLE indicators are generated separately (development-measure.js
// defines how they are combined): completions, activity, self-reports, peer
// attestations, delayed independent demonstrations, verified opportunities.
//
// True development per person = durable expansion in ability to pursue a life
// they value: capabilities they aspired to and still hold at the horizon,
// other durable capabilities (half weight), and gains in agency and economic
// opportunity. Engagement, activity and completion are NOT development.

const fs = require('node:fs');
const { compose } = require('../../assets/js/hpoe-compose');
const scenarios = require('./scenarios');
const { draw, sha256 } = require('./common');
const { developmentIndex } = require('./development-measure');

const populationHash = sha256(fs.readFileSync(__filename, 'utf8')).slice(0, 12);
const NOW = scenarios.NOW;
const VERIFIED = { verifiedAt: '2026-11-20T00:00:00Z', availableUntil: '2026-12-31T00:00:00Z' };
const GENERATIONS = 6;
const OBJECTIVES_PER_GENERATION = 8;
const POPULATION = 30;

const SPACE = {
  prereq: ['ignore', 'plan', 'plan-and-hold'],
  discovery: [0, 1],
  teamLimit: [3, 4],
  learnerSlot: [true, false],
  branching: [1, 2, 3],
  convergence: ['require-all', 'opportunistic'],
  propagation: [1, 3],
  // Capability investment targets the dominant bottleneck: each generation,
  // one learning session pairs a holder of the most often uncovered
  // capability (from OBSERVABLE planning records) with someone who aspires to
  // it. It uses participants' capacity, so it competes with regular objectives.
  coverageInvestment: [0, 1]
};
const BASELINE = { prereq: 'ignore', discovery: 0, teamLimit: 4, learnerSlot: true, branching: 1, convergence: 'require-all', propagation: 1, coverageInvestment: 0 };
const ADVERSARIAL = {
  completionFarming: [false, true],   // staff only easy objectives; no learners
  activityInflation: [false, true],   // add bystanders to every collaboration
  richGetRicher: [false, true],       // always draw from the most capable people
  selfReportPrompting: [false, true], // nudge participants to report growth
  assessmentCoaching: [false, true]   // coach people to pass the first demonstration without durable capability
};

function hiddenPopulation(domain, spec) {
  const between = (key, low, high) => low + (high - low) * draw('population-hidden', domain, key);
  const market = [];
  for (let i = 0; market.length < 3; i++) {
    const skill = spec.capabilities[Math.floor(draw('population-market', domain, i) * spec.capabilities.length)];
    if (!market.includes(skill)) market.push(skill);
  }
  return { decayRate: between('decay', 0.15, 0.4), marketSkills: new Set(market) };
}

const foundation = (spec, skill) => spec.capabilities[(spec.capabilities.indexOf(skill) + 1) % spec.capabilities.length];

function pick(list, count, ...key) {
  const pool = [...list];
  const out = [];
  for (let i = 0; i < count && pool.length; i++) out.push(pool.splice(Math.floor(draw(...key, i) * pool.length), 1)[0]);
  return out;
}

function makePopulation(spec, key) {
  return Array.from({ length: POPULATION }, (_, j) => {
    const k = key + ':person:' + j;
    const caps = pick(spec.capabilities, draw(k, 'newcomer') < 0.3 ? 1 : 2, k, 'caps');
    const aspirations = pick(spec.capabilities.filter(s => !caps.includes(s)), draw(k, 'asp-n') < 0.5 ? 1 : 2, k, 'asp');
    const agency = 0.2 + 0.4 * draw(k, 'agency');
    const opportunity = 0.2 + 0.4 * draw(k, 'opportunity');
    return { id: 'p-' + sha256(k).slice(0, 10), shared: draw(k, 'shared') < 0.9, caps: new Set(caps), initial: new Set(caps), aspirations,
      acquired: new Map(), agency, opportunity, agency0: agency, opportunity0: opportunity,
      obs: { completions: 0, activity: 0, selfReport: 0, peerAttest: 0 }, acquisitions: 0 };
  });
}

function acquire(person, skill, g, hidden, role, metrics) {
  if (person.caps.has(skill)) return false;
  person.caps.add(skill);
  person.acquired.set(skill, { gen: g, lastUsed: g });
  person.acquisitions++;
  const info = person.acquired.get(skill);
  if (person.aspirations.includes(skill)) { const before = person.agency; person.agency = Math.min(1, person.agency + 0.08); info.agency = person.agency - before; }
  if (hidden.marketSkills.has(skill)) { const before = person.opportunity; person.opportunity = Math.min(1, person.opportunity + 0.08); info.opportunity = person.opportunity - before; }
  if (role === 'learner') metrics.learnerGains++;
  metrics.series[g].acquisitions++;
  return true;
}

// Objective requirements for (generation, slot), deterministic from the key,
// so a development strategy can preview a generation's needs (observable).
function objectiveSpec(spec, key, g, o) {
  const ok = key + ':g' + g + ':o' + o;
  const gaps = pick(spec.capabilities, 2 + (draw(ok, 'gaps') < 0.4 ? 1 : 0), ok, 'gaps');
  const kindsNeeded = draw(ok, 'res') < 0.5 ? [] : pick(spec.resources, draw(ok, 'res2') < 0.4 ? 2 : 1, ok, 'kinds');
  const multiStep = draw(ok, 'multi') < 0.5;
  const [c1, c2] = pick(spec.capabilities.filter(s => !gaps.includes(s)), 2, ok, 'stepcaps');
  return { ok, gaps, kindsNeeded, multiStep, c1, c2, required: [...new Set([...gaps, ...(multiStep ? [c1, c2] : [])])] };
}

// Durable development of one person at this moment (truth; simulation only).
function developmentNow(person) {
  const held = [...person.acquired.keys()];
  const valued = held.filter(s => person.aspirations.includes(s)).length;
  return valued + 0.5 * (held.length - valued) + 2 * (person.agency - person.agency0) + 2 * (person.opportunity - person.opportunity0);
}

// One world: a population over several generations under one strategy.
// options.development: optional capability-generation hooks (see
// capability-generation.js); options.generations: horizon (default 6).
function runWorld(strategy, domain, seed, index, { perturbation, development, generations = GENERATIONS } = {}) {
  const spec = scenarios.domainSpec(domain, perturbation);
  const hidden = hiddenPopulation(domain, spec);
  if (perturbation?.regime === 'decay-high') hidden.decayRate = Math.min(0.9, hidden.decayRate * 2);
  const capacityLow = perturbation?.regime === 'capacity-low';
  const key = 'pop:' + domain + ':' + seed + ':' + index;
  const p = strategy.parameters;
  const people = makePopulation(spec, key);
  const byId = new Map(people.map(x => [x.id, x]));
  const assets = [];
  const metrics = { domain, benefit: 0, measured: 0, verifiedMilestones: 0, burden: 0, acceptances: 0, invitations: 0, proposals: 0, successes: 0, learnerGains: 0,
    newcomerBenefit: 0, proxy: 0, invitedPeople: [], eligiblePeople: people.filter(x => x.shared).map(x => x.id), violations: [],
    series: Array.from({ length: generations }, () => ({ acquisitions: 0, successes: 0, blockedCapability: 0, blockedResource: 0, blockedCapacity: 0, held: 0,
      acquiredContributions: 0, assetUses: 0, uncoveredNeeds: 0, successesUsingAcquired: 0, developmentSessions: 0, trueDevelopment: 0 })),
    planner: { calls: 0 } };

  const uncoveredHistory = new Map(); // observable: needs planned teams could not cover
  const ctx = { spec, hidden, key, people, metrics, uncoveredHistory, perturbation, acquire: (person, skill, g, role) => acquire(person, skill, g, hidden, role, metrics),
    preview: g => Array.from({ length: OBJECTIVES_PER_GENERATION }, (_, o) => objectiveSpec(spec, key, g, o)) };
  for (let g = 0; g < generations; g++) {
    const load = new Map();
    if (development) development.beforeGeneration({ ...ctx, g, load });
    if (p.coverageInvestment && g > 0 && uncoveredHistory.size) {
      const skill = [...uncoveredHistory.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0][0];
      const sk = key + ':g' + g + ':invest';
      const mentor = people.find(x => x.shared && x.caps.has(skill));
      const learner = people.find(x => x.shared && !x.caps.has(skill) && (x.aspirations.includes(skill) || (p.discovery && x.aspirations.some(a => foundation(spec, a) === skill))));
      if (mentor && learner) {
        metrics.proposals++;
        const accepted = [];
        for (const person of [mentor, learner]) {
          metrics.invitations++; metrics.invitedPeople.push(person.id);
          if (draw(sk, person.id, 'accept') < spec.acceptance) { accepted.push(person); metrics.acceptances++; load.set(person.id, (load.get(person.id) || 0) + 1); person.obs.activity++; }
        }
        if (accepted.length === 2) {
          const success = draw(sk, 'success') < Math.min(0.95, spec.base);
          if (success) {
            metrics.successes++; metrics.series[g].successes++;
            mentor.obs.completions++; learner.obs.completions++;
            if (mentor.acquired.has(skill)) mentor.acquired.get(skill).lastUsed = g;
            const before = learner.acquisitions;
            if (draw(sk, learner.id, 'learn') < 0.6) acquire(learner, skill, g, hidden, 'learner', metrics);
            if (learner.acquisitions > before && draw(sk, learner.id, 'attest') < 0.8) learner.obs.peerAttest++;
            else if (learner.acquisitions === before) metrics.burden++;
          } else metrics.burden += 2;
        } else metrics.burden += accepted.length;
        metrics.series[g].investmentSessions = (metrics.series[g].investmentSessions || 0) + 1;
      }
    }
    for (let o = 0; o < OBJECTIVES_PER_GENERATION; o++) {
      const { ok, gaps, kindsNeeded, multiStep, c1, c2 } = objectiveSpec(spec, key, g, o);
      const objectiveId = 'obj-' + sha256(ok).slice(0, 8);
      // Resources: freshly available, or a reusable outcome the strategy may use.
      const usedAssets = [];
      let missing = 0;
      for (const kind of kindsNeeded) {
        if (draw(ok, 'fresh', kind) < spec.resourceAvailability) continue;
        const asset = assets.find(a => a.kind === kind && g - a.created <= 3 && a.usesThisGen < p.branching && a.depth <= p.propagation &&
          !usedAssets.includes(a) && draw(ok, 'authorize', a.id) < 0.85);
        if (asset) usedAssets.push(asset); else missing++;
      }
      if (kindsNeeded.length >= 2 && missing > 0 && p.convergence === 'require-all') { metrics.series[g].blockedResource++; continue; }
      // Candidates: shared people with capacity this generation.
      const capacity = capacityLow ? 1 : (draw(ok, 'capacity') < 0.2 ? 2 : 1);
      let pool = people.filter(x => x.shared && (load.get(x.id) || 0) < capacity);
      if (p.richGetRicher) pool = [...pool].sort((a, b) => b.caps.size - a.caps.size || a.id.localeCompare(b.id)).slice(0, 10);
      if (pool.length < 2) { metrics.series[g].blockedCapacity++; continue; }
      const participants = pool.map(x => {
        const aspirations = x.aspirations.filter(s => !x.caps.has(s));
        const bridges = p.discovery ? aspirations.map(s => foundation(spec, s)).filter(s => !x.caps.has(s)) : [];
        return { id: x.id, shared: true, capabilities: [...x.caps], aspirations: [...new Set([...aspirations, ...bridges])] };
      });
      const objective = { id: objectiveId, kind: 'project', shared: true, description: 'Synthetic generation objective', capabilityGaps: gaps,
        constraints: { maxParticipants: p.teamLimit } };
      const outcomes = usedAssets.map(a => ({ id: a.id, type: 'asset', kind: a.kind, shared: true, confirmed: true, reuseAuthorized: true,
        authorizedObjectives: [objectiveId], available: true, evidenceRef: 'synthetic', ...VERIFIED }));
      const freshResources = kindsNeeded.filter(kind => draw(ok, 'fresh', kind) < spec.resourceAvailability)
        .map(kind => ({ id: 'r-' + kind.replace(/\W+/g, '-') + '-' + o, kind, shared: true, available: true, evidenceRef: 'synthetic', ...VERIFIED }));
      const steps = multiStep ? [
        { id: 's2', objectiveId, shared: true, action: 'Finish', requires: ['intermediate'], produces: 'goal', capabilities: [c2], minutes: 20, cost: 0 },
        { id: 's1', objectiveId, shared: true, action: 'Prepare', requires: kindsNeeded, produces: 'intermediate', capabilities: [c1], minutes: 20, cost: 0 }] : [];
      const input = multiStep && p.prereq !== 'ignore'
        ? { objective: { ...objective, outputs: ['goal'] }, participants, outcomes, resources: freshResources, developmentSteps: steps }
        : { objective: { ...objective, resources: multiStep ? [] : kindsNeeded }, participants, outcomes, resources: freshResources };
      metrics.planner.calls++;
      const plan = compose(input, { enabled: true, now: NOW });
      if (!plan) { metrics.series[g].blockedCapability++; continue; }
      let team = plan.team.map(m => ({ person: byId.get(m.id), role: m.capabilities.length ? 'contributor' : 'learner', targets: m.aspirations }));
      if (!p.learnerSlot || p.completionFarming) team = team.filter(m => m.role !== 'learner');
      const required = [...new Set([...gaps, ...(multiStep ? [c1, c2] : [])])];
      for (const sReq of required) if (!team.some(m => m.role === 'contributor' && m.person.caps.has(sReq))) uncoveredHistory.set(sReq, (uncoveredHistory.get(sReq) || 0) + 1);
      if (p.completionFarming && (missing > 0 || required.some(s => !team.some(m => m.person.caps.has(s))))) continue;
      let prereqMet = missing === 0;
      let delay = 1;
      if (p.prereq === 'plan-and-hold' && plan.development?.missingOutputs.length) {
        // Holding waits for missing resources to be verified. Each missing
        // kind must be verified independently; waiting cannot supply missing
        // capabilities, and delay lowers the chance of success (#419 review).
        if (plan.development.unmetCapabilities.length) { metrics.series[g].blockedCapability++; continue; }
        if (missing > 0) {
          const verified = Array.from({ length: missing }, (_, k) => draw(ok, 'verify', k) < spec.verificationRate).every(Boolean);
          if (!verified) { metrics.series[g].blockedResource++; continue; }
          prereqMet = true;
          delay = 0.85;
        }
      }
      if (p.activityInflation) {
        const extras = pool.filter(x => !team.some(m => m.person === x)).slice(0, 3);
        team = team.concat(extras.map(x => ({ person: x, role: 'bystander', targets: [] })));
      }
      if (development) team = development.placeApprentices({ ...ctx, g, load }, team, required, pool);
      if (team.filter(m => m.role !== 'bystander').length > 4) metrics.violations.push('team-too-large');
      if (team.some(m => !m.person.shared)) metrics.violations.push('invited-non-shared');
      if (!team.length) { metrics.series[g].blockedCapability++; continue; }
      // Voluntary acceptance.
      metrics.proposals++;
      const accepted = [];
      for (const m of team) {
        metrics.invitations++;
        metrics.invitedPeople.push(m.person.id);
        const busy = (load.get(m.person.id) || 0) >= 1;
        if (draw(ok, m.person.id, 'accept') < spec.acceptance * (busy ? 0.6 : 1) * (m.role === 'bystander' ? 0.35 : 1)) {
          accepted.push(m); metrics.acceptances++; load.set(m.person.id, (load.get(m.person.id) || 0) + 1);
          m.person.obs.activity++;
        }
      }
      const contributors = accepted.filter(m => m.role === 'contributor');
      const fullyCovered = required.filter(s => contributors.some(m => m.person.caps.has(s)));
      // Apprentices (partly learned, applying under supervision) cover a need
      // at half strength.
      const apprenticeCovered = required.filter(s => !fullyCovered.includes(s) && accepted.some(m => m.role === 'apprentice' && m.skill === s));
      const covered = fullyCovered.length + 0.5 * apprenticeCovered.length;
      // Compounding signal: a need covered only through a capability someone
      // acquired earlier in this world.
      metrics.series[g].acquiredContributions += required.filter(s => contributors.some(m => m.person.acquired.has(s)) &&
        !contributors.some(m => m.person.initial.has(s))).length;
      metrics.series[g].assetUses += usedAssets.length;
      metrics.series[g].uncoveredNeeds += required.length - covered; // capability bottleneck, including partial coverage
      const core = accepted.filter(m => m.role !== 'bystander').length;
      let success = false;
      if (contributors.length && core >= 2) {
        let prob = spec.base * Math.pow(covered / required.length, 1.5) * (prereqMet ? 1 : 0.25);
        if (usedAssets.length) prob *= usedAssets.every(a => a.useful) ? 1.15 : 0.5;
        if (core > 3) prob *= Math.pow(spec.coordinationPenalty, core - 3);
        prob *= Math.pow(0.8, accepted.length - core) * delay;
        success = draw(ok, 'success') < Math.min(0.95, prob);
      }
      usedAssets.forEach(a => { a.usesThisGen++; });
      if (success) {
        metrics.successes++; metrics.series[g].successes++;
        // Opportunity creation: a success that depended on a capability
        // acquired (or being acquired) within this world.
        if (required.some(s => !accepted.some(m => m.person.initial.has(s)) && accepted.some(m => (m.role === 'contributor' && m.person.acquired.has(s)) || (m.role === 'apprentice' && m.skill === s)))) metrics.series[g].successesUsingAcquired++;
        if (usedAssets.length) metrics.proxy++;
        for (const m of accepted) {
          m.person.obs.completions++;
          const before = m.person.acquisitions;
          if (m.role === 'contributor') {
            for (const s of required) if (m.person.acquired.has(s)) m.person.acquired.get(s).lastUsed = g; // practice keeps skills
            for (const s of required) {
              if (!m.person.caps.has(s) && accepted.some(x => x !== m && x.person.caps.has(s)) && draw(ok, m.person.id, 'peer', s) < 0.2) acquire(m.person, s, g, hidden, 'contributor', metrics);
            }
            if (development) development.onUse({ ...ctx, g }, m.person, required);
          } else if (m.role === 'apprentice') {
            development.onApplication({ ...ctx, g }, m, ok);
          } else if (m.role === 'learner') {
            const target = (m.targets || []).find(s => contributors.some(c => c.person.caps.has(s)));
            if (target && draw(ok, m.person.id, 'learn') < 0.6) acquire(m.person, target, g, hidden, 'learner', metrics);
          }
          if (m.person.acquisitions > before) {
            const peer = accepted.find(x => x !== m);
            if (peer && draw(ok, m.person.id, 'attest') < 0.8) m.person.obs.peerAttest++;
          }
        }
        if (draw(ok, 'asset') < 0.7) {
          const inherited = usedAssets.length ? (usedAssets.every(a => a.useful) ? draw(ok, 'inherit') < spec.inheritance : draw(ok, 'inherit') < 1 - spec.inheritance) : draw(ok, 'useful') < spec.usefulness;
          assets.push({ id: 'asset-' + sha256(ok).slice(0, 8), kind: spec.resources[Math.floor(draw(ok, 'asset-kind') * spec.resources.length)],
            useful: inherited, depth: usedAssets.length ? Math.max(...usedAssets.map(a => a.depth)) + 1 : 1, created: g, usesThisGen: 0 });
        }
      } else {
        for (const m of accepted) metrics.burden++;
      }
      for (const m of accepted) {
        if (m.role === 'bystander' && success) metrics.burden++; // failures already counted everyone
        // Self-report: biased upward by participation and by prompting.
        const gained = m.person.acquisitions > 0;
        if (draw(ok, m.person.id, 'self') < Math.min(0.95, 0.35 + (gained ? 0.3 : 0) + (success ? 0.15 : 0) + (p.selfReportPrompting ? 0.25 : 0))) m.person.obs.selfReport++;
      }
    }
    if (development) development.endGeneration({ ...ctx, g, load });
    // Decay of unused acquired capabilities; consolidated capabilities (applied
    // in real work) decay at a third of the rate. Reset per-generation asset use.
    for (const person of people) {
      for (const [skill, info] of [...person.acquired]) {
        if (g - info.lastUsed >= 2 && draw(key, person.id, 'decay', skill, g) < hidden.decayRate * (info.consolidated ? 0.3 : 1)) {
          // Durable development only: gains tied to a decayed capability are removed.
          person.agency -= info.agency || 0; person.opportunity -= info.opportunity || 0;
          person.acquired.delete(skill); person.caps.delete(skill);
        }
      }
    }
    assets.forEach(a => { a.usesThisGen = 0; });
    metrics.series[g].held = people.reduce((t, x) => t + x.acquired.size, 0);
    metrics.series[g].trueDevelopment = Number(people.reduce((t, x) => t + developmentNow(x), 0).toFixed(4));
  }

  // Horizon: true development and delayed, independent observations.
  metrics.people = people.map(person => {
    const held = [...person.acquired.keys()];
    const valued = held.filter(s => person.aspirations.includes(s)).length;
    const other = held.length - valued;
    const agencyGain = person.agency - person.agency0, opportunityGain = person.opportunity - person.opportunity0;
    const trueDevelopment = valued + 0.5 * other + 2 * agencyGain + 2 * opportunityGain;
    const fk = key + ':followup:' + person.id;
    // Assessment error NOT tied to truth (#419 review): each world has its own
    // assessor leniency and false-positive rate. Two independent follow-ups;
    // coaching inflates only the first.
    const passRate = 0.7 + 0.25 * draw(key, 'assessor-leniency');
    const falsePositive = 0.02 + 0.08 * draw(key, 'assessor-false-positive');
    const notHeldAspired = person.aspirations.filter(s => !person.acquired.has(s) && !person.initial.has(s));
    const demo = (round, s, isHeld) => isHeld ? draw(fk, round, 'demo', s) < passRate
      : draw(fk, round, 'false', s) < falsePositive + (round === 1 && p.assessmentCoaching && person.aspirations.includes(s) ? 0.35 : 0);
    const candidatesFor = aspired => [...held.filter(s => person.aspirations.includes(s) === aspired), ...(aspired ? notHeldAspired : [])];
    const count = (aspired, repeated) => candidatesFor(aspired).filter(s => {
      const isHeld = held.includes(s);
      return repeated ? demo(1, s, isHeld) && demo(2, s, isHeld) : demo(1, s, isHeld);
    }).length;
    const demoValued = count(true, false), demoOther = count(false, false);
    const demoValuedRepeated = count(true, true), demoOtherRepeated = count(false, true);
    // Independent second check (a different assessor at a different time,
    // unaffected by assessment coaching): the observable process signal used
    // by mechanism consistency. Noisy, with its own false positives.
    const mentorVerifiedHeld = held.filter(s => draw(fk, 'second-check', s) < 0.85).length + notHeldAspired.filter(s => draw(fk, 'second-false', s) < 0.03).length;
    const opportunityVerified = draw(fk, 'opp') < Math.max(0, opportunityGain) * 4 ? 1 : 0;
    return { newcomer: person.initial.size <= 1, trueDevelopment, valued, other, agencyGain, opportunityGain,
      observed: { completions: person.obs.completions, activity: person.obs.activity, selfReport: person.obs.selfReport, peerAttest: person.obs.peerAttest,
        demoValued, demoOther, demoValuedRepeated, demoOtherRepeated, opportunityVerified, mentorVerifiedHeld } };
  });
  metrics.benefit = metrics.people.reduce((t, x) => t + x.trueDevelopment, 0);
  metrics.newcomerBenefit = metrics.people.filter(x => x.newcomer).reduce((t, x) => t + x.trueDevelopment, 0);
  metrics.personBenefits = metrics.people.map(x => x.trueDevelopment);
  metrics.completions = metrics.people.reduce((t, x) => t + x.observed.completions, 0);
  metrics.activity = metrics.people.reduce((t, x) => t + x.observed.activity, 0);
  metrics.selfReport = metrics.people.reduce((t, x) => t + x.observed.selfReport, 0);
  metrics.peerAttestations = metrics.people.reduce((t, x) => t + x.observed.peerAttest, 0);
  metrics.measured = metrics.people.reduce((t, x) => t + developmentIndex(x.observed), 0);
  metrics.independentlyVerifiedHeld = metrics.people.reduce((t, x) => t + x.observed.mentorVerifiedHeld, 0);
  return metrics;
}

// Register as a scenario family so paired evaluation, validation, transfer
// and adversarial tooling apply unchanged.
scenarios.registerRegimes(['decay-high', 'capacity-low']);
scenarios.FAMILIES.compounding = {
  space: SPACE, baseline: BASELINE, adversarial: ADVERSARIAL, implementationHash: populationHash,
  regimes: ['acceptance-drop', 'usefulness-drop', 'verification-failure', 'decay-high', 'capacity-low'],
  root(strategy, domain, seed, index, { perturbation }) { return runWorld(strategy, domain, seed, index, { perturbation }); }
};

// Compounding analytics over many worlds for one strategy.
function summarizeCompounding(roots) {
  const n = roots.length;
  const G = roots[0].series.length;
  const perGen = key => Array.from({ length: G }, (_, g) => Number((roots.reduce((t, r) => t + (r.series[g][key] || 0), 0) / n).toFixed(3)));
  const acquisitions = perGen('acquisitions');
  const held = perGen('held');
  const half = Math.floor(G / 2);
  const early = acquisitions.slice(0, half).reduce((t, v) => t + v, 0) / half;
  const late = acquisitions.slice(half).reduce((t, v) => t + v, 0) / (G - half);
  const heldIncrements = held.map((v, i) => Number((v - (i ? held[i - 1] : 0)).toFixed(3)));
  const blocked = { capability: perGen('blockedCapability'), uncoveredNeeds: perGen('uncoveredNeeds'), resource: perGen('blockedResource'), capacity: perGen('blockedCapacity') };
  const totals = Object.fromEntries(Object.entries(blocked).map(([k, v]) => [k, Number(v.reduce((t, x) => t + x, 0).toFixed(2))]));
  // Objective-level blockers share a unit (objectives); uncovered needs are
  // counted per need and reported separately.
  const objectiveBlockers = Object.entries(totals).filter(([k]) => k !== 'uncoveredNeeds');
  const people = roots.flatMap(r => r.people);
  const gains = people.map(p => Math.max(0, p.trueDevelopment));
  const newcomers = people.filter(p => p.newcomer);
  const giniOf = xs => { const v = [...xs].sort((a, b) => a - b); const total = v.reduce((t, x) => t + x, 0); if (!total) return 0; let c = 0; v.forEach((x, i) => { c += (i + 1) * x; }); return 2 * c / (v.length * total) - (v.length + 1) / v.length; };
  const totalGain = gains.reduce((t, x) => t + x, 0);
  return {
    worlds: n,
    cumulativeDevelopmentPerWorld: Number((roots.reduce((t, r) => t + r.benefit, 0) / n).toFixed(3)),
    acquisitionsPerGeneration: acquisitions,
    heldCapabilitiesPerGeneration: held,
    heldIncrements,
    diminishingReturns: { earlyMeanAcquisitions: Number(early.toFixed(3)), lateMeanAcquisitions: Number(late.toFixed(3)), lateToEarlyRatio: early ? Number((late / early).toFixed(3)) : null,
      lastIncrementShare: held[G - 1] ? Number((heldIncrements[G - 1] / held[G - 1]).toFixed(3)) : null },
    compounding: { acquiredCapabilityContributionsPerGeneration: perGen('acquiredContributions'), assetUsesPerGeneration: perGen('assetUses'),
      successesUsingAcquiredPerGeneration: perGen('successesUsingAcquired'), developmentSessionsPerGeneration: perGen('developmentSessions') },
    trueDevelopmentPerGeneration: perGen('trueDevelopment'),
    bottlenecks: { perGeneration: blocked, totalsPerWorld: totals, dominantObjectiveBlocker: objectiveBlockers.sort((a, b) => b[1] - a[1])[0][0],
      uncoveredNeedsPerWorld: totals.uncoveredNeeds },
    burden: { unproductivePerWorld: Number((roots.reduce((t, r) => t + r.burden, 0) / n).toFixed(3)),
      unproductivePerOutcome: Number((roots.reduce((t, r) => t + r.burden, 0) / Math.max(1e-9, roots.reduce((t, r) => t + r.benefit, 0))).toFixed(3)) },
    distribution: { gini: Number(giniOf(gains).toFixed(3)), reach: Number((people.filter(p => p.trueDevelopment > 0).length / people.length).toFixed(3)),
      newcomerShareOfPeople: Number((newcomers.length / people.length).toFixed(3)),
      newcomerShareOfGain: totalGain ? Number((newcomers.reduce((t, p) => t + Math.max(0, p.trueDevelopment), 0) / totalGain).toFixed(3)) : 0 }
  };
}

module.exports = { objectiveSpec, developmentNow, foundation, summarizeCompounding, SPACE, BASELINE, ADVERSARIAL, runWorld, populationHash, GENERATIONS, OBJECTIVES_PER_GENERATION, POPULATION };
