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

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '../..');
const ME = 'c-me';
const AUTH = 'auth-me';
const calls = [];
let status = { eligible: true, enrolled: true, pending: true };
const collaborations = [
  { id: 'inv', incoming: true, recipe: 'garden', phase: 'invited', own_confirmed: false, jointly_confirmed: false, peer_profile_id: null },
  { id: 'out', incoming: false, recipe: 'garden', phase: 'invited', own_confirmed: false, jointly_confirmed: false, peer_profile_id: null },
  { id: 'started', incoming: false, recipe: 'coding', phase: 'started', own_confirmed: false, jointly_confirmed: false, peer_profile_id: 'ann' },
  { id: 'mine-confirmed', incoming: false, recipe: 'coding', phase: 'started', own_confirmed: true, jointly_confirmed: false, peer_profile_id: 'ann' },
  { id: 'both', incoming: true, recipe: 'garden', phase: 'started', own_confirmed: true, jointly_confirmed: true, peer_profile_id: 'bo' },
  { id: 'declined', incoming: true, recipe: 'garden', phase: 'declined', own_confirmed: false, jointly_confirmed: false, peer_profile_id: null },
];
const outcomes = [{ proposal_id: 'o1', collaboration_id: 'both', kind: 'shared_resource', description: 'PAIR-PRIVATE-DESCRIPTION', own_proposal: false, confirmed: true, own_reuse: true, joint_reuse: true }];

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
  const run = async () => { calls.length = 0; return engine.generateDailyBrief({ userAuthId: AUTH }); };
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
  assert.ok(outcomeCall && outcomeCall.includes('"p_collaborations":["both"]'), 'outcomes only for jointly confirmed collaborations');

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

  // --- Items ----------------------------------------------------------------
  const items = brief.sections.collaboration;
  const categories = items.map(item => item.category);
  assert.deepEqual(categories, ['collaboration_invitation', 'collaboration_confirm', 'collaboration_confirmed'],
    'incoming invitation, an unconfirmed started collaboration, a confirmed one; never outgoing, declined or already-confirmed-by-me');
  assert.match(items[0].headline, /invited you to explore "Explore a small community garden"/);
  assert.equal(items[0].evidence, null);
  assert.equal(items[0].provenance.permissionBasis, 'hpoe_pilot_opt_in');
  assert.deepEqual(items[0].primary_refs, [], 'an invitation names nobody before it is accepted');
  assert.match(items[1].subhead, /With Ann/);
  assert.match(items[2].headline, /You and Bo both confirmed the first action/);
  assert.match(items[2].subhead, /Confirmed outcome: shared resource · both reported reusing it/);
  assert.equal(items[2].supporting_evidence[0].level, 'verified_contribution');
  assert.doesNotMatch(JSON.stringify(items), /PAIR-PRIVATE-DESCRIPTION/, 'outcome descriptions are not copied into the brief');
  assert.doesNotMatch(JSON.stringify(items), /\bCy\b/, 'nobody other than the returned collaborator is named');

  // --- 4. Never in the community summary -----------------------------------
  assert.doesNotMatch(JSON.stringify(brief.community), /hpoe|collaborat|Bo\b|Ann\b/i, 'HPOE never reaches the community summary');
  const source = fs.readFileSync(path.join(root, 'assets/js/intelligence/daily-brief-engine.js'), 'utf8');
  const communityBuilder = source.slice(source.indexOf('function _buildCommunityOpen'), source.indexOf('function _buildOpportunitiesForYou'));
  assert.doesNotMatch(communityBuilder, /hpoe/i);
  assert.match(fs.readFileSync(path.join(root, 'assets/js/start-daily-digest.js'), 'utf8'), /key: 'collaboration'/);
  assert.match(fs.readFileSync(path.join(root, 'assets/js/hpoe-collaboration.js'), 'utf8'), /recipeTitle, mount \}\)/);

  console.log('daily brief hpoe collaboration: ok');
})().catch((error) => { console.error(error); process.exit(1); });
