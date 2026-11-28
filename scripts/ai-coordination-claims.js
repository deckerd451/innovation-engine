#!/usr/bin/env node
'use strict';

const { execFileSync } = require('node:child_process');
const { validScope } = require('./ai-coordination-status');

const ref = 'refs/heads/ai-coordination/claims';
const token = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/;

function git(args, options = {}) {
    return execFileSync('git', args, { encoding: 'utf8', ...options }).trim();
}

function readClaims() {
    const oid = git(['ls-remote', '--refs', 'origin', ref]).split(/\s/)[0];
    if (!oid) return { oid: '', claims: [] };
    git(['fetch', '--no-tags', '--no-write-fetch-head', 'origin', ref]);
    const { version, claims } = JSON.parse(git(['show', `${oid}:claims.json`]));
    if (version !== 1) throw new Error('Invalid coordination claims ledger version');
    validateClaims(claims);
    return { oid, claims };
}

function validateClaims(claims) {
    if (!Array.isArray(claims) || claims.some(claim =>
        !claim || ![claim.task, claim.session, claim.provider].every(value =>
            typeof value === 'string' && token.test(value)) ||
        !Array.isArray(claim.paths) || !claim.paths.length || !claim.paths.every(validScope) ||
        [claim.claimedAt, claim.checkpointAt].some(date =>
            date !== undefined && (typeof date !== 'string' || !Number.isFinite(Date.parse(date))))) ||
        new Set(claims.map(claim => claim.task)).size !== claims.length) {
        throw new Error('Invalid coordination claims ledger');
    }
}

function writeClaims(previousOid, claims, message = 'Update AI task reservations') {
    validateClaims(claims);
    const blob = git(['hash-object', '-w', '--stdin'], {
        input: JSON.stringify({ version: 1, claims }, null, 2) + '\n'
    });
    const tree = git(['mktree'], { input: `100644 blob ${blob}\tclaims.json\n` });
    const parent = previousOid ? ['-p', previousOid] : [];
    const commit = git(['commit-tree', tree, ...parent, '-m', message]);
    git(['push', `--force-with-lease=${ref}:${previousOid}`, 'origin', `${commit}:${ref}`],
        { stdio: ['ignore', 'pipe', 'pipe'] });
    return commit;
}

function reserve(state, claims, taskId, session) {
    const task = state.tasks.find(item => item.id === taskId);
    if (task?.status !== 'eligible') throw new Error(`Task is not currently eligible: ${taskId}`);
    return [...claims, { task: task.id, session, provider: task.suggestedProvider, paths: task.paths, claimedAt: state.generatedAt }];
}

function requireReservation(claims, taskId, session) {
    const claim = claims.find(item => item.task === taskId && item.session === session);
    if (!claim) throw new Error('No matching reservation for this session');
    return claim;
}

function checkpoint(claims, taskId, session, time) {
    const claim = requireReservation(claims, taskId, session);
    return claims.map(item => item === claim ? { ...item, checkpointAt: time } : item);
}

function release(claims, taskId, session) {
    const claim = requireReservation(claims, taskId, session);
    return claims.filter(item => item !== claim);
}

if (require.main === module) {
    const { buildState, collect, repositoryFromOrigin, validatePlan } = require('./ai-coordination-status');
    try {
        const [operation, task, session, extra] = process.argv.slice(2);
        if (!['claim', 'release', 'abandon', 'checkpoint'].includes(operation) || !task || !session ||
            !token.test(task) || !token.test(session) || extra) {
            throw new Error('Usage: node scripts/ai-coordination-claims.js (claim|release|abandon|checkpoint) task-id session-id');
        }
        const ledger = readClaims();
        let next;
        if (operation === 'claim') {
            const remoteMain = git(['ls-remote', '--refs', 'origin', 'refs/heads/main']).split(/\s/)[0];
            if (!remoteMain || git(['rev-parse', 'HEAD']) !== remoteMain) {
                throw new Error('Run the claim command from a checkout at the latest origin main commit');
            }
            const plan = JSON.parse(git(['show', `${remoteMain}:docs/ai-development-state.json`]));
            validatePlan(plan);
            const repository = repositoryFromOrigin();
            const state = buildState(plan, { ...collect(repository, plan), claims: ledger.claims });
            next = reserve(state, ledger.claims, task, session);
            if (git(['ls-remote', '--refs', 'origin', 'refs/heads/main']).split(/\s/)[0] !== remoteMain) {
                throw new Error('Main changed during claim evaluation. Refresh and retry.');
            }
        } else if (operation === 'checkpoint') {
            next = checkpoint(ledger.claims, task, session, new Date().toISOString());
        } else {
            next = release(ledger.claims, task, session);
        }
        try {
            console.log(writeClaims(ledger.oid, next, `AI reservation: ${operation} ${task} (${session})`));
        } catch (error) {
            process.stderr.write(error.stderr ?? '');
            throw new Error('Reservation update was rejected or unconfirmed. Read the ledger before retrying.');
        }
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
}

module.exports = { readClaims, writeClaims, reserve, release, checkpoint };
