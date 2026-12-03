#!/usr/bin/env node
'use strict';

// Runs the snapshots recorded by hpoe-outcome-journey-db.sql (what each
// participant's real HPOE functions returned after each step) through the
// real Daily Brief engine and the brief's source labels, and checks what each
// participant would see on Home: the stage, the one next action (and which
// control it opens), and that no outcome is ever shown as confirmed before
// both participants confirmed it.
//
//   node scripts/tests/hpoe-outcome-journey-check.js <snapshots.json>

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '../..');
const snapshots = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const PEOPLE = {
  A: { id: '1a000000-0000-4000-8000-0000000000a1', user_id: '0a000000-0000-4000-8000-0000000000a1', name: 'Ana' },
  B: { id: '1a000000-0000-4000-8000-0000000000b2', user_id: '0a000000-0000-4000-8000-0000000000b2', name: 'Ben' },
  C: { id: '1a000000-0000-4000-8000-0000000000c3', user_id: '0a000000-0000-4000-8000-0000000000c3', name: 'Cy' },
};

// What each participant should see after each step:
// [stage, action label, control it opens] (null: no collaboration item).
const EXPECTED = {
  invited:           { A: null, B: ['invitation', 'Review invitation', null] },
  accepted:          { A: ['start', 'Record that we started', null], B: ['start', 'Record that we started', null] },
  started:           { A: ['confirm', 'Confirm the first action', null], B: ['confirm', 'Confirm the first action', null] },
  a_confirmed:       { A: ['waiting', null, null], B: ['confirm', 'Confirm the first action', null] },
  jointly_confirmed: { A: ['outcome', 'Record what came out of it', 'propose'], B: ['outcome', 'Record what came out of it', 'propose'] },
  proposed:          { A: ['outcome_waiting', null, null], B: ['outcome_confirm', 'Review the outcome', 'confirm'] },
  still_proposed:    { A: ['outcome_waiting', null, null], B: ['outcome_confirm', 'Review the outcome', 'confirm'] },
  outcome_confirmed: { A: ['reuse', 'Report that you reused it', 'reuse'], B: ['reuse', 'Report that you reused it', 'reuse'] },
  a_reused:          { A: ['reuse_waiting', null, null], B: ['reuse', 'Report that you reused it', 'reuse'] },
  both_reused:       { A: ['confirmed', null, null], B: ['confirmed', null, null] },
  withdrawn:         { A: ['outcome', 'Record what came out of it', 'propose'], B: ['outcome', 'Record what came out of it', 'propose'] },
  outsider:          { C: null },
};
const EXPECTED_LABEL = {
  invitation: 'Invitation · not yet accepted',
  start: 'Agreed · not started',
  confirm: 'Started · not yet confirmed by both',
  waiting: 'Started · not yet confirmed by both',
  outcome: 'First action confirmed by both · no outcome yet',
  outcome_confirm: 'Outcome proposed · not confirmed by both',
  outcome_waiting: 'Outcome proposed · not confirmed by both',
  reuse: 'Outcome confirmed by both of you',
  reuse_waiting: 'Outcome confirmed by both of you',
  confirmed: 'Outcome confirmed and reused by both of you',
};

// The brief's label helpers, from start-daily-digest.js itself.
const digest = fs.readFileSync(path.join(root, 'assets/js/start-daily-digest.js'), 'utf8');
const helpers = digest.slice(digest.indexOf('// HPOE collaboration stages'), digest.indexOf('function _renderBriefItem('));
const labels = {};
vm.runInNewContext(helpers + '\nthis.label = _briefEvidenceLabel;', labels);

(async () => {
  console.debug = () => {};
  global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  global.window = { HPOECollaborationPilot: true, HPOEReusableOutcomes: true, HPOECollaboration: { recipeTitle: () => 'Explore a small community garden' } };
  const engine = await import(pathToFileURL(path.join(root, 'assets/js/intelligence/daily-brief-engine.js')).href);

  const seen = new Set();
  for (const snap of snapshots) {
    const me = PEOPLE[snap.viewer];
    const query = table => {
      const chain = {};
      for (const m of ['select', 'eq', 'or', 'is', 'not', 'gte', 'gt', 'in', 'order', 'limit', 'contains', 'neq', 'ilike']) chain[m] = () => chain;
      chain.single = () => Promise.resolve({ data: table === 'community' ? me : null, error: null });
      chain.maybeSingle = chain.single;
      chain.then = (resolve, reject) => Promise.resolve({ data: table === 'community' ? Object.values(PEOPLE) : [], error: null }).then(resolve, reject);
      return chain;
    };
    window.supabase = {
      from: query,
      rpc: (name, args) => {
        if (name === 'hpoe_status') return Promise.resolve({ data: snap.status ? [snap.status] : [], error: null });
        if (name === 'hpoe_my_collaborations') return Promise.resolve({ data: snap.collaborations, error: null });
        if (name === 'hpoe_my_reusable_outcomes') return Promise.resolve({ data: snap.outcomes.filter(o => args.p_collaborations.includes(o.collaboration_id)), error: null });
        return Promise.resolve({ data: name === 'get_my_community_intents' ? { success: true, intents: [] } : null, error: null });
      },
    };
    const brief = await engine.generateDailyBrief({ userAuthId: me.user_id, maxItems: 20 });
    const items = brief.sections.collaboration;
    const want = EXPECTED[snap.step]?.[snap.viewer];
    assert.ok(want !== undefined, `no expectation for ${snap.step}/${snap.viewer}`);
    const where = `${snap.step}, as ${PEOPLE[snap.viewer].name}`;
    if (want === null) {
      assert.equal(items.length, 0, `${where}: nothing to show`);
    } else {
      assert.equal(items.length, 1, `${where}: one item for the one collaboration`);
      const [item] = items;
      const [stage, actionLabel, focus] = want;
      assert.equal(item.stage, stage, `${where}: stage`);
      assert.equal(item.action?.label ?? null, actionLabel, `${where}: next action`);
      assert.equal(item.action?.focus ?? null, focus, `${where}: control it opens`);
      if (item.action) assert.equal(item.action.collaborationId, String(snap.collaborations[0].id), `${where}: opens this collaboration, not a profile`);
      const label = labels.label(item);
      assert.equal(label?.text, EXPECTED_LABEL[stage], `${where}: source label`);
      // Never confirmed before both confirm.
      const outcome = snap.outcomes[0];
      const confirmedOutcome = outcome?.confirmed === true;
      const text = `${item.headline} ${item.subhead} ${label.text}`;
      if (!confirmedOutcome) assert.doesNotMatch(text, /Outcome confirmed|Confirmed outcome|confirmed an outcome/, `${where}: no outcome shown as confirmed`);
      if (!snap.collaborations[0].jointly_confirmed) assert.doesNotMatch(text, /both confirmed|(?<!not yet )confirmed by both/i, `${where}: first action not shown as confirmed by both`);
      assert.doesNotMatch(JSON.stringify(item), /Shared planting checklist/, `${where}: the outcome's text stays in the panel`);
      assert.doesNotMatch(JSON.stringify(item), /\bCy\b/, `${where}: nobody else is named`);
    }
    seen.add(`${snap.step}/${snap.viewer}`);
  }
  for (const [step, viewers] of Object.entries(EXPECTED)) {
    for (const viewer of Object.keys(viewers)) assert.ok(seen.has(`${step}/${viewer}`), `snapshot missing: ${step}/${viewer}`);
  }
  console.log(`collaboration outcome journey: ${snapshots.length} snapshots from both participants ok`);
})().catch((error) => { console.error(error); process.exit(1); });
