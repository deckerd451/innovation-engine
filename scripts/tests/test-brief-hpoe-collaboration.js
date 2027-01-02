#!/usr/bin/env node
'use strict';

// Daily Brief x HPOE voluntary collaboration (collaboration section):
//  1. nothing is read unless the pilot flag is on, and nothing beyond
//     hpoe_status is read for members who have not opted in; reusable
//     outcomes only with their own flag and only for jointly confirmed rows
//  2. only the consent-checked functions are called; HPOE tables are never
//     queried directly
//  3. bilateral confirmation is verified_contribution; started is attempted;
//     an invitation is not evidence; an unconfirmed outcome is declared
//  4. items are pair-private: never in the community summary, never naming
//     anyone the server did not return as the collaborator
//  5. Journey 4: one item per collaboration at its stage, with the one next
//     step (accepted -> start, started -> confirm, both confirmed -> record
//     an outcome, a proposal -> confirm it), an action that opens that
//     collaboration on Home, no action while waiting on the other member or
//     when actions are paused, and no outcome prompt when outcomes could not
//     be read

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '../..');
const ME = 'c-me';
const AUTH = 'auth-me';
const calls = [];
let status = { eligible: true, enrolled: true, pending: true };
let failing = new Set();
const collaborations = [
  { id: 'acc', incoming: false, recipe: 'coding', phase: 'accepted', own_confirmed: false, jointly_confirmed: false, peer_profile_id: 'ann' },
  { id: 'both-none', incoming: false, recipe: 'coding', phase: 'started', own_confirmed: true, jointly_confirmed: true, peer_profile_id: 'ann' },
  { id: 'both-peer', incoming: false, recipe: 'garden', phase: 'started', own_confirmed: true, jointly_confirmed: true, peer_profile_id: 'bo' },
  { id: 'both-mine', incoming: true, recipe: 'garden', phase: 'started', own_confirmed: true, jointly_confirmed: true, peer_profile_id: 'bo' },
  { id: 'both-reuse', incoming: false, recipe: 'coding', phase: 'started', own_confirmed: true, jointly_confirmed: true, peer_profile_id: 'ann' },
  { id: 'both-reused-me', incoming: true, recipe: 'coding', phase: 'started', own_confirmed: true, jointly_confirmed: true, peer_profile_id: 'ann' },
  { id: 'inv', incoming: true, recipe: 'garden', phase: 'invited', own_confirmed: false, jointly_confirmed: false, peer_profile_id: null },
  { id: 'out', incoming: false, recipe: 'garden', phase: 'invited', own_confirmed: false, jointly_confirmed: false, peer_profile_id: null },
  { id: 'started', incoming: false, recipe: 'coding', phase: 'started', own_confirmed: false, jointly_confirmed: false, peer_profile_id: 'ann' },
  { id: 'mine-confirmed', incoming: false, recipe: 'coding', phase: 'started', own_confirmed: true, jointly_confirmed: false, peer_profile_id: 'ann' },
  { id: 'both', incoming: true, recipe: 'garden', phase: 'started', own_confirmed: true, jointly_confirmed: true, peer_profile_id: 'bo' },
  { id: 'declined', incoming: true, recipe: 'garden', phase: 'declined', own_confirmed: false, jointly_confirmed: false, peer_profile_id: null },
];
const outcomes = [
  { proposal_id: 'o1', collaboration_id: 'both', kind: 'shared_resource', description: 'PAIR-PRIVATE-DESCRIPTION', own_proposal: false, confirmed: true, own_reuse: true, joint_reuse: true },
  { proposal_id: 'o2', collaboration_id: 'both-peer', kind: 'asset', description: 'PAIR-PRIVATE-PROPOSAL', own_proposal: false, confirmed: false, own_reuse: false, joint_reuse: false },
  { proposal_id: 'o3', collaboration_id: 'both-mine', kind: 'capability', description: 'PAIR-PRIVATE-MINE', own_proposal: true, confirmed: false, own_reuse: false, joint_reuse: false },
  { proposal_id: 'o4', collaboration_id: 'both-reuse', kind: 'asset', description: 'PAIR-PRIVATE-REUSE', own_proposal: true, confirmed: true, own_reuse: false, joint_reuse: false },
  { proposal_id: 'o5', collaboration_id: 'both-reused-me', kind: 'asset', description: 'PAIR-PRIVATE-REUSED', own_proposal: false, confirmed: true, own_reuse: true, joint_reuse: false },
];

