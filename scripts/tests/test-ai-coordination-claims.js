#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { readClaims, writeClaims, reserve, release, checkpoint } = require('../ai-coordination-claims');

const base = mkdtempSync(path.join(tmpdir(), 'ie-coordination-'));
const start = process.cwd();
const git = args => execFileSync('git', args, { stdio: ['ignore', 'pipe', 'pipe'] });
const state = { generatedAt: '2026-11-28T00:00:00Z', tasks: [
    { id: 'first', status: 'eligible', suggestedProvider: 'work', paths: ['docs'] },
    { id: 'blocked', status: 'scope_conflict' }
] };

try {
    const origin = path.join(base, 'origin.git');
    git(['init', '--bare', '--quiet', origin]);
    for (const name of ['one', 'two']) {
        const checkout = path.join(base, name);
        git(['init', '--quiet', checkout]);
        process.chdir(checkout);
        git(['remote', 'add', 'origin', origin]);
        git(['config', 'user.name', 'Reservation Test']);
        git(['config', 'user.email', 'test@example.invalid']);
    }
    const first = readClaims();
    assert.deepEqual(first, { oid: '', claims: [] });
    const candidateTwo = reserve(state, first.claims, 'first', 'session-two');
    process.chdir(path.join(base, 'one'));
    const reservation = reserve(state, [], 'first', 'session-one');
    for (const paths of [['./docs'], ['docs/../scripts'], ['docs\\private'], ['.git/hooks']]) {
        assert.throws(() => writeClaims(first.oid, [{ ...reservation[0], paths }]), /Invalid coordination claims ledger/);
    }
    assert.throws(() => writeClaims(first.oid, [null]), /Invalid coordination claims ledger/);
    const oid = writeClaims(first.oid, reservation);
    process.chdir(path.join(base, 'two'));
    assert.throws(() => writeClaims(first.oid, candidateTwo), /stale info/);
    assert.deepEqual(readClaims(), { oid, claims: reservation });
    assert.throws(() => release(reservation, 'first', 'session-two'), /No matching/);
    assert.throws(() => reserve(state, [], 'blocked', 'session-two'), /not currently eligible/);
    assert.throws(() => checkpoint(reservation, 'first', 'session-two', state.generatedAt), /No matching/);
    const progress = checkpoint(reservation, 'first', 'session-one', state.generatedAt);
    const checkpointOid = writeClaims(oid, progress);
    assert.deepEqual(readClaims(), { oid: checkpointOid, claims: progress });
    const next = writeClaims(checkpointOid, release(progress, 'first', 'session-one'));
    assert.deepEqual(readClaims(), { oid: next, claims: [] });
    assert.throws(() => writeClaims(oid, reservation), /stale info/);
    console.log('AI reservations: competing creation and update rejected, ownership and release passed');
} finally {
    process.chdir(start);
    rmSync(base, { recursive: true, force: true });
}
