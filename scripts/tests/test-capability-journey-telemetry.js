#!/usr/bin/env node
// Capability Journey -> product_events lifecycle (assets/js/capability-journey.js).
// Covers: allow-list includes capability_saved; each step is forwarded once to
// window.Telemetry.logEvent with a fixed event type and no member content;
// views are deduplicated per surface; unknown steps and telemetry failures
// never break the caller; every client event type is allowed by the migration.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '../..');
const source = fs.readFileSync(path.join(root, 'assets/js/capability-journey.js'), 'utf8');
const migration = fs.readFileSync(
  path.join(root, 'supabase/sql/migrations/20261129c_capability_journey_event_types.sql'), 'utf8');

function load(telemetry) {
  const win = new EventTarget();
  if (telemetry !== undefined) win.Telemetry = telemetry;
  const domEvents = [];
  win.addEventListener('innovation-engine:capability-journey', (e) => domEvents.push(e.detail));
  vm.runInNewContext(source, { window: win, CustomEvent, Date, Object, Set });
  return { journey: win.CapabilityJourney, domEvents, win };
}

const calls = [];
// Objects created inside the VM have another realm's prototype; compare as plain JSON.
const plain = (v) => JSON.parse(JSON.stringify(v));
const { journey, domEvents } = load({ logEvent: (type, options) => { calls.push(plain({ type, options })); } });

// 1. Allow-list includes capability_saved; unknown steps are refused.
assert.ok(journey.allowed.has('capability_saved'), 'capability_saved must be allowed');
assert.equal(journey.emit('not_a_step', { surface: 'x' }), false);
assert.equal(calls.length, 0, 'unknown steps are not recorded');

// 2. Each step is forwarded once with only the event type (no content).
const sensitive = { surface: 'project', goal: 'Secret goal', title: 'T', notes: 'N', cost: 9, shared: true, outcome: 'succeeded', taskCount: 3 };
for (const step of ['goal_entered', 'capability_selected', 'capability_saved', 'tasks_imported', 'outcome_recorded']) {
  calls.length = 0;
  assert.equal(journey.emit(step, sensitive), true);
  assert.equal(calls.length, 1, `${step} is recorded exactly once`);
  assert.equal(calls[0].type, journey.eventTypes[step]);
  assert.deepEqual(calls[0].options, {}, `${step} sends no metadata, entity or content`);
}
assert.equal(journey.eventTypes.capability_saved, 'capability_saved');
assert.equal(journey.eventTypes.goal_entered, 'capability_goal_entered');

// 3. Views carry only a per-surface dedupe key (dedupe itself is telemetry.js's job).
calls.length = 0;
journey.emit('capability_viewed', { surface: 'project', title: 'Secret' });
assert.deepEqual(calls, [{ type: 'capability_viewed', options: { dedupeKey: 'surface:project' } }]);
calls.length = 0;
journey.emit('capability_viewed', { surface: { toString() { return 'x'; } } });
assert.deepEqual(calls[0].options, { dedupeKey: 'surface:unknown' }, 'non-string surfaces never leak into the key');

// 4. The in-page DOM event still fires for every allowed step.
assert.ok(domEvents.some((d) => d.name === 'capability_saved'));

// 5. No telemetry loaded (signed out / not yet loaded) and throwing telemetry never break the caller.
assert.equal(load(undefined).journey.emit('capability_saved', { surface: 'assistance' }), true);
const throwing = load({ logEvent: () => { throw new Error('down'); } });
assert.equal(throwing.journey.emit('outcome_recorded', {}), true);

// 6. The legacy window.trackEvent hook is no longer used (avoids double recording).
const legacy = []; const withLegacy = load({ logEvent: () => {} });
withLegacy.win.trackEvent = (...a) => legacy.push(a);
withLegacy.journey.emit('capability_saved', {});
assert.equal(legacy.length, 0, 'events must not also go to window.trackEvent');

// 7. Every client event type is accepted by the migration's allow-list.
for (const type of Object.values(journey.eventTypes)) {
  assert.match(migration, new RegExp(`'${type}'`), `${type} missing from 20261129c`);
}

// 8. Every step the app emits is allowed (catches drift such as capability_saved).
const emitted = new Set();
for (const file of fs.readdirSync(path.join(root, 'assets/js'))) {
  if (!file.endsWith('.js')) continue;
  const text = fs.readFileSync(path.join(root, 'assets/js', file), 'utf8');
  for (const m of text.matchAll(/CapabilityJourney\?\.emit\('([a-z_]+)'/g)) emitted.add(m[1]);
}
const notJourney = new Set(['assistance_message_opened']); // assistance surface, not a capability step; intentionally not recorded
for (const name of emitted) {
  if (notJourney.has(name)) continue;
  assert.ok(journey.allowed.has(name), `emitted step ${name} is not allowed`);
}

console.log('capability journey telemetry: ok');
