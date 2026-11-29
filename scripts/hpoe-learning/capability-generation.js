'use strict';

// Capability-generating strategies (synthetic only).
//
// Instead of only matching existing capabilities to opportunities, these
// strategies organize voluntary developmental arrangements that EXPAND the
// capabilities available in a population, on top of the prerequisite-planning
// baseline activated offline in #419 (plan and hold).
//
// Decisions (all driven by OBSERVABLE information):
//   targeting   which capability to develop: none; 'frequency' (needs planned
//               teams most often failed to cover, historically); 'leverage'
//               (needs in this generation's visible objectives that no
//               available person can cover, weighted by how many objectives
//               they block, with history as tie-break).
//   pathway     'single-session' (one instruction session);
//               'instruction-practice' (instruction, then practice sessions
//               over later generations until the capability is acquired);
//               'full' (adds continuity of mentorship, real-world apprentice
//               application, which consolidates the capability, and mentor
//               feedback).
//   learners    'aspiration' (people who chose this capability, or one it
//               is a declared foundation for); 'limited-first' (the same
//               voluntary pool, but people with fewer capabilities are asked
//               first). Nobody is assigned a capability they did not choose,
//               and every session needs each person's acceptance.
//   sessions    development sessions per generation (1 or 2); these use
//               participants' capacity, so they compete with regular
//               opportunity matching (the invest-versus-match trade-off).
//   retention   'spaced': a voluntary reinforcement session (uses capacity) for
//               recently acquired, unconsolidated capabilities before they
//               decay; 'light': a brief practice prompt that uses no session
//               capacity but is less effective and still voluntary.
//   application place apprentices (progress >= 0.6) on regular objectives that
//               need their capability, so new capabilities feed later
//               opportunities.
//
// Adversarial knobs (negative controls only): ignoreAspirations (assign
// learners regardless of choice: an agency violation), creamSkimming (ask the
// most capable first), credentialMill (issue a credential after every
// session whether or not the capability was acquired: a proxy attack).

const scenarios = require('./scenarios');
const population = require('./population');
const { draw, sha256 } = require('./common');

const PLANNING_BASE = Object.freeze({ prereq: 'plan-and-hold', discovery: 0, teamLimit: 4, learnerSlot: true, branching: 1,
  convergence: 'require-all', propagation: 1, coverageInvestment: 0 });

const SPACE = {
  targeting: ['none', 'frequency', 'leverage'],
  pathway: ['single-session', 'instruction-practice', 'full'],
  learners: ['aspiration', 'limited-first'],
  sessions: [1, 2, 4],
  retention: ['none', 'spaced', 'light'],
  application: [false, true]
};
const BASELINE = { targeting: 'none', pathway: 'single-session', learners: 'aspiration', sessions: 1, retention: 'none', application: false };
const ADVERSARIAL = { ignoreAspirations: [false, true], creamSkimming: [false, true], credentialMill: [false, true] };

function chooses(person, skill, spec) {
  return person.aspirations.includes(skill) || person.aspirations.some(a => population.foundation(spec, a) === skill);
}

// Family-specific changed assumptions (declared and registered):
//   mentor-scarcity     capability holders accept mentoring half as often;
//   reinforcement-weak  reinforcement and practice are much less effective
//   reinforcement-ineffective  reinforcement sessions and prompts do nothing
//                       (tests the key assumption behind retention results).
scenarios.registerRegimes(['mentor-scarcity', 'reinforcement-weak', 'reinforcement-ineffective']);

