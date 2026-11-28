#!/usr/bin/env node
'use strict';

const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { githubApi, repositoryFromOrigin, validatePlan } = require('./ai-coordination-status');

const marker = '<!-- ai-coordination-message:v1 -->\n';
const kinds = new Set(['checkpoint', 'blocked', 'handoff', 'recovery']);
const sha = /^[0-9a-f]{40}$/;
const issuePath = (repository, pr) => `repos/${repository}/issues/${pr}/comments`;

function formatMessage(task, head, kind, text) {
    if (!/^[a-z0-9-]+$/.test(task) || !sha.test(head) || !kinds.has(kind) ||
        typeof text !== 'string' || !text.trim() || text.length > 1000 || /[@<>\u0000-\u001f\u007f]/.test(text)) {
        throw new Error('Use a public one-line message of 1–1000 characters without mentions or HTML');
    }
    return marker + JSON.stringify({ task, head, kind, text });
}

function readMessages(comments, task, head) {
    const messages = [];
    for (const comment of comments) {
        const human = comment.user?.type === 'User' &&
            ['OWNER', 'MEMBER', 'COLLABORATOR'].includes(comment.author_association);
        const connector = comment.user?.type === 'Bot' && comment.user.login === 'chatgpt-codex-connector[bot]';
        if ((!human && !connector) || !comment.body?.startsWith(marker)) continue;
        try {
            const message = JSON.parse(comment.body.slice(marker.length));
            if (message.task !== task) continue;
            formatMessage(message.task, message.head, message.kind, message.text);
            messages.push({ id: comment.id, author: comment.user.login, createdAt: comment.created_at,
                head: message.head, current: message.head === head, kind: message.kind, text: message.text });
        } catch {
            continue;
        }
    }
    return messages;
}

function run(args, plan, repository, api, post) {
    const [operation, id, kind, text, extra] = args;
    if (extra !== undefined || !['read', 'send'].includes(operation) ||
        (operation === 'read' && kind !== undefined)) {
        throw new Error('Usage: node scripts/ai-coordination-inbox.js read TASK | send TASK KIND "PUBLIC STATUS"');
    }
    validatePlan(plan);
    const task = plan.tasks.find(item => item.id === id);
    if (!task?.pr) throw new Error('The task requires a linked pull request in the queue');
    const pr = api(`repos/${repository}/pulls/${task.pr}`);
    if (pr.number !== task.pr || !sha.test(pr.head?.sha)) throw new Error('GitHub returned an invalid pull request head');
    const route = issuePath(repository, task.pr);
    if (operation === 'read') return readMessages(api(`${route}?per_page=100`, true), id, pr.head.sha);
    if (pr.state !== 'open' && pr.merged !== true) throw new Error('The linked pull request was closed without merging');
    const response = post(route, formatMessage(id, pr.head.sha, kind, text));
    return { id: response.id, url: response.html_url, head: pr.head.sha };
}

if (require.main === module) {
    try {
        const plan = JSON.parse(readFileSync('docs/ai-development-state.json', 'utf8'));
        const repo = repositoryFromOrigin();
        const result = run(process.argv.slice(2), plan, repo, githubApi, (route, body) =>
            JSON.parse(execFileSync('gh', ['api', '--method', 'POST', route, '--input', '-'], {
                input: JSON.stringify({ body }), encoding: 'utf8'
            }))
        );
        console.log(JSON.stringify(result, null, 2));
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
}

module.exports = { formatMessage, readMessages, run };