function query(table) {
  const chain = {};
  for (const method of ['select', 'eq', 'or', 'is', 'not', 'gte', 'gt', 'in', 'order', 'limit', 'contains']) chain[method] = () => chain;
  chain.single = () => Promise.resolve({ data: table === 'community' ? { id: ME, user_id: AUTH, name: 'Me' } : null, error: null });
  chain.maybeSingle = chain.single;
  chain.then = (resolve, reject) => {
    calls.push(`from ${table}`);
    const data = table === 'community' ? [{ id: ME, user_id: AUTH, name: 'Me' }, { id: 'ann', name: 'Ann' }, { id: 'bo', name: 'Bo' }, { id: 'cy', name: 'Cy' }] : [];
    return Promise.resolve({ data, error: null }).then(resolve, reject);
  };
  return chain;
}
global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
global.window = {
  supabase: {
    from: query,
    rpc: (name, args) => {
      calls.push(`rpc ${name} ${JSON.stringify(args || {})}`);
      if (failing.has(name)) return Promise.resolve({ data: null, error: { message: 'unavailable' } });
      const data = {
        hpoe_status: [status],
        hpoe_my_collaborations: collaborations,
        hpoe_my_reusable_outcomes: outcomes,
        get_my_community_intents: { success: true, intents: [] },
      }[name];
      return Promise.resolve({ data: data ?? null, error: null });
    },
  },
  HPOECollaboration: { recipeTitle: key => ({ garden: 'Explore a small community garden', coding: 'Explore a beginner coding session' })[key] || null },
};