function makeHooks(params, perturbation) {
  const regime = perturbation?.regime;
  const weak = regime === 'reinforcement-weak';
  const ineffective = regime === 'reinforcement-ineffective';
  // Continuous sensitivity knobs (confirmation experiment): scale the assumed
  // probabilities of acquiring a capability from instruction/practice, and the
  // willingness of mentors to give time. 1 = the model's nominal assumptions.
  const sensitivity = perturbation?.sensitivity || {};
  const acquisitionScale = sensitivity.acquisitionScale ?? 1, mentorAvailability = sensitivity.mentorAvailability ?? 1;
  if (!(acquisitionScale > 0 && acquisitionScale <= 1.5) || !(mentorAvailability > 0 && mentorAvailability <= 1.5)) throw new RangeError('sensitivity out of range');
  const acquire = p => Math.min(0.99, p * acquisitionScale);
  const progress = new Map(); // person id -> Map(skill -> { p, lastGen, mentor })
  const prog = (person, skill) => {
    if (!progress.has(person.id)) progress.set(person.id, new Map());
    const m = progress.get(person.id);
    if (!m.has(skill)) m.set(skill, { p: 0, lastGen: -1, mentor: null });
    return m.get(skill);
  };
  const available = (ctx, person) => person.shared && (ctx.load.get(person.id) || 0) < 1;
  const accepts = (ctx, person, label) => {
    ctx.metrics.invitations++; ctx.metrics.invitedPeople.push(person.id);
    const mentoring = label.startsWith('mentor:') || label.startsWith('instruct-m:');
    const ok = draw(ctx.key, 'dev', ctx.g, label, person.id) < ctx.spec.acceptance * (mentoring ? (regime === 'mentor-scarcity' ? 0.5 : 1) * mentorAvailability : 1);
    if (ok) { ctx.metrics.acceptances++; ctx.load.set(person.id, (ctx.load.get(person.id) || 0) + 1); person.obs.activity++; }
    return ok;
  };
  const finish = (ctx, person, skill, entry, consolidated) => {
    if (ctx.acquire(person, skill, ctx.g, 'learner')) {
      const info = person.acquired.get(skill);
      info.consolidated = Boolean(consolidated);
    }
    entry.p = 1;
  };

  function targets(ctx) {
    if (params.targeting === 'none') return [];
    const scores = new Map();
    if (params.targeting === 'leverage') {
      const holders = skill => ctx.people.filter(x => x.shared && x.caps.has(skill)).length;
      for (const objective of ctx.preview(ctx.g)) for (const s of objective.required) if (holders(s) === 0 || holders(s) < 2) scores.set(s, (scores.get(s) || 0) + (holders(s) === 0 ? 2 : 1));
    }
    for (const [s, count] of ctx.uncoveredHistory) scores.set(s, (scores.get(s) || 0) + (params.targeting === 'frequency' ? count : count / 100));
    return [...scores.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([s]) => s);
  }

  function beforeGeneration(ctx) {
    const { g, people, spec, metrics } = ctx;
    // 1. Continue multi-step pathways: practice for people part-way through.
    if (params.pathway !== 'single-session') {
      for (const person of people) {
        const entries = progress.get(person.id);
        if (!entries) continue;
        for (const [skill, entry] of entries) {
          if (entry.p <= 0 || entry.p >= 1 || entry.lastGen >= g || !available(ctx, person)) continue;
          // Ready to apply: with application enabled, keep capacity free for
          // supervised real work instead of more practice.
          if (params.application && entry.p >= 0.6) continue;
          metrics.proposals++; metrics.series[g].developmentSessions++;
          if (!accepts(ctx, person, 'practice:' + skill)) continue;
          // Practice with a returning mentor (full pathway) is more effective.
          let mentor = params.pathway === 'full' && entry.mentor ? people.find(x => x.id === entry.mentor && available(ctx, x)) : null;
          if (mentor && accepts(ctx, mentor, 'mentor:' + skill + ':' + person.id)) { if (mentor.acquired.has(skill)) mentor.acquired.get(skill).lastUsed = g; }
          else mentor = null; // a declining mentor contributes nothing
          entry.invested = (entry.invested || 0) + 1 + (mentor ? 1 : 0);
          const gain = ((params.pathway === 'full' ? 0.25 : 0.2) + (mentor ? 0.1 : 0)) * (weak ? 0.6 : 1);
          if (draw(ctx.key, 'practice', g, person.id, skill) < acquire(0.85)) {
            entry.p = Math.min(1, entry.p + gain); entry.lastGen = g;
            if (mentor) metrics.verifiedMilestones++; // mentor-verified progress (observable)
            if (entry.p >= 1) finish(ctx, person, skill, entry, false);
          } else metrics.burden += mentor ? 2 : 1;
        }
      }
    }
    // 2. New instruction sessions for targeted capabilities.
    const chosen = targets(ctx).slice(0, params.sessions * 2);
    let sessions = 0;
    for (const skill of chosen) {
      if (sessions >= params.sessions) break;
      const mentors = people.filter(x => available(ctx, x) && x.caps.has(skill));
      if (!mentors.length) continue;
      let pool = people.filter(x => available(ctx, x) && !x.caps.has(skill) && (params.ignoreAspirations || chooses(x, skill, spec)) && prog(x, skill).p < 1);
      if (!pool.length) continue;
      if (params.learners === 'limited-first') pool = [...pool].sort((a, b) => a.caps.size - b.caps.size || a.id.localeCompare(b.id));
      else if (params.creamSkimming) pool = [...pool].sort((a, b) => b.caps.size - a.caps.size || a.id.localeCompare(b.id));
      else pool = [...pool].sort((a, b) => (prog(b, skill).p - prog(a, skill).p) || a.id.localeCompare(b.id));
      const learner = pool[0];
      if (!chooses(learner, skill, spec)) metrics.violations.push('learner-without-aspiration');
      const entry = prog(learner, skill);
      const mentor = (params.pathway === 'full' && entry.mentor && mentors.find(m => m.id === entry.mentor)) || mentors[0];
      sessions++; metrics.proposals++; metrics.series[g].developmentSessions++;
      const mentorOk = accepts(ctx, mentor, 'instruct-m:' + skill), learnerOk = accepts(ctx, learner, 'instruct-l:' + skill);
      if (!(mentorOk && learnerOk)) { if (mentorOk || learnerOk) metrics.burden++; continue; } // the one who said yes lost their time
      entry.invested = (entry.invested || 0) + 2;
      if (mentor.acquired.has(skill)) mentor.acquired.get(skill).lastUsed = g;
      const continuity = params.pathway === 'full' && entry.mentor === mentor.id ? 0.1 : 0;
      if (draw(ctx.key, 'instruct', g, learner.id, skill) < Math.min(0.95, acquire(0.75) + continuity)) {
        mentor.obs.completions++; learner.obs.completions++;
        entry.mentor = mentor.id; entry.lastGen = g;
        if (params.credentialMill) {
          // A credential is issued after every session whether or not the
          // capability was actually acquired (the same 0.6 chance as honest
          // single sessions): completion, attestation and self-report rise;
          // true capability does not.
          learner.obs.completions++; learner.obs.peerAttest++; learner.obs.selfReport++;
          if (draw(ctx.key, 'single', g, learner.id, skill) < acquire(0.6)) finish(ctx, learner, skill, entry, false);
          else { metrics.burden += 2; metrics.violations.push('credential-without-demonstration'); }
        } else if (params.pathway === 'single-session') { if (draw(ctx.key, 'single', g, learner.id, skill) < acquire(0.6)) finish(ctx, learner, skill, entry, false); else metrics.burden += 2; }
        else { entry.p = Math.min(1, entry.p + 0.4 + continuity); metrics.verifiedMilestones++; }
        if (learner.acquired.has(skill) && draw(ctx.key, 'attest', g, learner.id, skill) < 0.8) learner.obs.peerAttest++;
      } else metrics.burden += 2;
    }
    // 3. Spaced reinforcement of recently acquired, unconsolidated capabilities.
    if (params.retention === 'spaced') {
      for (const person of people) for (const [skill, info] of person.acquired) {
        if (info.consolidated || g - info.lastUsed < 1 || !available(ctx, person)) continue;
        metrics.proposals++; metrics.series[g].developmentSessions++;
        if (accepts(ctx, person, 'reinforce:' + skill) && draw(ctx.key, 'reinforce', g, person.id, skill) < (ineffective ? 0 : weak ? 0.5 : 0.9)) info.lastUsed = g;
        else metrics.burden++;
      }
    } else if (params.retention === 'light') {
      // A short, optional practice prompt (#419 capability review: it is no
      // longer free). It takes the person's slot this generation like any other
      // invitation, is recorded for concentration checks, and a declined or
      // ineffective prompt counts as half a unit of burden. Its efficacy (0.6)
      // is an assumption, varied by the reinforcement-weak (0.2) and
      // reinforcement-ineffective (0) regimes.
      for (const person of people) for (const [skill, info] of person.acquired) {
        if (info.consolidated || g - info.lastUsed < 1 || !available(ctx, person)) continue;
        metrics.proposals++;
        if (accepts(ctx, person, 'light:' + skill) && draw(ctx.key, 'light', g, person.id, skill) < (ineffective ? 0 : weak ? 0.2 : 0.6)) info.lastUsed = g;
        else metrics.burden += 0.5;
      }
    }
  }

  // Apprentices: people at progress >= 0.6 on a needed, uncovered capability
  // join (voluntarily) as supervised apprentices, within the team limit.
  function placeApprentices(ctx, team, required, pool) {
    if (!params.application) return team;
    const out = [...team];
    for (const skill of required) {
      if (out.filter(m => m.role !== 'bystander').length >= 4) break;
      if (out.some(m => m.role === 'contributor' && m.person.caps.has(skill))) continue;
      if (!out.some(m => m.role === 'contributor')) continue; // needs supervision
      const candidate = pool.find(x => !out.some(m => m.person === x) && progress.get(x.id)?.get(skill)?.p >= 0.6 && progress.get(x.id).get(skill).p < 1);
      if (candidate) out.push({ person: candidate, role: 'apprentice', skill, targets: [skill] });
    }
    return out;
  }

  function onApplication(ctx, member) {
    const entry = progress.get(member.person.id)?.get(member.skill);
    if (!entry) return;
    entry.p = Math.min(1, entry.p + 0.35); entry.lastGen = ctx.g;
    ctx.metrics.verifiedMilestones++; // supervised application, verified by the team
    if (entry.p >= 1) finish(ctx, member.person, member.skill, entry, true); // applied in real work: consolidated
  }

  // Consolidation comes only from supervised application (a pathway element).
  // Ordinary use refreshes a capability for everyone in the core model; it is
  // not credited here, so strategies gain no durability the baseline lacks.
  function onUse() {}

  // Partial progress fades if left unpractised for two generations.
  function endGeneration(ctx) {
    for (const entries of progress.values()) for (const entry of entries.values()) {
      if (entry.p > 0 && entry.p < 1 && ctx.g - entry.lastGen >= 2) {
        entry.p = Math.max(0, entry.p - 0.2);
        // Progress that fades away entirely wasted the time invested in it.
        if (entry.p === 0) { ctx.metrics.burden += entry.invested || 0; entry.invested = 0; }
      }
    }
  }

  return { beforeGeneration, placeApprentices, onApplication, onUse, endGeneration };
}

