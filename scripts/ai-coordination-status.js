#!/usr/bin/env node
'use strict';

const { execFileSync } = require('node:child_process');
const { readFileSync, writeFileSync, appendFileSync } = require('node:fs');

function validScope(path) {
    return typeof path === 'string' && path.length > 0 && !/[\\\u0000-\u001f\u007f]/.test(path) &&
        path.split('/').every(part => part && part !== '.' && part !== '..' && part.toLowerCase() !== '.git');
}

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
        if (task.claimedBranch !== undefined && (!task.provider || !task.paths.length ||
            !validScope(task.claimedBranch))) throw new Error(`Invalid external assignment for ${task.id}`);
        if (!task.pr && !task.humanGate && !task.claimedBranch && (!task.paths.length || !task.candidates?.length)) {
            throw new Error(`Runnable task requires scope and provider candidates: ${task.id}`);
        }
        for (const provider of task.candidates ?? []) {
            if (!Object.hasOwn(plan.providers, provider)) throw new Error(`Unknown candidate: ${provider}`);
        }
        if (!task.paths.every(validScope)) throw new Error(`Invalid scoped path for ${task.id}`);
        if (task.requiredChecks !== undefined && (!Array.isArray(task.requiredChecks) ||
            !task.requiredChecks.every(check => typeof check === 'string' && check))) {
            throw new Error(`Invalid required checks for ${task.id}`);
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

function assessPull(task, pr) {
    const required = task.requiredChecks ?? [];
    const checks = required.map(name => {
        const runs = (pr?.checks ?? []).filter(check => check.name === name && check.source === 'github-actions')
            .sort((a, b) => b.id - a.id);
        return { name, result: runs[0]?.conclusion ?? 'pending', runId: runs[0]?.id };
    });
    const latestReviews = new Map();
    for (const review of [...(pr?.reviews ?? [])].sort((a, b) => a.id - b.id)) {
        if (!review.eligible || !review.author || review.author === pr.author ||
            !['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(review.state)) continue;
        latestReviews.set(review.author, review);
    }
    const reviews = [...latestReviews.values()];
    const approved = reviews.some(review => review.commit === pr.headSha && review.state === 'APPROVED');
    const changesRequested = reviews.some(review => review.state === 'CHANGES_REQUESTED');
    const failed = checks.filter(check => !['success', 'pending', 'cancelled', 'skipped'].includes(check.result));
    return { checks, approved, changesRequested, failed, ready: !changesRequested &&
        (!task.independentReview || approved) && checks.every(check => check.result === 'success') };
}

function buildState(plan, evidence) {
    validatePlan(plan);
    const pulls = new Map([...evidence.open, ...evidence.linked].map(pr => [pr.number, pr]));
    const assessments = new Map(plan.tasks.filter(task => task.pr).map(task => [
        task.id, assessPull(task, pulls.get(task.pr))
    ]));
    const completed = new Set();
    function complete(task) {
        const pr = pulls.get(task.pr);
        if (completed.has(task.id)) return true;
        if (!pr?.merged_at || pr.base.ref !== evidence.branch || !assessments.get(task.id).ready ||
            !task.dependsOn.every(id => complete(plan.tasks.find(item => item.id === id)))) return false;
        completed.add(task.id);
        return true;
    }
    for (const task of plan.tasks) complete(task);
    const claims = (evidence.claims ?? []).filter(claim => !completed.has(claim.task));
    const availability = Object.fromEntries(Object.entries(plan.providers).map(([name, { slots }]) => {
        const activeTasks = new Set(plan.tasks.filter(task => task.provider === name &&
            !completed.has(task.id) && (task.claimedBranch || pulls.get(task.pr)?.state === 'open')).map(task => task.id));
        for (const claim of claims.filter(claim => claim.provider === name)) activeTasks.add(claim.task);
        const active = activeTasks.size;
        return [name, { configuredSlots: slots, activeClaims: active, remaining: Math.max(0, slots - active) }];
    }));
    const reserved = plan.tasks.filter(task => task.claimedBranch && !completed.has(task.id));
    const tasks = [...plan.tasks].sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id)).map(task => {
        const pr = pulls.get(task.pr);
        const dependencies = task.dependsOn.filter(id => !completed.has(id));
        const handoff = task.dependsOn.filter(id => completed.has(id)).map(id => {
            const prior = plan.tasks.find(item => item.id === id);
            const source = pulls.get(prior.pr);
            return { task: id, pr: prior.pr, mergedAt: source.merged_at, commit: source.headSha,
                acceptance: prior.acceptance };
        });
        const entry = { ...task, dependencies, handoff };
        const verification = assessments.get(task.id);
        if (completed.has(task.id)) return { ...entry, status: 'merged', mergedAt: pr.merged_at, verification };
        const reservation = claims.find(claim => claim.task === task.id);
        if (pr?.merged_at && pr.base.ref === evidence.branch) {
            return { ...entry, status: 'merged_pending_evidence', verification };
        }
        if (pr?.state === 'open') {
            const status = verification.failed.length ? 'regression_detected' :
                verification.changesRequested ? 'changes_requested' : 'in_progress';
            return { ...entry, status, reservation, verification };
        }
        if (task.pr) return { ...entry, status: 'reconcile_pr', reservation, verification };
        if (reservation) {
            const age = Date.parse(evidence.generatedAt) - Date.parse(reservation.checkpointAt ?? reservation.claimedAt);
            const status = age >= 24 * 60 * 60 * 1000 ? 'reservation_needs_checkpoint' : 'reserved';
            return { ...entry, status, reservation };
        }
        if (task.claimedBranch) return { ...entry, status: 'externally_assigned' };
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
            (task.provider ? ` · ${task.provider}` : '') +
            (task.suggestedProvider ? ` · suggested for ${task.suggestedProvider}` : '') +
            (task.verification?.failed.length ? ` · failed: ${task.verification.failed.map(check => inlineLabel(check.name)).join(', ')}` : '') +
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
    if (paginate) args.push('--paginate');
    const output = execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    if (!paginate) return JSON.parse(output);
    const filter = paginate === 'checks' ? 'map(.check_runs) | add // []' : 'add // []';
    return JSON.parse(execFileSync('jq', ['--slurp', '--compact-output', filter], { input: output,
        encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }));
}

function pullFields(pr) {
    return { number: pr.number, state: pr.state, draft: pr.draft,
        merged_at: pr.merged_at ?? null, base: { ref: pr.base.ref }, branch: pr.head.ref,
        headSha: pr.head.sha, author: pr.user?.login };
}

function collect(repository, plan, api = githubApi) {
    const root = `repos/${repository}`;
    const branch = 'main';
    const open = api(`${root}/pulls?state=open&per_page=100`, true).map(pullFields);
    const incompleteScopes = [];
    for (const pr of open) {
        const files = api(`${root}/pulls/${pr.number}/files?per_page=100`, true);
        const details = api(`${root}/pulls/${pr.number}`);
        if (details.changed_files !== files.length || details.head.sha !== pr.headSha ||
            details.state !== 'open' || files.length >= 3000 || !files.length) incompleteScopes.push(pr.number);
        pr.paths = files.flatMap(file => [file.filename, file.previous_filename].filter(Boolean));
    }
    const linked = [];
    for (const task of plan.tasks.filter(task => task.pr)) {
        let pr = open.find(item => item.number === task.pr);
        if (!pr) {
            pr = pullFields(api(`${root}/pulls/${task.pr}`));
            linked.push(pr);
        }
        if (task.requiredChecks?.length) {
            const checks = api(`${root}/commits/${pr.headSha}/check-runs?per_page=100`, 'checks');
            pr.checks = checks.map(check => ({ id: check.id, name: check.name,
                conclusion: check.conclusion, source: check.app?.slug }));
        }
        if (task.independentReview) {
            const reviews = api(`${root}/pulls/${task.pr}/reviews?per_page=100`, true);
            pr.reviews = reviews.map(review => ({ id: review.id, author: review.user?.login, state: review.state,
                commit: review.commit_id, eligible: review.user?.type === 'User' &&
                    ['OWNER', 'MEMBER', 'COLLABORATOR'].includes(review.author_association) }));
        }
    }
    const recentlyMerged = api(`${root}/pulls?state=closed&sort=updated&direction=desc&per_page=30`)
        .filter(pr => pr.merged_at).map(pullFields);
    const runs = api(`${root}/actions/runs?branch=${branch}&per_page=30`).workflow_runs
        .map(({ id, name, status, conclusion, head_sha }) => ({ id, name, status, conclusion, head_sha }));
    return { repository, branch, revision: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
        generatedAt: new Date().toISOString(), open, linked, incompleteScopes, recentlyMerged, runs,
        backlogStatus: readFileSync('docs/AI_BACKLOG.md', 'utf8').split(/\r?\n/)
            .filter(line => /^(## P[0-9]+ — |\*\*Status:\*\* )/.test(line))
    };
}

function repositoryFromOrigin() {
    const origin = execFileSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8' }).trim();
    const repository = origin.match(/^https:\/\/github\.com\/([a-zA-Z0-9-]+\/[a-zA-Z0-9_.-]+?)(?:\.git)?$/)?.[1];
    if (!repository) throw new Error('A GitHub HTTPS origin is required');
    return repository;
}

module.exports = {
    buildState, collect, githubApi, repositoryFromOrigin, summarize, validatePlan, validScope
};

if (require.main === module) {
    const plan = JSON.parse(readFileSync('docs/ai-development-state.json', 'utf8'));
    validatePlan(plan);
    const { readClaims } = require('./ai-coordination-claims');
    const state = buildState(plan, { ...collect(process.env.GITHUB_REPOSITORY, plan), claims: readClaims().claims });
    writeFileSync('ai-coordination-state.json', JSON.stringify(state, null, 2) + '\n');
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, summarize(state));
}
