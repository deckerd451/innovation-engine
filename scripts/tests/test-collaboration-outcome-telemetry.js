#!/usr/bin/env node
// collaboration_outcome_recorded (assets/js/collaboration-concierge.js).
// After a member records a collaboration outcome, exactly one
// collaboration_outcome_recorded event is logged with no options: no
// connection pointer, no outcome value or text. Nothing is logged when saving
// fails. The migration allows the event type and refuses any pointer.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '../..');
const source = fs.readFileSync(path.join(root, 'assets/js/collaboration-concierge.js'), 'utf8');
const migration = fs.readFileSync(
  path.join(root, 'supabase/sql/migrations/20261129i_collaboration_outcome_event_type.sql'), 'utf8');
const plain = (v) => JSON.parse(JSON.stringify(v === undefined ? null : v));

function load({ fail = false } = {}) {
  const calls = [];
  const updates = [];
  const win = new EventTarget();
  win.currentUserProfile = { id: 'a1000000-0000-4000-8000-00000000000a' };
  win.Telemetry = { logEvent: (...args) => { calls.push(plain(args)); } };
  win.supabase = {
    from: (table) => {
      const q = { table, patch: null, filters: [] };
      const chain = {
        update(patch) { q.patch = patch; return chain; },
        eq(col, val) { q.filters.push([col, val]); return chain; },
        select() { return chain; },
        async maybeSingle() {
          updates.push(q);
          return fail ? { data: null, error: { message: 'denied' } } : { data: { id: q.filters[0][1], context_outcome: q.patch.context_outcome }, error: null };
        },
      };
      return chain;
    },
  };
  vm.runInNewContext(source, { window: win, Date, Object, Promise });
  return { concierge: win.CollaborationConcierge, calls, updates };
}

(async () => {
  // 1. Success: one event, type only.
  const ok = load();
  const result = await ok.concierge.recordOutcome('ab000000-0000-4000-8000-0000000000ab', 'learned_something');
  assert.equal(result.success, true);
  assert.equal(ok.updates.length, 1, 'the outcome is still saved on the connection');
  assert.equal(ok.updates[0].patch.context_outcome, 'learned_something');
  assert.deepEqual(ok.calls, [['collaboration_outcome_recorded']], 'exactly one event, with no options');
  const sent = JSON.stringify(ok.calls);
  assert.ok(!sent.includes('learned_something'), 'the outcome value is never sent');
  assert.ok(!sent.includes('ab000000'), 'the connection id is never sent');
  assert.ok(!/entity/i.test(sent), 'no entity pointer is sent');

  // 2. Failure: nothing logged.
  const bad = load({ fail: true });
  assert.equal((await bad.concierge.recordOutcome('ab000000-0000-4000-8000-0000000000ab', 'learned_something')).success, false);
  assert.equal(bad.calls.length, 0, 'no event when saving fails');

  // 3. The source never passes an entity to this event.
  assert.ok(!/logEvent\('collaboration_outcome_recorded',/.test(source), 'no options passed to the event');

  // 4. The migration allows the type and refuses any pointer on it.
  assert.ok(/'collaboration_outcome_recorded'\s*\n\)\);/.test(migration), 'collaboration_outcome_recorded is in the allow-list');
  assert.ok(/event_type <> 'collaboration_outcome_recorded' or \(entity_type is null and entity_id is null\)/.test(migration), 'the no-pointer check is present');

  console.log('collaboration outcome telemetry: ok');
})().catch((err) => { console.error(err); process.exit(1); });