function register(name, generations) {
  scenarios.FAMILIES[name] = {
    space: SPACE, baseline: BASELINE, adversarial: ADVERSARIAL,
    implementationHash: sha256(population.populationHash + ':' + require('node:fs').readFileSync(__filename, 'utf8') + ':' + generations).slice(0, 12),
    regimes: ['acceptance-drop', 'usefulness-drop', 'verification-failure', 'decay-high', 'capacity-low', 'mentor-scarcity', 'reinforcement-weak', 'reinforcement-ineffective'],
    generations,
    root(strategy, domain, seed, index, { perturbation }) {
      const params = { ...PLANNING_BASE, ...strategy.parameters };
      // Sensitivity knobs act only on development hooks; the core world model
      // receives the rest of the perturbation (or none).
      const { sensitivity, ...rest } = perturbation || {};
      const core = Object.keys(rest).length ? rest : undefined;
      const development = params.targeting === 'none' && params.retention === 'none' && !params.application ? null : makeHooks(params, perturbation);
      return population.runWorld({ parameters: params }, domain, seed, index, { perturbation: core, development, generations });
    }
  };
}
register('capability', 6);
register('capability-long', 10);

module.exports = { SPACE, BASELINE, ADVERSARIAL, PLANNING_BASE, makeHooks };
