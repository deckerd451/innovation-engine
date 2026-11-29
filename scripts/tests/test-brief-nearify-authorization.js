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
let authorization = { data: { status: 'authorized' }, error: null };

function query(table) {
  const chain = {};
  for (const method of ['select', 'eq', 'or', 'is', 'not', 'gte', 'gt', 'in', 'order', 'limit', 'contains']) chain[method] = () => chain;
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
  console.debug = originalDebug;

  // Adapter: own, joined presence only; observed participation.
  const own = adapter.nearifyPresenceEvidence({ community_id: ME, nearify_event_id: 'ev1', event_name: 'Hack Night', status: 'joined' }, { viewerId: ME });
  assert.equal(own.level, 'observed_participation', 'attendance is participation, not contribution');
  assert.equal(own.permissionBasis, 'nearify_authorization_active');
  assert.equal(own.visibility, 'only_you');
  assert.equal(adapter.nearifyPresenceEvidence({ community_id: 'ann', nearify_event_id: 'ev1', status: 'joined' }, { viewerId: ME }), null, "another member's presence is never the viewer's evidence");
  assert.equal(adapter.nearifyPresenceEvidence({ community_id: ME, nearify_event_id: 'ev1', status: 'left' }, { viewerId: ME }), null);

  // People Worth Knowing: if a co-attendee row ever reached the builder, the
  // reason carries only the member's own presence as evidence, at the
  // participation level -- never a relationship or verified signal.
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
  const reason = items[0]?.reasons?.find(r => r.category === 'shared_nearify_event');
  assert.ok(reason, 'the co-presence reason is produced from rows the builder is given');
  assert.equal(reason.evidence.level, 'observed_participation');
  assert.equal(reason.evidence.subject.id, ME, 'the evidence is about the member, not the other attendee');

  console.log('daily brief nearify authorization: ok');
})().catch((error) => { console.error(error); process.exit(1); });
