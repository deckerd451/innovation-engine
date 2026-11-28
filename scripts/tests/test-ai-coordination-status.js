#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const { buildState, summarize, validatePlan } = require('../ai-coordination-status');
const backlog = require('../../docs/ai-development-state.json');

const pull = (number, data = {}) => ({ number, state: 'closed', base: { ref: 'main' }, ...data });
const merged = pull(409, { headSha: 'commit-sha', merged_at: '2026-11-28T00:00:00Z' });
const evidence = {
    repository: 'deckerd451/innovation-engine', branch: 'main', revision: 'd51e6414',
    generatedAt: '2026-11-28T00:00:01Z', open: [pull(407, { state: 'open', paths: ['offline.js'] })],
    linked: [merged, pull(411)], incompleteScopes: [], recentlyMerged: [], runs: []
};
const actual = buildState(backlog, evidence);
const status = (state, id) => state.tasks.find(task => task.id === id);
assert.equal(status(actual, 'p1-scoped-discovery-home').status, 'externally_assigned');
assert.deepEqual(status(actual, 'p1-scoped-discovery-home').dependencies, ['p1-scoped-discovery-storage']);
assert.equal(status(actual, 'p1-planner-follow-on').status, 'merged');
assert.equal(status(actual, 'p1-validation-preparation').status, 'reconcile_pr');
assert.equal(status(actual, 'p2-offline-learning').status, 'in_progress');
assert.deepEqual(status(actual, 'p2-consented-outcome-evaluation').dependencies, ['p2-experience-contract']);
assert.equal(status(actual, 'p2-consented-outcome-evaluation').status, 'waiting_dependencies');
assert.equal(status(actual, 'p1-production-verification').status, 'waiting_dependencies');

const validated = buildState(backlog, { ...evidence, linked: [merged, { ...merged, number: 411 }] });
const production = status(validated, 'p1-production-verification');
assert.equal(production.status, 'human_action');
assert.deepEqual(production.handoff, [{
    task: 'p1-validation-preparation', pr: 411, mergedAt: merged.merged_at, commit: merged.headSha,
    acceptance: backlog.tasks.find(task => task.pr === 411).acceptance
}]);
assert.match(summarize(validated), /outstanding signed-in three-account production smoke/);
const wrongBase = buildState(backlog, { ...evidence, linked: [{ ...merged, base: { ref: 'staging' } }] });
assert.equal(status(wrongBase, 'p1-planner-follow-on').status, 'reconcile_pr');

const plan = {
    version: 1, providers: { work: { slots: 1 }, codex: { slots: 1 }, claude: { slots: 1 } },
    tasks: [
        { id: 'active', pr: 407, provider: 'claude', priority: 1, dependsOn: [], paths: [], acceptance: 'Merge' },
        ...[
            ['overlap-open', 0, 'offline.js', ['work']],
            ['first', 1, 'docs/core', ['claude', 'codex']],
            ['overlap-first', 2, 'docs/core/file.md', ['work']],
            ['second', 3, 'docs/core-extra', ['codex', 'work']],
            ['third', 4, 'scripts', ['codex', 'work']]
        ].map(([id, priority, path, candidates]) => ({ id, priority, paths: [path], candidates, dependsOn: [], acceptance: 'Merge' }))
    ]
};
const routing = buildState(plan, evidence);
assert.equal(status(routing, 'first').suggestedProvider, 'codex');
assert.equal(status(routing, 'second').suggestedProvider, 'work');
assert.deepEqual(status(routing, 'overlap-open').conflictingPrs, [407]);
assert.deepEqual(status(routing, 'overlap-first').conflictingTasks, ['first']);
assert.equal(status(routing, 'third').status, 'eligible_waiting_capacity');
assert.equal(status(buildState(plan, { ...evidence, incompleteScopes: [407] }), 'first').status, 'unknown_pr_scope');

const invalid = structuredClone(plan);
invalid.tasks[0].dependsOn = ['first'];
invalid.tasks[2].dependsOn = ['active'];
assert.throws(() => validatePlan(invalid), /cycle/);
invalid.tasks[2].dependsOn = ['missing'];
assert.throws(() => validatePlan(invalid), /Unknown dependency/);
const claimed = buildState(plan, { ...evidence, claims: [
    { task: 'first', session: 'session-1', provider: 'codex', paths: ['docs/core'] }
] });
assert.equal(status(claimed, 'first').status, 'reserved');
assert.equal(claimed.availability.codex.activeClaims, 1);
assert.deepEqual(status(claimed, 'overlap-first').conflictingTasks, ['first']);

const stale = buildState(plan, { ...evidence, claims: [
    { task: 'first', session: 'session-1', provider: 'codex', paths: ['docs/core'], claimedAt: '2026-11-26T00:00:00Z' }
] });
assert.equal(status(stale, 'first').status, 'reservation_needs_checkpoint');
assert.deepEqual(status(stale, 'overlap-first').conflictingTasks, ['first']);
const coordination = backlog.tasks.find(task => task.pr === 414);
const checked = pull(414, { headSha: 'current', author: 'author', checks: [
    { id: 1, name: 'unit', conclusion: 'success', source: 'github-actions' },
    { id: 2, name: 'unit', conclusion: 'failure', source: 'github-actions' },
    { id: 3, name: 'unit', conclusion: 'success', source: 'third-party' }
], reviews: [
    { id: 1, author: 'author', eligible: true, state: 'APPROVED', commit: 'current' },
    { id: 2, author: 'reviewer', eligible: true, state: 'APPROVED', commit: 'stale' }
] });
const failed = buildState(backlog, { ...evidence, linked: [...evidence.linked, { ...checked, state: 'open' }] });
assert.equal(status(failed, coordination.id).status, 'regression_detected');
assert.equal(status(failed, coordination.id).verification.approved, false);
const unverified = buildState(backlog, { ...evidence, linked: [...evidence.linked,
    { ...checked, merged_at: merged.merged_at }] });
assert.equal(status(unverified, coordination.id).status, 'merged_pending_evidence');
const recovered = { ...checked, merged_at: merged.merged_at, checks: [
    ...checked.checks, { id: 4, name: 'unit', conclusion: 'success', source: 'github-actions' }
], reviews: [...checked.reviews, { id: 3, author: 'reviewer', eligible: true, state: 'APPROVED', commit: 'current' }] };
const completed = buildState(backlog, { ...evidence, linked: [...evidence.linked, recovered] });
assert.equal(status(completed, coordination.id).status, 'merged');
assert.equal(status(completed, 'coordination-recovery-runbook').status, 'eligible_waiting_capacity');
assert.equal(status(completed, 'claude-capability-audit').status, 'waiting_dependencies');

console.log('AI coordination: merge evidence, handoffs, capacity, conflicts and invalid plans passed');
