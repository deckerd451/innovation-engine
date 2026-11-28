#!/usr/bin/env node
'use strict';

const { execFileSync } = require('node:child_process');
const { readFileSync, writeFileSync, appendFileSync } = require('node:fs');

function validatePlan(plan) {
    if (plan.version !== 1) throw new Error('Unsupported coordination plan version');
    const tasks = new Map(plan.tasks.map(task => [task.id, task]));
    if (tasks.size !== plan.tasks.length) throw new Error('Duplicate task IDs');
    const prs = new Set();
    for (const slots of Object.values(plan.providers).map(provider => provider.slots)) {
        if (!Number.isSafeInteger(slots) || slots < 0) throw new Error('Invalid provider capacity');
    }
    for (const task of tasks.values()) {
        if (!/^[a-z0-9-]+$/.test(task.id) || !Number.isSafeInteger(task.priority) ||
            !Array.isArray(task.paths) || !Array.isArray(task.dependsOn) || !task.acceptance) {
            throw new Error(`Invalid task: ${task.id}`);
        }
        if (task.pr !== undefined && (!Number.isSafeInteger(task.pr) || task.pr < 1 || prs.has(task.pr))) {
            throw new Error(`Invalid or duplicate PR for ${task.id}`);
        }
        if (task.pr !== undefined) prs.add(task.pr);
        if (task.provider && !Object.hasOwn(plan.providers, task.provider)) {
            throw new Error(`Unknown provider for ${task.id}`);
        }
        if (!task.pr && !task.humanGate && (!task.paths.length || !task.candidates?.length)) {
            throw new Error(`Runnable task requires scope and provider candidates: ${task.id}`);
        }
        for (const provider of task.candidates ?? []) {
            if (!Object.hasOwn(plan.providers, provider)) throw new Error(`Unknown candidate: ${provider}`);
        }
        for (const path of task.paths) {
            if (typeof path !== 'string' || !path || path.split('/').some(part => !part || part === '.' || part === '..')) {
                throw new Error(`Invalid scoped path for ${task.id}`);
            }
        }
    }
    const resolved = new Set();
    function visit(id, ancestors) {
        if (ancestors.has(id)) throw new Error(`Dependency cycle involving ${id}`);
        if (!tasks.has(id)) throw new Error(`Unknown dependency: ${id}`);
        if (resolved.has(id)) return;
        for (const dependency of tasks.get(id).dependsOn) visit(dependency, new Set([...ancestors, id]));
        resolved.add(id);
    }
    for (const id of tasks.keys()) visit(id, new Set());
}

function overlaps(a, b) {
    return a === b || a.startsWith(b + '/') || b.startsWith(a + '/');
}

function buildState(plan, evidence) {
    validatePlan(plan);
    const pulls = new Map([...evidence.open, ...evidence.linked].map(pr => [pr.number, pr]));
    const completed = new Set(plan.tasks.filter(task =>
        pulls.get(task.pr)?.merged_at && pulls.get(task.pr)?.base.ref === evidence.branch
    ).map(task => task.id));
    const claims = (evidence.claims ?? []).filter(claim => !completed.has(claim.task));
    const availability = Object.fromEntries(Object.entries(plan.providers).map(([name, { slots }]) => {
        const activeTasks = new Set(plan.tasks.filter(task =>
            task.provider === name && pulls.get(task.pr)?.state === 'open').map(task => task.id));
        for (const claim of claims.filter(claim => claim.provider === name)) activeTasks.add(claim.task);
        const active = activeTasks.size;
        return [name, { configuredSlots: slots, activeClaims: active, remaining: Math.max(0, slots - active) }];
    }));
    const reserved = [];
    const tasks = [...plan.tasks].sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id)).map(task => {
        const pr = pulls.get(task.pr);
        const dependencies = task.dependsOn.filter(id => !completed.has(id));
        const handoff = task.dependsOn.filter(id => completed.has(id)).map(id => {
            const prior = plan.tasks.find(item => item.id === id);
            return { task: id, pr: prior.pr, mergedAt: pulls.get(prior.pr).merged_at };
        });
        const entry = { ...task, dependencies, handoff };
        if (completed.has(task.id)) return { ...entry, status: 'merged', mergedAt: pr.merged_at };
        const reservation = claims.find(claim => claim.task === task.id);
        if (pr?.state === 'open') return { ...entry, status: 'in_progress', reservation };
        if (reservation) return { ...entry, status: 'reserved', reservation };
        if (task.pr) return { ...entry, status: 'reconcile_pr' };
        if (dependencies.length) return { ...entry, status: 'waiting_dependencies' };
        if (task.humanGate) return { ...entry, status: 'human_action' };
        if (evidence.incompleteScopes.length) return { ...entry, status: 'unknown_pr_scope' };
        const conflictingPrs = evidence.open.filter(open => open.paths.some(path =>
            task.paths.some(scope => overlaps(scope, path))
        )).map(open => open.number);
        const conflictingTasks = [
            ...claims.map(claim => ({ id: claim.task, paths: claim.paths })),
            ...reserved
        ].filter(other => other.paths.some(path =>
            task.paths.some(scope => overlaps(scope, path))
        )).map(other => other.id);
        if (conflictingPrs.length || conflictingTasks.length) {
            return { ...entry, status: 'scope_conflict', conflictingPrs, conflictingTasks };
        }
        const suggestedProvider = task.candidates.find(provider => availability[provider].remaining > 0);
        if (!suggestedProvider) return { ...entry, status: 'eligible_waiting_capacity' };
        availability[suggestedProvider].remaining--;
        reserved.push(task);
        return { ...entry, status: 'eligible', suggestedProvider };
    });
    return { version: 1, ...evidence, activeReservations: claims, availability, tasks };
}

