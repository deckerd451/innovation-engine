#!/usr/bin/env node
'use strict';

// Daily Brief x Nearify: presence is read only while the member's Nearify
// authorization is active (get_nearify_authorization_status, the same gate
// as nearify-mobile-context.js); after revocation, or on any error, not even
// the member's own retained presence is requested. Presence is
// observed_participation evidence about the member only -- never a
// contribution, a relationship or consent to connect.

const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '../..');
const ME = 'c-me';
const AUTH = 'auth-me';
const calls = [];
const eqCalls = [];
let authorization = { data: { status: 'authorized' }, error: null };
let permissions = { data: null, error: { message: 'function get_nearify_permissions does not exist' } };

function query(table) {
  const chain = {};
  for (const method of ['select', 'or', 'is', 'not', 'gte', 'gt', 'in', 'order', 'limit', 'contains']) chain[method] = () => chain;
  chain.eq = (column, value) => { eqCalls.push([table, column, value]); return chain; };
  chain.single = () => Promise.resolve({ data: table === 'community' ? { id: ME, user_id: AUTH, name: 'Me' } : null, error: null });
  chain.maybeSingle = chain.single;
  chain.then = (resolve, reject) => {
    calls.push(table);
    const data = {
      community: [{ id: ME, user_id: AUTH, name: 'Me' }],
      nearify_event_presence: [{ community_id: ME, nearify_event_id: 'ev1', event_name: 'Hack Night', status: 'joined' }],
    }[table] || [];
    return Promise.resolve({ data, error: null }).then(resolve, reject);
  };
  return chain;
}
global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
global.window = {
  supabase: {
    from: query,
    rpc: (name) => {
      calls.push(`rpc ${name}`);
      if (name === 'get_nearify_authorization_status') return Promise.resolve(authorization);
      if (name === 'get_nearify_permissions') return Promise.resolve(permissions);
      if (name === 'get_my_community_intents') return Promise.resolve({ data: { success: true, intents: [] }, error: null });
      return Promise.resolve({ data: null, error: null });
    },
  },
};

(async () => {
  const originalDebug = console.debug;
  console.debug = () => {};
  const adapter = await import(pathToFileURL(path.join(root, 'assets/js/intelligence/evidence-adapter.js')).href);
  const engine = await import(pathToFileURL(path.join(root, 'assets/js/intelligence/daily-brief-engine.js')).href);
  const run = async () => { calls.length = 0; return engine.generateDailyBrief({ userAuthId: AUTH }); };

  for (const [label, value, expectRead] of [
    ['authorized', { data: { status: 'authorized' }, error: null }, true],
    ['authorized (JSON string)', { data: JSON.stringify({ status: 'authorized' }), error: null }, true],
    ['revoked', { data: { status: 'revoked' }, error: null }, false],
    ['none', { data: { status: 'none' }, error: null }, false],
    ['error', { data: null, error: { message: 'down' } }, false],
    ['malformed', { data: '{not json', error: null }, false],
  ]) {
    authorization = value;
    const brief = await run();
    assert.ok(calls.includes('rpc get_nearify_authorization_status'), `${label}: the authorization is checked`);
    assert.equal(calls.includes('nearify_event_presence'), expectRead, `${label}: presence ${expectRead ? 'is' : 'is not'} requested`);
    assert.equal(brief.meta.used_sources.includes('nearify_event_presence'), expectRead, `${label}: used_sources`);
  }

  // Separate choices (20261207d): the member's own "share my Nearify
  // activity" choice decides, not the single status.
  authorization = { data: { status: 'authorized' }, error: null };
  for (const [label, value, expectRead] of [
    ['sharing on', { success: true, status: 'authorized', share_presence: true, use_context: true, discoverable: false }, true],
    ['sharing off', { success: true, status: 'authorized', share_presence: false, use_context: true, discoverable: true }, false],
    ['sharing on but asked to reconfirm', { success: true, status: 'needs_reconfirmation', share_presence: true }, false],
    ['disconnected', { success: true, status: 'revoked', share_presence: false }, false],
  ]) {
    permissions = { data: value, error: null };
    const brief = await run();
    assert.equal(calls.includes('nearify_event_presence'), expectRead, `${label}: presence ${expectRead ? 'is' : 'is not'} requested`);
    assert.equal(calls.includes('rpc get_nearify_authorization_status'), false, `${label}: the choice decides, not the single status`);
    assert.equal(brief.meta.used_sources.includes('nearify_event_presence'), expectRead, `${label}: used_sources`);
  }
  permissions = { data: null, error: { message: 'function get_nearify_permissions does not exist' } };
  console.debug = originalDebug;

  // Adapter: own, joined presence only; observed participation.
  const own = adapter.nearifyPresenceEvidence({ community_id: ME, nearify_event_id: 'ev1', event_name: 'Hack Night', status: 'joined' }, { viewerId: ME });
  assert.equal(own.level, 'observed_participation', 'attendance is participation, not contribution');
  assert.equal(own.permissionBasis, 'nearify_authorization_active');
  assert.equal(own.visibility, 'only_you');
  assert.equal(adapter.nearifyPresenceEvidence({ community_id: 'ann', nearify_event_id: 'ev1', status: 'joined' }, { viewerId: ME }), null, "another member's presence is never the viewer's evidence");
  assert.equal(adapter.nearifyPresenceEvidence({ community_id: ME, nearify_event_id: 'ev1', status: 'left' }, { viewerId: ME }), null);

  // The presence read asks for the member's own rows only, so a widened
  // policy could not hand the brief anyone else's attendance.
  assert.ok(eqCalls.some(([table, column, value]) => table === 'nearify_event_presence' && column === 'community_id' && value === ME),
    "presence is filtered to the member's own community id");

  // People Worth Knowing: another member's attendance is never a reason,
  // even if a co-attendee row reached the builder ("You're both at X" would
  // rest on attendance Nearify does not share).
  const memberships = engine.__testBuildMembershipMaps({ communityId: ME, connections: [], pendingConnections: [], projectMembers: [], orgMembers: [], themeParticipants: [] });
  const items = engine.__testBuildPeopleWorthKnowing({
    userProfile: { id: ME, user_id: AUTH },
    community: [{ id: 'ann', user_id: 'a2', name: 'Ann' }],
    projects: [], organizations: [], memberships, maxItems: 5,
    nearifyEventPresence: [
      { community_id: ME, nearify_event_id: 'ev1', event_name: 'Hack Night', status: 'joined' },
      { community_id: 'ann', nearify_event_id: 'ev1', event_name: 'Hack Night', status: 'joined' },
    ],
  });
  assert.equal(items.length, 0, 'a stranger at the same event is not suggested on that basis');
  assert.ok(!JSON.stringify(items).includes('Hack Night'), 'no co-presence reason');

  console.log('daily brief nearify authorization: ok');
})().catch((error) => { console.error(error); process.exit(1); });
