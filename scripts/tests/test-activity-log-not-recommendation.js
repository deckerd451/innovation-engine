#!/usr/bin/env node
'use strict';

// activity_log is a self-authored client log whose rows have not been
// reliably bound to their author, so it must not change what the Daily
// Brief or the suggestions engine recommends:
//  1. the brief never requests activity_log; "Recently Active" still works
//     from recency and the entities' own counters, and a stale project
//     cannot be made eligible by log rows
//  2. coordination-detector-v2 produces no momentum_shift suggestions and
//     never queries activity_log
//  3. no loaded recommendation module reads activity_log

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '../..');
const AUTH = 'auth-me';
const ME = 'c-me';
const DAY = 86400000;
const now = new Date('2026-11-29T12:00:00Z');
const calls = [];
function query(table) {
  const chain = {};
  for (const method of ['select', 'eq', 'or', 'is', 'not', 'gte', 'gt', 'lt', 'in', 'order', 'limit', 'contains']) chain[method] = () => chain;
  chain.single = () => Promise.resolve({ data: table === 'community' ? { id: ME, user_id: AUTH, name: 'Me' } : null, error: null });
  chain.maybeSingle = chain.single;
  chain.then = (resolve, reject) => {
    calls.push(table);
    const data = {
      community: [{ id: ME, user_id: AUTH, name: 'Me' }],
      projects: [
        { id: 'fresh', title: 'Fresh project', status: 'open', updated_at: new Date(now.getTime() - DAY).toISOString() },
        { id: 'stale', title: 'Stale project', status: 'open', updated_at: new Date(now.getTime() - 90 * DAY).toISOString() },
      ],
      // If the brief still read the log, these rows would make "stale" eligible.
      activity_log: Array.from({ length: 50 }, () => ({ project_id: 'stale', action_type: 'task_completed', created_at: now.toISOString() })),
    }[table] || [];
    return Promise.resolve({ data, error: null }).then(resolve, reject);
  };
  return chain;
}
global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
global.window = { supabase: { from: query, rpc: () => Promise.resolve({ data: null, error: null }) } };

(async () => {
  const originalDebug = console.debug;
  console.debug = () => {};
  const engine = await import(pathToFileURL(path.join(root, 'assets/js/intelligence/daily-brief-engine.js')).href);
  const brief = await engine.generateDailyBrief({ userAuthId: AUTH, now });
  console.debug = originalDebug;
  assert.ok(!calls.includes('activity_log'), 'the brief never requests activity_log');
  assert.ok(!brief.meta.used_sources.includes('activity_log'));
  const moving = brief.sections.signals_moving.map(item => item.primary_refs?.[0]?.nodeId);
  assert.ok(moving.includes('fresh'), 'recently updated projects still appear in Recently Active');
  assert.ok(!moving.includes('stale'), 'log rows cannot make a stale project eligible');

  // Coordination detector v2: no momentum shifts and no activity_log query.
  calls.length = 0;
  const { CoordinationDetectorV2 } = await import(pathToFileURL(path.join(root, 'assets/js/intelligence/coordination-detector-v2.js')).href);
  const detector = new CoordinationDetectorV2();
  const shifts = await detector.detectMomentumShifts({ id: ME }, { projectIds: ['stale'] }, {});
  assert.deepEqual(shifts, []);
  assert.ok(!calls.includes('activity_log'), 'momentum detection never queries activity_log');

  // Loaded recommendation modules do not read activity_log.
  for (const file of ['assets/js/intelligence/daily-brief-engine.js', 'assets/js/intelligence/coordination-detector-v2.js']) {
    const code = fs.readFileSync(path.join(root, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    assert.doesNotMatch(code, /from\(\s*['"]activity_log['"]\s*\)/, `${file} reads activity_log`);
  }

  console.log('activity_log does not drive recommendations: ok');
})().catch((error) => { console.error(error); process.exit(1); });
