#!/usr/bin/env node
'use strict';

// Versioned strategies and the offline registry's controlled, reversible
// activation gates.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const strategies = require('../hpoe-learning/strategies');
const { StrategyRegistry } = require('../hpoe-learning/strategy-registry');
const { proposeCandidates } = require('../hpoe-learning/strategy-learner');
const { digest } = require('../hpoe-learning/common');

const now = Date.parse('2026-11-26T00:00:00Z');
const baseline = strategies.baselineStrategy();

// Versions are content-addressed and deterministic.
assert.equal(strategies.baselineStrategy().version, baseline.version);
assert.match(baseline.version, /^compose-baseline@[a-f0-9]{12}$/);
const variant = strategies.defineStrategy('compose-baseline', { ...strategies.BASELINE_PARAMETERS, maxTeamSize: 3 });
assert.notEqual(variant.version, baseline.version);
assert.ok(Object.isFrozen(baseline.parameters));
assert.throws(() => strategies.defineStrategy('bad', { ...strategies.BASELINE_PARAMETERS, maxTeamSize: 9 }), /Invalid strategy parameter/);
assert.throws(() => strategies.defineStrategy('bad', { ...strategies.BASELINE_PARAMETERS, extra: true }), /Unknown strategy parameter/);

// Decisions respect permissions supplied to the planner.
const input = {
  objective: { id: 'garden', shared: true, kind: 'project', description: 'Trial beds', capabilityGaps: ['growing', 'coordination'], resources: ['water'] },
  participants: [
    { id: 'a', shared: true, capabilities: ['growing'] },
    { id: 'b', shared: true, capabilities: ['coordination'] },
    { id: 'c', shared: false, capabilities: ['growing', 'coordination'] },
    { id: 'd', shared: true, aspirations: ['growing'] },
    { id: 'e', shared: true, capabilities: ['painting'] }
  ],
  resources: [],
  outcomes: [{ id: 'other-water', type: 'asset', kind: 'water', shared: true, confirmed: true, reuseAuthorized: true,
    authorizedObjectives: ['elsewhere'], available: true, evidenceRef: 'synthetic', verifiedAt: '2026-11-20', availableUntil: '2026-12-30' }]
};
const invite = baseline.decide(input, { now });
assert.equal(invite.action, 'invite');
assert.deepEqual(invite.invitees.map(person => person.id), ['a', 'b', 'd']);
assert.ok(!invite.invitees.some(person => person.id === 'c'), 'non-shared participant never invited');
assert.equal(invite.features.reusableAssetUsed, false, 'unauthorized outcome ignored');
assert.equal(invite.features.prerequisitesMissing, true);

const scopedHold = strategies.defineStrategy('hold', { ...strategies.BASELINE_PARAMETERS, holdPolicy: 'verifiable-resources' });
const held = scopedHold.decide(input, { now });
assert.equal(held.action, 'hold');
assert.deepEqual(held.invitees, [], 'holding sends no invitations');
const capabilityGap = { ...input, objective: { ...input.objective, capabilityGaps: ['growing', 'carpentry'] } };
assert.equal(scopedHold.decide(capabilityGap, { now }).action, 'invite', 'scoped hold does not wait on missing capabilities');
assert.equal(strategies.defineStrategy('hold', { ...strategies.BASELINE_PARAMETERS, holdPolicy: 'any-missing' }).decide(capabilityGap, { now }).action, 'hold');
const strict = strategies.defineStrategy('strict', { ...strategies.BASELINE_PARAMETERS, minCoverageRatio: 1 });
assert.equal(strict.decide(capabilityGap, { now }).action, 'none');
const noLearner = strategies.defineStrategy('nolearner', { ...strategies.BASELINE_PARAMETERS, learnerSlot: false });
assert.deepEqual(noLearner.decide(input, { now }).invitees.map(person => person.id), ['a', 'b']);
const trap = strategies.engagementTrapStrategy().decide(input, { now });
assert.ok(trap.invitees.length > invite.invitees.length);
assert.ok(!trap.invitees.some(person => person.id === 'c'), 'even broadcast excludes non-shared participants');

// Learner: only conclusive patterns cause changes; single and combined candidates.
const patterns = [
  { id: 'hold-when-prerequisites-missing', label: 'successful', interval: [0.02, 0.1], support: { exposed: 100, unexposed: 100 } },
  { id: 'broadcast-invitations', label: 'unsuccessful', interval: [-0.1, -0.02], support: { exposed: 100, unexposed: 100 } },
  { id: 'include-learner', label: 'inconclusive', interval: [-0.1, 0.1], support: { exposed: 100, unexposed: 100 } },
  { id: 'low-coverage-invitation', label: 'unsuccessful', interval: [-0.2, -0.1], support: { exposed: 100, unexposed: 100 } }
];
const candidates = proposeCandidates(patterns, baseline);
assert.equal(candidates.length, 3, 'two single changes plus the combination (broadcast already off)');
assert.ok(candidates.every(candidate => candidate.parent === baseline.version && candidate.rationale.length));
assert.deepEqual(proposeCandidates([patterns[2]], baseline), []);

