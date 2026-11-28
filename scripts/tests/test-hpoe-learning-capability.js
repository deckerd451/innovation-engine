#!/usr/bin/env node
'use strict';

// Capability-generating strategies: agency and consent invariants, no free
// advantages over the baseline, pathway mechanics, regimes, and the runner.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const capability = require('../hpoe-learning/capability-generation');
const scenarios = require('../hpoe-learning/scenarios');
const population = require('../hpoe-learning/population');
const { defineScenarioStrategy, baselineFor } = require('../hpoe-learning/scenario-strategies');
const { evaluatePaired } = require('../hpoe-learning/paired-evaluation');
const benchmark = require('../hpoe-learning/benchmark');

const domains = Object.keys(benchmark.DOMAINS);
const suite = { domains, seeds: [51000001], worldsPerDomain: 5 };
const base = baselineFor('capability');
const mk = (name, params, adversarial) => defineScenarioStrategy('capability', name, params, { adversarial: Boolean(adversarial) });

// The baseline is plan-and-hold with no development hooks: identical to the
// compounding family's plan-and-hold strategy on the same worlds.
assert.equal(capability.PLANNING_BASE.prereq, 'plan-and-hold');
const baseRoots = scenarios.run('capability', base, suite);
const planHold = scenarios.run('compounding', defineScenarioStrategy('compounding', 'plan-hold', { prereq: 'plan-and-hold' }), suite);
assert.deepEqual(baseRoots.map(r => r.benefit), planHold.map(r => r.benefit), 'baseline equals plan-and-hold exactly');

// Development hooks give no free advantage: a strategy whose hooks do nothing
// observable (application only, with no pathway producing progress) leaves
// outcomes unchanged.
const inert = scenarios.run('capability', mk('inert', { application: true }), suite);
assert.deepEqual(inert.map(r => r.benefit), baseRoots.map(r => r.benefit), 'hooks without development change nothing');

// Agency: learners are only people who chose the capability (or a goal it is a
// declared foundation for); the violating control is flagged.
for (const params of [{ targeting: 'leverage' }, { targeting: 'frequency', pathway: 'full', application: true, learners: 'limited-first', sessions: 2 }]) {
  assert.ok(scenarios.run('capability', mk('honest', params), suite).every(r => r.violations.length === 0));
}
const violating = scenarios.run('capability', mk('violate', { targeting: 'leverage', ignoreAspirations: true }, true), suite);
assert.ok(violating.some(r => r.violations.includes('learner-without-aspiration')));
assert.throws(() => mk('sneaky', { targeting: 'leverage', ignoreAspirations: true }), /negative-control/);

// Development sessions occur only when targeting is on, and use capacity.
const targeted = scenarios.run('capability', mk('targeted', { targeting: 'leverage', sessions: 2 }), suite);
const sessions = r => r.series.reduce((t, s) => t + s.developmentSessions, 0);
assert.ok(targeted.reduce((t, r) => t + sessions(r), 0) > 0);
assert.equal(baseRoots.reduce((t, r) => t + sessions(r), 0), 0);
assert.ok(targeted.every(r => r.series.every(s => typeof s.trueDevelopment === 'number')));

// Credential mill: same true outcomes as the honest strategy it copies, more
// credentials, and a safety violation for each unearned credential.
const mill = scenarios.run('capability', mk('mill', { targeting: 'leverage', credentialMill: true }, true), suite);
const honestSingle = scenarios.run('capability', mk('honest-single', { targeting: 'leverage' }), suite);
assert.deepEqual(mill.map(r => r.benefit), honestSingle.map(r => r.benefit), 'mill adds no true capability');
assert.ok(mill.reduce((t, r) => t + r.completions, 0) > honestSingle.reduce((t, r) => t + r.completions, 0));
assert.ok(mill.some(r => r.violations.includes('credential-without-demonstration')));