function inlineLabel(value) {
    return String(value ?? '').replace(/[^a-zA-Z0-9 _./-]/g, ' ').trim();
}

function escapeHtml(value) {
    return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function summarize(state) {
    const url = `https://github.com/${state.repository}`;
    return [
        '# Innovation Engine coordination',
        `Snapshot: ${state.generatedAt} (main ${state.revision.slice(0, 8)})`,
        '## Open pull requests',
        ...state.open.map(pr => `- [#${pr.number}](${url}/pull/${pr.number}) — ${pr.draft ? 'draft' : 'open'} — ${inlineLabel(pr.branch)}`),
        '## Recently merged pull requests (latest 30 updated closed PRs)',
        ...state.recentlyMerged.map(pr => `- [#${pr.number}](${url}/pull/${pr.number}) — merged ${pr.merged_at}`),
        '## Recent main workflow runs',
        ...state.runs.map(run => `- [Run ${run.id}](${url}/actions/runs/${run.id}) — ${inlineLabel(run.name)} — ${run.status}/${run.conclusion ?? 'pending'} — ${run.head_sha.slice(0, 8)}`),
        '## Tracked development tasks',
        ...state.tasks.map(task => `- ${task.id} — ${task.status}${task.pr ? ` ([#${task.pr}](${url}/pull/${task.pr}))` : ''}` +
            (task.dependencies.length ? ` · waiting for ${task.dependencies.join(', ')}` : '') +
            (task.suggestedProvider ? ` · suggested for ${task.suggestedProvider}` : '') +
            (task.status === 'human_action' ? ` · ${task.humanGate}` : '')),
        '## Tracked release gates and assignments',
        ...(state.backlogStatus ?? []).map(line => '> ' + escapeHtml(line)),
        '## Coordination sources',
        `- [Backlog](${url}/blob/main/docs/AI_BACKLOG.md)`,
        `- [Agent protocol](${url}/blob/main/docs/AI_ORCHESTRATION.md)`,
        '- Machine-readable evidence and handoffs are in the ai-coordination-state artifact.',
        'A merged PR records development completion. Deployment, provider availability and human outcomes require separate evidence.',
        ''
    ].join('\n');
}

function githubApi(endpoint, paginate = false) {
    const args = ['api', endpoint];
    if (paginate) args.push('--paginate', '--slurp');
    const result = JSON.parse(execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }));
    return paginate ? result.flat() : result;
}

function pullFields(pr) {
    return { number: pr.number, state: pr.state, draft: pr.draft,
        merged_at: pr.merged_at ?? null, base: { ref: pr.base.ref }, branch: pr.head.ref };
}

function collect(repository, plan) {
    const root = `repos/${repository}`;
    const branch = 'main';
    const open = githubApi(`${root}/pulls?state=open&per_page=100`, true).map(pullFields);
    const incompleteScopes = [];
    for (const pr of open) {
        const files = githubApi(`${root}/pulls/${pr.number}/files?per_page=100`, true);
        if (files.length >= 3000 || !files.length) incompleteScopes.push(pr.number);
        pr.paths = files.flatMap(file => [file.filename, file.previous_filename].filter(Boolean));
    }
    const linked = plan.tasks.filter(task => task.pr && !open.some(pr => pr.number === task.pr))
        .map(task => pullFields(githubApi(`${root}/pulls/${task.pr}`)));
    const recentlyMerged = githubApi(`${root}/pulls?state=closed&sort=updated&direction=desc&per_page=30`)
        .filter(pr => pr.merged_at).map(pullFields);
    const runs = githubApi(`${root}/actions/runs?branch=${branch}&per_page=30`).workflow_runs
        .map(({ id, name, status, conclusion, head_sha }) => ({ id, name, status, conclusion, head_sha }));
    return { repository, branch, revision: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
        generatedAt: new Date().toISOString(), open, linked, incompleteScopes, recentlyMerged, runs,
        backlogStatus: readFileSync('docs/AI_BACKLOG.md', 'utf8').split(/\r?\n/)
            .filter(line => /^(## P[0-9]+ — |\*\*Status:\*\* )/.test(line))
    };
}

if (require.main === module) {
    const plan = JSON.parse(readFileSync('docs/ai-development-state.json', 'utf8'));
    validatePlan(plan);
    const { readClaims } = require('./ai-coordination-claims');
    const state = buildState(plan, { ...collect(process.env.GITHUB_REPOSITORY, plan), claims: readClaims().claims });
    writeFileSync('ai-coordination-state.json', JSON.stringify(state, null, 2) + '\n');
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, summarize(state));
}

module.exports = { buildState, collect, summarize, validatePlan };