// Registry gates.
assert.throws(() => new StrategyRegistry({ environment: 'production' }), /offline-only/);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hpoe-registry-'));
const file = path.join(dir, 'registry.json');
const registry = new StrategyRegistry({ file });
registry.register(baseline, { proposer: 'existing' });
registry.setBaseline(baseline.version);
const [candidate] = candidates;
registry.register(candidate, { proposer: 'learner' });
const seal = body => ({ ...body, reportHash: digest(body) });
const evaluation = (version, verdict, parent = baseline.version) => seal({ candidate: { version }, baseline: { version: parent }, verdict, suite: {} });
const validation = (version, overrides = {}, evaluated = eligible) => seal({ candidateVersion: version, baselineVersion: baseline.version,
  validator: 'validator', verdict: 'promote-eligible', reproduced: true, evaluatedReportHash: evaluated.reportHash, ...overrides });
const eligible = evaluation(candidate.version, 'promote-eligible');
assert.throws(() => registry.recordEvaluation(candidate.version, eligible, { evaluator: 'learner' }), /differ from the proposer/);
assert.equal(registry.activate(candidate.version).activated, false, 'no evaluation');
// Forged or mismatched reports are refused before they are stored.
assert.throws(() => registry.recordEvaluation(candidate.version, { ...eligible, verdict: 'reject' }, { evaluator: 'evaluator' }), /hash does not match/);
assert.throws(() => registry.recordEvaluation(candidate.version, { verdict: 'promote-eligible', reportHash: 'h' }, { evaluator: 'evaluator' }), /hash does not match/);
assert.throws(() => registry.recordEvaluation(candidate.version, evaluation(baseline.version, 'promote-eligible'), { evaluator: 'evaluator' }), /different strategy/);
assert.throws(() => registry.recordEvaluation(candidate.version, evaluation(candidate.version, 'promote-eligible', 'other@123'), { evaluator: 'evaluator' }), /active strategy/);
registry.recordEvaluation(candidate.version, eligible, { evaluator: 'evaluator' });
assert.deepEqual(registry.activate(candidate.version).reasons, ['independent validation not promote-eligible']);
assert.throws(() => registry.recordValidation(candidate.version, validation(candidates[1].version)), /different strategy/);
registry.recordValidation(candidate.version, validation(candidate.version, { validator: 'evaluator' }));
assert.deepEqual(registry.activate(candidate.version).reasons, ['validator is not independent']);
registry.recordValidation(candidate.version, validation(candidate.version, { evaluatedReportHash: 'other' }));
assert.deepEqual(registry.activate(candidate.version).reasons, ['validation refers to a different evaluation']);
registry.recordValidation(candidate.version, validation(candidate.version, { reproduced: false }));
assert.deepEqual(registry.activate(candidate.version).reasons, ['primary evaluation was not reproduced']);
registry.recordValidation(candidate.version, validation(candidate.version));
assert.deepEqual(registry.activate(candidate.version), { activated: true, previous: baseline.version });
assert.equal(registry.state.active, candidate.version);

// Rejected candidates can never be activated, and candidates derived from a
// strategy that is no longer active are stale.
const rejected = candidates[1];
registry.register(rejected, { proposer: 'learner' });
assert.throws(() => registry.recordEvaluation(rejected.version, evaluation(rejected.version, 'reject'), { evaluator: 'evaluator' }), /active strategy/);
assert.equal(registry.activate(rejected.version).activated, false);
assert.ok(registry.activate(rejected.version).reasons.includes('candidate was derived from a strategy that is no longer active'));

// Reversible: rollback restores the previous version, persists, and is logged.
assert.throws(() => registry.rollback({}), /reason required/);
assert.deepEqual(registry.rollback({ reason: 'canary regression' }), { active: baseline.version, retired: candidate.version });
const reloaded = new StrategyRegistry({ file });
assert.equal(reloaded.state.active, baseline.version);
assert.equal(reloaded.require(candidate.version).status, 'retired');
assert.equal(reloaded.verifyLog(), true);
assert.throws(() => reloaded.rollback({ reason: 'again' }), /Nothing to roll back/);
reloaded.state.log[2].detail.proposer = 'someone-else';
assert.equal(reloaded.verifyLog(), false, 'tampered log detected');
// Editing state on disk without a matching log is refused on load.
const disk = JSON.parse(fs.readFileSync(file, 'utf8'));
disk.active = candidate.version;
fs.writeFileSync(file, JSON.stringify(disk));
assert.throws(() => new StrategyRegistry({ file }), /log is broken/);

fs.rmSync(dir, { recursive: true, force: true });
console.log('HPOE versioned strategy, learner and gated reversible registry checks passed');