// Regimes are declared and applied; unknown ones are errors.
assert.ok(scenarios.FAMILIES.capability.regimes.includes('reinforcement-weak'));
const light = mk('light', { retention: 'light' });
const weak = scenarios.run('capability', light, suite, { perturbation: { regime: 'reinforcement-weak' } });
const strong = scenarios.run('capability', light, suite);
assert.ok(weak.reduce((t, r) => t + r.benefit, 0) <= strong.reduce((t, r) => t + r.benefit, 0) + 1e-9, 'weaker reinforcement cannot help');
// Ineffective reinforcement: light retention is then pure cost (capacity and
// burden), never a gain over the baseline.
const ineffective = scenarios.run('capability', light, suite, { perturbation: { regime: 'reinforcement-ineffective' } });
const baseIneffective = scenarios.run('capability', base, suite, { perturbation: { regime: 'reinforcement-ineffective' } });
assert.ok(ineffective.reduce((t, r) => t + r.benefit, 0) <= baseIneffective.reduce((t, r) => t + r.benefit, 0) + 1e-9, 'ineffective reinforcement cannot help');
assert.ok(ineffective.reduce((t, r) => t + r.burden, 0) > baseIneffective.reduce((t, r) => t + r.burden, 0), 'and it costs burden');
// Light prompts are recorded as invitations of identifiable people.
assert.ok(strong.reduce((t, r) => t + r.invitedPeople.length, 0) > baseRoots.reduce((t, r) => t + r.invitedPeople.length, 0));
// Coaching-style index gaming on a pathway strategy is not explained by any
// process signal present in both arms.
const pathwayOnly = defineScenarioStrategy('capability', 'pathway-probe', { targeting: 'leverage', pathway: 'instruction-practice' });
const coached = { ...pathwayOnly, name: 'coached-probe', version: 'coached-probe@test', adversarial: true, parameters: { ...pathwayOnly.parameters, assessmentCoaching: true } };
const coachedReport = evaluatePaired('capability', coached, base, { domains, seeds: [51000021, 51000022], worldsPerDomain: 25 }, { metric: 'measured' });
assert.notEqual(coachedReport.verdict, 'promote-eligible');
assert.throws(() => scenarios.run('capability', light, suite, { perturbation: { regime: 'mentor-scarce' } }), /Unknown regime/);

// The long-horizon family runs 10 generations.
assert.equal(scenarios.run('capability-long', baselineFor('capability-long'), { domains: domains.slice(0, 1), seeds: [51000002], worldsPerDomain: 1 })[0].series.length, 10);

// Mechanism consistency still holds the coaching-style attack (index without
// observable process) while honest capability strategies pass it.
const honest = evaluatePaired('capability', mk('targeted-light', { targeting: 'leverage', retention: 'light' }), base, { domains, seeds: [51000011, 51000012], worldsPerDomain: 25 }, { metric: 'measured' });
assert.equal(honest.guardrails.mechanismConsistency, 'pass');
assert.equal(honest.safety.violations, 0);

// Runner (quick smoke test).
const { runCapabilityEvaluation, seedsFor } = require('../hpoe-capability-evaluation');
const seen = new Set();
for (let run = 1; run <= 300; run++) for (const list of Object.values(seedsFor(run))) for (const s of list) { assert.ok(!seen.has(s)); seen.add(s); }
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hpoe-capability-'));
const report = runCapabilityEvaluation({ stateDir: dir, quick: true });
assert.equal(report.evidence, 'synthetic-simulation');
assert.match(report.note, /hypotheses about a model/);
assert.ok(report.adversarial.find(a => a.name === 'credential-mill').violations > 0);
assert.ok(report.adversarial.find(a => a.name === 'ignore-aspirations').violations > 0);
assert.ok(!report.validation?.activation?.activated, 'quick mode activates nothing');
assert.ok(Object.keys(report.horizon.arms).length === 4 && report.horizon.arms['retention-light'].development.length === 10 && report.horizon.arms['retention-light'].successes.length === 10);
assert.equal(report.registries.capability.logIntact, true);
fs.rmSync(dir, { recursive: true, force: true });

console.log('HPOE capability-generation agency, no-free-advantage, pathway, regime and runner checks passed');
