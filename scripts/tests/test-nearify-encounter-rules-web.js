#!/usr/bin/env node

// Web side of 20261210 (Nearify encounter records follow People you met's
// rule). Encounter rows are read-only to members, so the web never writes
// interaction_edges directly; it dismisses through dismiss_interaction_edge.
// Members can't run infer_ble_edges, so the web doesn't poll it.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const ble = read('assets/js/ble-passive-networking.js');
const gravity = read('assets/js/eventModeGravity.js');
const migration = read('supabase/sql/migrations/20261210_nearify_encounter_rules.sql');

// No direct writes to encounter rows from any loaded web script.
for (const [name, src] of [['ble-passive-networking.js', ble], ['eventModeGravity.js', gravity],
  ['node-panel.js', read('assets/js/node-panel.js')], ['nearify-events-panel.js', read('assets/js/nearify-events-panel.js')]]) {
  assert.doesNotMatch(src, /from\('interaction_edges'\)\s*\.(update|insert|upsert|delete)\(/, `${name} writes interaction_edges directly`);
}

// Ignore and block go through the server, with both statuses.
assert.match(ble, /rpc\('dismiss_interaction_edge',\s*\{\s*p_edge_id: edgeId,\s*p_status: 'ignored'/);
assert.match(ble, /rpc\('dismiss_interaction_edge',\s*\{\s*p_edge_id: edgeId,\s*p_status: 'blocked'/);
assert.match(migration, /CREATE OR REPLACE FUNCTION public\.dismiss_interaction_edge\(p_edge_id uuid, p_status text\)/);

// A refused inference reads as "turned off", not as a failure.
assert.match(ble, /error\.code === '42501'[\s\S]{0,80}notifyInfo\('Suggestions from Bluetooth proximity are turned off for now\.'\)/);

// Event Mode doesn't poll inference while it is off.
assert.match(gravity, /EDGE_INFERENCE_ENABLED: false/);
assert.match(gravity, /async function runEdgeInference\(\) \{[\s\S]{0,200}if \(!CONFIG\.EDGE_INFERENCE_ENABLED\) return;/);
assert.match(migration, /REVOKE EXECUTE ON FUNCTION public\.infer_ble_edges\(uuid, integer, integer\) FROM PUBLIC, anon, authenticated;/);

// The scripts are re-fetched after deploy.
const index = read('index.html');
assert.match(index, /ble-passive-networking\.js\?v=encounter-rules-20261210/);
assert.match(index, /eventModeGravity\.js\?v=encounter-rules-20261210/);

console.log('nearify encounter rules (web): ok');
