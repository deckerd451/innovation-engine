#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');

const cwd = mkdtempSync(path.join(tmpdir(), 'coordination-report-'));
const gh = path.join(cwd, 'gh');
const summary = path.join(cwd, 'summary.md');
const repo = 'example/repository';

try {
    mkdirSync(path.join(cwd, 'docs'));
    writeFileSync(path.join(cwd, 'docs/AI_BACKLOG.md'), '## P1 — Example\n**Status:** Read-only fixture\n');
    writeFileSync(path.join(cwd, 'docs/ai-development-state.json'), JSON.stringify({
        version: 1, providers: { codex: { slots: 1 } }, tasks: [
            { id: 'held', priority: 1, dependsOn: [], pr: 10, paths: [], requiredChecks: ['unit'],
                independentReview: true, acceptance: 'Complete the checks' },
            { id: 'blocked', priority: 2, dependsOn: [], paths: ['old'], candidates: ['codex'],
                acceptance: 'Update the docs' }
        ]
    }));
    writeFileSync(gh, `#!/usr/bin/env node
const [command, endpoint, ...flags] = process.argv.slice(2);
if (command !== 'api' || flags.includes('--slurp')) process.exit(1);
const route = endpoint.replace('repos/${repo}/', '');
const pr = { number: 10, state: 'open', head: { ref: 'task', sha: 'head' },
    base: { ref: 'main' }, changed_files: 2, user: { login: 'author' } };
const replies = {
    'pulls?state=open&per_page=100': [[pr], []],
    'pulls/10/files?per_page=100': [[{ filename: 'new/path', previous_filename: 'old/path' }], [{ filename: 'other' }]],
    'pulls/10': pr,
    'commits/head/check-runs?per_page=100': [{ check_runs: [{id: 1, name: 'unit', conclusion: 'failure', app: {slug: 'github-actions'}}] }],
    'pulls/10/reviews?per_page=100': [[{ id: 1, user: { login: 'reviewer', type: 'User' },
        state: 'APPROVED', commit_id: 'head', author_association: 'COLLABORATOR' }]],
    'pulls?state=closed&sort=updated&direction=desc&per_page=30': [],
    'actions/runs?branch=main&per_page=30': { workflow_runs: [] }
};
if (!(route in replies)) process.exit(2);
for (const page of flags.length ? replies[route] : [replies[route]]) console.log(JSON.stringify(page));
`, { mode: 0o755 });
    function git(args) {
        return execFileSync('git', args, { cwd, stdio: 'pipe' });
    }
    git(['init', '--bare', '--quiet', 'origin.git']);
    git(['init', '--quiet']);
    git(['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '--quiet', '--allow-empty', '-m', 'Fixture']);
    git(['remote', 'add', 'origin', path.join(cwd, 'origin.git')]);
    execFileSync(process.execPath, [path.resolve(__dirname, '../ai-coordination-status.js')], {
        cwd, env: { ...process.env, PATH: cwd + path.delimiter + process.env.PATH,
            GITHUB_REPOSITORY: repo, GITHUB_STEP_SUMMARY: summary }
    });
    const state = JSON.parse(readFileSync(path.join(cwd, 'ai-coordination-state.json'), 'utf8'));
    assert.equal(state.repository, repo);
    assert.equal(state.tasks[0].status, 'regression_detected');
    assert.equal(state.tasks[0].verification.approved, true);
    assert.deepEqual(state.tasks[1].conflictingPrs, [10]);
    assert.match(readFileSync(summary, 'utf8'), /regression_detected.*failed: unit/);
    console.log('Coordination report CLI: paginated evidence, summary and JSON artifact passed');
} finally {
    rmSync(cwd, { recursive: true, force: true });
}