(async () => {
  const originalDebug = console.debug;
  console.debug = () => {};
  const adapter = await import(pathToFileURL(path.join(root, 'assets/js/intelligence/evidence-adapter.js')).href);
  const engine = await import(pathToFileURL(path.join(root, 'assets/js/intelligence/daily-brief-engine.js')).href);
  const run = async (maxItems) => { calls.length = 0; return engine.generateDailyBrief({ userAuthId: AUTH, ...(maxItems ? { maxItems } : {}) }); };
  const rpcs = () => calls.filter(c => c.startsWith('rpc hpoe'));

  // --- 1. Flags and enrollment gate reads ----------------------------------
  window.HPOECollaborationPilot = false;
  let brief = await run();
  assert.deepEqual(rpcs(), [], 'pilot off: no HPOE call at all');
  assert.deepEqual(brief.sections.collaboration, []);

  window.HPOECollaborationPilot = true;
  status = { eligible: true, enrolled: false, pending: false };
  brief = await run();
  assert.deepEqual(rpcs().map(c => c.split(' ')[1]), ['hpoe_status'], 'not opted in: only the status check');
  assert.deepEqual(brief.sections.collaboration, [], 'and nothing that nudges opting in');

  status = { eligible: true, enrolled: true, pending: true };
  window.HPOEReusableOutcomes = false;
  brief = await run();
  assert.deepEqual(rpcs().map(c => c.split(' ')[1]), ['hpoe_status', 'hpoe_my_collaborations'], 'outcomes need their own flag');
  assert.ok(rpcs()[0].includes(`"p_actor":"${AUTH}"`), 'the actor is the signed-in auth user');

  window.HPOEReusableOutcomes = true;
  brief = await run();
  const outcomeCall = rpcs().find(c => c.includes('hpoe_my_reusable_outcomes'));
  assert.ok(outcomeCall && outcomeCall.includes('"p_collaborations":["both-none","both-peer","both-mine","both-reuse","both-reused-me","both"]'), 'outcomes only for jointly confirmed collaborations');

  // --- 2. Only consent-checked functions -----------------------------------
  assert.ok(!calls.some(c => /^from hpoe_/.test(c)), 'HPOE tables are never queried directly');
  console.debug = originalDebug;

  // --- 3. Levels ------------------------------------------------------------
  const byId = id => adapter.hpoeCollaborationEvidence(collaborations.find(r => r.id === id), { viewerId: ME });
  assert.equal(byId('both').level, 'verified_contribution', 'bilateral confirmation');
  assert.equal(byId('started').level, 'attempted');
  assert.equal(byId('inv'), null, 'an invitation is not evidence');
  assert.equal(byId('declined'), null);
  assert.equal(adapter.hpoeOutcomeEvidence({ ...outcomes[0], confirmed: false }, { viewerId: ME }).level, 'declared', 'an unconfirmed outcome is only a proposal');
  assert.equal(adapter.hpoeOutcomeEvidence(outcomes[0], { viewerId: ME }).visibility, 'you_and_collaborator');

  // --- Items: one per collaboration, at its stage (Journey 4) ---------------
  brief = await run(20);
  let items = brief.sections.collaboration;
  const stageOf = id => items.find(entry => entry.collaboration_id === id)?.stage || null;
  assert.deepEqual(
    Object.fromEntries(collaborations.map(row => [row.id, stageOf(row.id)])),
    { acc: 'start', 'both-none': 'outcome', 'both-peer': 'outcome_confirm', 'both-mine': 'outcome_waiting', 'both-reuse': 'reuse', 'both-reused-me': 'reuse_waiting', inv: 'invitation', out: null, started: 'confirm', 'mine-confirmed': 'waiting', both: 'confirmed', declined: null },
    'each collaboration at its stage; nothing for an outgoing invitation or a declined one');
  const item = id => items.find(entry => entry.collaboration_id === id);
  // The next step and its action.
  assert.deepEqual(item('inv').action, { type: 'hpoe_open', collaborationId: 'inv', label: 'Review invitation' });
  assert.deepEqual(item('acc').action, { type: 'hpoe_open', collaborationId: 'acc', label: 'Record that we started' });
  assert.deepEqual(item('started').action, { type: 'hpoe_open', collaborationId: 'started', label: 'Confirm the first action' });
  assert.deepEqual(item('both-none').action, { type: 'hpoe_open', collaborationId: 'both-none', label: 'Record what came out of it', focus: 'propose' });
  assert.deepEqual(item('both-peer').action, { type: 'hpoe_open', collaborationId: 'both-peer', label: 'Review the outcome', focus: 'confirm' });
  assert.deepEqual(item('both-reuse').action, { type: 'hpoe_open', collaborationId: 'both-reuse', label: 'Report that you reused it', focus: 'reuse' });
  for (const id of ['mine-confirmed', 'both-mine', 'both-reused-me', 'both']) assert.equal(item(id).action, null, `${id}: nothing for the member to do`);
  // A proposal is never shown as confirmed: the proposer waits, the other member reviews.
  assert.doesNotMatch(item('both-mine').headline + item('both-mine').subhead, /confirmed an outcome|Confirmed outcome/);
  assert.doesNotMatch(item('both-peer').headline + item('both-peer').subhead, /confirmed an outcome|Confirmed outcome/);
  assert.match(item('both-reuse').subhead, /Confirmed outcome: asset · report it when you use it/);
  assert.match(item('both-reused-me').subhead, /Waiting for Ann to report reusing it too/);
  assert.equal(item('both-reuse').supporting_evidence[0].level, 'verified_contribution', 'a confirmed outcome');
  // Wording, levels and privacy.
  assert.match(item('inv').headline, /invited you to explore "Explore a small community garden"/);
  assert.equal(item('inv').evidence, null, 'an invitation is not evidence');
  assert.equal(item('inv').provenance.permissionBasis, 'hpoe_pilot_opt_in');
  assert.deepEqual(item('inv').primary_refs, [], 'an invitation names nobody before it is accepted');
  assert.match(item('acc').headline, /You both agreed to explore "Explore a beginner coding session"\. When you begin, record that you started\./);
  assert.match(item('acc').subhead, /With Ann · agreed, not started yet/);
  assert.equal(item('acc').evidence.level, 'declared', 'agreeing is a declaration, not a contribution');
  assert.match(item('started').subhead, /With Ann/);
  assert.match(item('mine-confirmed').subhead, /waiting for Ann to confirm too/);
  assert.match(item('both-peer').headline, /Bo proposed an outcome/);
  assert.equal(item('both-peer').supporting_evidence[0].level, 'declared', 'a proposal is not yet a confirmed outcome');
  assert.match(item('both-mine').subhead, /Waiting for Bo to confirm it/);
  assert.match(item('both').headline, /You and Bo both confirmed the first action/);
  assert.match(item('both').subhead, /Confirmed outcome: shared resource · both reported reusing it/);
  assert.equal(item('both').evidence.level, 'verified_contribution', 'bilateral confirmation');
  assert.equal(item('both').supporting_evidence[0].level, 'verified_contribution');
  assert.doesNotMatch(JSON.stringify(items), /PAIR-PRIVATE/, 'outcome descriptions are not copied into the brief');
  assert.doesNotMatch(JSON.stringify(items), /\bCy\b/, 'nobody other than the returned collaborator is named');
  // Ordering: what someone is waiting on first (an invitation, then an
  // outcome proposed to the member), then the member's own next steps;
  // waiting and done last.
  assert.deepEqual(items.slice(0, 3).map(entry => entry.stage), ['invitation', 'outcome_confirm', 'start']);
  assert.deepEqual(items.slice(-1).map(entry => entry.stage), ['confirmed']);
  // The default brief keeps the top five, and both steps someone is waiting
  // on survive that cap (Home's Needs your attention reads this section).
  const topFive = (await run()).sections.collaboration;
  assert.equal(topFive.length, 5);
  assert.deepEqual(topFive.filter(entry => ['invitation', 'outcome_confirm'].includes(entry.stage)).map(entry => entry.stage), ['invitation', 'outcome_confirm']);
  // Even with more of the member's own next steps than the cap holds.
  const extra = [1, 2, 3, 4, 5].map(n => ({ id: `acc-extra-${n}`, incoming: false, recipe: 'coding', phase: 'accepted', own_confirmed: false, jointly_confirmed: false, peer_profile_id: 'ann' }));
  collaborations.push(...extra);
  const crowded = (await run()).sections.collaboration;
  collaborations.splice(collaborations.length - extra.length, extra.length);
  assert.deepEqual(crowded.slice(0, 2).map(entry => entry.collaboration_id), ['inv', 'both-peer'], 'an invitation and a proposed outcome are never capped out');

  // --- Failed and paused states ---------------------------------------------
  failing = new Set(['hpoe_my_reusable_outcomes']);
  items = (await run(20)).sections.collaboration;
  assert.equal(items.find(entry => entry.collaboration_id === 'both-none').stage, 'confirmed', 'outcomes unreadable: no "record an outcome" prompt');
  assert.ok(!items.some(entry => entry.stage.startsWith('outcome')), 'and no outcome stage at all');
  window.HPOEReusableOutcomes = false;
  items = (await run(20)).sections.collaboration;
  assert.ok(!items.some(entry => entry.stage.startsWith('outcome')), 'outcomes off: no outcome prompts');
  window.HPOEReusableOutcomes = true;
  failing = new Set(['hpoe_my_collaborations']);
  assert.deepEqual((await run(20)).sections.collaboration, [], 'collaborations unreadable: nothing, and no error');
  failing = new Set(['hpoe_status']);
  assert.deepEqual((await run(20)).sections.collaboration, [], 'status unreadable: nothing');
  failing = new Set();
  status = { eligible: false, enrolled: true, pending: false };
  items = (await run(20)).sections.collaboration;
  assert.ok(items.length && items.every(entry => entry.action === null), 'actions paused for the account: items stay, without actions');
  status = { eligible: true, enrolled: true, pending: true };

  // --- 4. Never in the community summary -----------------------------------
  assert.doesNotMatch(JSON.stringify(brief.community), /hpoe|collaborat|Bo\b|Ann\b/i, 'HPOE never reaches the community summary');
  const source = fs.readFileSync(path.join(root, 'assets/js/intelligence/daily-brief-engine.js'), 'utf8');
  const communityBuilder = source.slice(source.indexOf('function _buildCommunityOpen'), source.indexOf('function _buildOpportunitiesForYou'));
  assert.doesNotMatch(communityBuilder, /hpoe/i);
  assert.match(fs.readFileSync(path.join(root, 'assets/js/start-daily-digest.js'), 'utf8'), /key: 'collaboration'/);
  assert.match(fs.readFileSync(path.join(root, 'assets/js/hpoe-collaboration.js'), 'utf8'), /recipeTitle, openCollaboration, closePage, mount \}\)/);

  console.log('daily brief hpoe collaboration: ok');
})().catch((error) => { console.error(error); process.exit(1); });
