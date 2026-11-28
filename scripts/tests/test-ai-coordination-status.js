#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const { buildState, summarize, validatePlan } = require('../ai-coordination-status');
const backlog = require('../../docs/ai-development-state.json');

const pull = (number, data = {}) => ({ number, state: 'closed', base: { ref: 'main' }, ...data });
const merged = pull(409, { merged_at: '2026-11-28T00:00:00Z' });
const evidence = {
    repository: 'deckerd451/innovation-engine', branch: 'main', revision: 'd51e6414',
    generatedAt: '2026-11-28T00:00:01Z', open: [pull(407, { state: 'open', paths: ['offline.js'] })],
    linked: [merged, pull(411)], incompleteScopes: [], recentlyMerged: [], runs: []
};
const actual = buildState(backlog, evidence);
const status = (state, id) => state.tasks.find(task => task.id === id);
assert.equal(status(actual, 'p1-planner-follow-on').status, 'merged');
assert.equal(status(actual, 'p1-validation-preparation').status, 'reconcile_pr');
assert.equal(status(actual, 'p2-offline-learning').status, 'in_progress');
assert.deepEqual(status(actual, 'p2-consented-outcome-evaluation').dependencies, ['p2-experience-contract']);
assert.equal(status(actual, 'p2-consented-outcome-evaluation').status, 'waiting_dependencies');
assert.equal(status(actual, 'p1-production-verification').status, 'waiting_dependencies');

const validated = buildState(backlog, { ...evidence, linked: [merged, { ...merged, number: 411 }] });
const production = status(validated, 'p1-production-verification');
assert.equal(production.status, 'human_action');
assert.deepEqual(production.handoff, [{ task: 'p1-validation-preparation', pr: 411, mergedAt: merged.merged_at }]);
assert.match(summarize(validated), /authorized operator must run the signed-in three-account smoke/);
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

console.log('AI coordination: merge evidence, handoffs, capacity, conflicts and invalid plans passed');
