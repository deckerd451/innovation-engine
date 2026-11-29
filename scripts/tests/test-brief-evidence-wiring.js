#!/usr/bin/env node
'use strict';

// generateDailyBrief end to end with a fake Supabase client: the evidence
// sections (capability_evidence, needs_and_offers, completed_work) are built
// from the fetch path, and each source is requested with the member scope
// it relies on (own attempts, own tasks, own intents via the function).

const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '../..');
const ME = 'c-me';
const AUTH = 'auth-me';
const tables = {
  community: [
    { id: ME, user_id: AUTH, name: 'Me', skills: ['Product design'], interests: ['climate'] },
    { id: 'ann', user_id: 'a2', name: 'Ann', skills: ['Product design'] },
  ],
  capability_packages: [{ id: 'pkg', title: 'Climate grant kit', goal: 'climate grants', creator_id: 'ann', permission_mode: 'community', evidence_status: 'tested', project_id: 'p1' }],
  capability_attempts: [{ id: 'att', capability_id: 'pkg', member_id: ME, project_id: 'p1', task_ids: ['t1'], outcome_status: 'in_progress', verification_status: 'self_reported' }],
  project_tasks: [{ id: 't1', project_id: 'p1', title: 'Draft', owner_id: ME, completed_at: new Date().toISOString() }],
  projects: [{ id: 'p1', title: 'Food bank app', status: 'open', creator_id: 'ann', required_skills: ['Product design'] }],
};
const calls = [];
function query(table) {
  const chain = {};
  for (const method of ['select', 'eq', 'or', 'is', 'not', 'gte', 'gt', 'in', 'order', 'limit', 'contains']) {
    chain[method] = (...args) => { calls.push({ table, method, args }); return chain; };
  }
  chain.single = () => Promise.resolve({ data: tables[table]?.[0] || null, error: null });
  chain.maybeSingle = chain.single;
  chain.then = (resolve, reject) => Promise.resolve({ data: tables[table] || [], error: null }).then(resolve, reject);
  return chain;
}
global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
global.window = {
  supabase: {
    from: query,
    rpc: (name) => {
      calls.push({ table: 'rpc', method: name, args: [] });
      return Promise.resolve({
        data: name === 'get_my_community_intents'
          ? { success: true, intents: [{ id: 'i1', intent_type: 'seeking', subject_label: 'Product design', active: true, starts_at: '2026-01-01T00:00:00Z' }] }
          : null,
        error: null,
      });
    },
  },
};

(async () => {
  const originalDebug = console.debug;
  console.debug = () => {};
  const engine = await import(pathToFileURL(path.join(root, 'assets/js/intelligence/daily-brief-engine.js')).href);
  const brief = await engine.generateDailyBrief({ userAuthId: AUTH });
  console.debug = originalDebug;

  const categories = (key) => brief.sections[key].map(item => item.category);
  // The attempt's only task is done, so it appears once, as "Record how it went".
  assert.deepEqual(categories('capability_evidence'), [], 'a ready attempt is not repeated in capability_evidence');
  assert.deepEqual(categories('needs_and_offers'), ['stated_need']);
  assert.deepEqual(categories('completed_work'), ['capability_attempt_ready', 'completed_work']);
  for (const key of ['capability_evidence', 'needs_and_offers', 'completed_work']) {
    for (const item of brief.sections[key]) {
      assert.ok(item.evidence?.source && item.evidence.permissionBasis && item.evidence.visibility, `${key}: evidence fields`);
    }
  }
  for (const source of ['capability_packages', 'capability_attempts', 'community_intents', 'project_tasks_completed', 'project_tasks_for_attempts']) {
    assert.ok(brief.meta.used_sources.includes(source), `${source} was read`);
  }

  const has = (table, method, test) => calls.some(c => c.table === table && c.method === method && test(c.args));
  assert.ok(has('capability_attempts', 'eq', a => a[0] === 'member_id' && a[1] === ME), 'own attempts only');
  assert.ok(has('capability_packages', 'or', a => a[0] === `permission_mode.eq.community,creator_id.eq.${ME}`), 'shared or own packages only');
  assert.ok(has('project_tasks', 'eq', a => a[0] === 'owner_id' && a[1] === ME), 'own tasks only');
  assert.ok(has('project_tasks', 'in', a => a[0] === 'id' && a[1].join() === 't1'), 'attempt tasks by id');
  assert.ok(has('rpc', 'get_my_community_intents', () => true), 'own intents through the function');
  assert.ok(!calls.some(c => c.table === 'community_intent_statements'), 'intents table never queried directly');

  console.log('daily brief evidence wiring: ok');
})().catch((error) => { console.error(error); process.exit(1); });
