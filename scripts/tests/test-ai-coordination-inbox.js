#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const { formatMessage, run } = require('../ai-coordination-inbox');

const head = 'a'.repeat(40);
const previous = 'b'.repeat(40);
const repository = 'example/repository';
const plan = { version: 1, providers: {}, tasks: [
    { id: 'task', pr: 2, paths: [], dependsOn: [], priority: 1, acceptance: 'Deliver' }
] };
const current = formatMessage('task', head, 'handoff', 'Ready for independent review');
const stale = formatMessage('task', previous, 'checkpoint', 'Previous attempt');
const comments = [
    { id: 1, body: current, user: { type: 'User', login: 'peer' }, author_association: 'COLLABORATOR' },
    { id: 2, body: current, user: { type: 'User', login: 'outsider' }, author_association: 'NONE' },
    { id: 3, body: stale, user: { type: 'Bot', login: 'chatgpt-codex-connector[bot]' } },
    { id: 4, body: current.replace('Ready', '@claude'), user: { type: 'User', login: 'peer' }, author_association: 'COLLABORATOR' }
];
function api(route, paginate) {
    if (route === `repos/${repository}/pulls/2`) return { number: 2, state: 'open', head: { sha: head } };
    assert.equal(route, `repos/${repository}/issues/2/comments?per_page=100`);
    assert.equal(paginate, true);
    return comments;
}
const neverPost = () => assert.fail('Read or invalid send must not post');
const received = run(['read', 'task'], plan, repository, api, neverPost);
assert.deepEqual(received.map(message => [message.id, message.current]), [[1, true], [3, false]]);
assert.throws(() => run(['send', 'task', 'handoff', '@codex review'], plan, repository, api, neverPost), /without mentions/);
const result = run(['send', 'task', 'handoff', 'Ready for independent review'], plan, repository, api, (route, body) => {
    assert.equal(route, `repos/${repository}/issues/2/comments`);
    assert.equal(body, current);
    return { id: 5, html_url: 'https://github.com/example/repository/pull/2#issuecomment-5' };
});
assert.equal(result.head, head);
assert.equal(result.id, 5);
console.log('Coordination inbox: scoped, non-triggering messages and stale heads passed');
