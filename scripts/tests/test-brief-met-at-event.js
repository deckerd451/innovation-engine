#!/usr/bin/env node
'use strict';

// Daily Brief x Nearify encounters: someone the member met at a Nearify event
// in the last week becomes Home's suggested person, with "You met at <event>"
// as the reason. The source is People you met's own function, which applies
// both members' Nearify choices on the server; the brief adds no access of
// its own. Meeting someone is a prompt: an existing connection or request
// still wins, Connect sends an ordinary request, and the person is shown as
// "First L." like any stranger.

const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '../..');
const NOW = new Date('2027-01-19T13:00:00Z'); // the morning after Show & Tell
const ME = 'c-me';
const AUTH = 'auth-me';

function memberships(over = {}) {
  return {
    userProjectIds: new Set(), projectMemberIds: new Map(), userOrgIds: new Set(), orgMemberIds: new Map(),
    connectedCommunityIds: new Set(), pendingCommunityIds: new Set(), ...over,
  };
}

const community = [
  { id: ME, user_id: AUTH, name: 'Me Myself', skills: 'design' },
  { id: 'c-ann', user_id: 'a-ann', name: 'Ann Lee', skills: 'React, product design' },
  { id: 'c-bo', user_id: 'a-bo', name: 'Bo Kim', skills: 'welding' },
  { id: 'c-cy', user_id: 'a-cy', name: 'Cy Fox', skills: 'design' },
];

function peersResult(peers) {
  return { success: true, community_id: ME, events: [{ event_id: 'ev-st', event_name: 'Show & Tell', occurred_at: peers[0]?.occurred_at, peers }] };
}

(async () => {
  global.window = {};
  global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  const originalDebug = console.debug;
  console.debug = () => {};
  const engine = await import(pathToFileURL(path.join(root, 'assets/js/intelligence/daily-brief-engine.js')).href);
  const build = engine.__testBuildPeopleWorthKnowing;
  const userProfile = community[0];
  const met = [{ communityId: 'c-bo', eventName: 'Show & Tell', occurredAt: '2027-01-18T23:30:00Z' }];
  const seekingReact = [{ id: 'i1', intent_type: 'seeking', subject_label: 'React', active: true, starts_at: '2027-01-01T00:00:00Z' }];

  // 1. Someone met yesterday leads, with the meeting as the first reason.
  {
    const items = build({ userProfile, community, projects: [], organizations: [], memberships: memberships(), nearifyMet: met, now: NOW, maxItems: 5 });
    assert.equal(items[0].primary_refs[0].nodeId, 'c-bo', 'the person met at the event comes first');
    assert.equal(items[0].headline, 'Bo K.', 'shown as "First L.", like any stranger');
    assert.equal(items[0].reasons[0].category, 'met_at_event');
    assert.equal(items[0].reasons[0].detail, 'You met at Show & Tell');
    assert.equal(items[0].reasons[0].evidence.level, 'observed_participation', 'meeting is participation, not capability');
    assert.equal(items[0].reasons[0].evidence.permissionBasis, 'people_you_met_rule');
    assert.equal(items[0].relationship, null);
    // Without the meeting, Bo (welding) shares nothing with the member and is not suggested at all.
    const without = build({ userProfile, community, projects: [], organizations: [], memberships: memberships(), now: NOW, maxItems: 5 });
    assert.ok(!without.some(item => item.primary_refs[0].nodeId === 'c-bo'), 'the meeting alone is what surfaces Bo');
  }

  // 2. The member's own open request is matched against the person's listed skills.
  {
    const metAnn = [{ communityId: 'c-ann', eventName: 'Show & Tell', occurredAt: '2027-01-18T23:30:00Z' }];
    const items = build({ userProfile, community, projects: [], organizations: [], memberships: memberships(), nearifyMet: metAnn, myIntents: seekingReact, now: NOW, maxItems: 5 });
    const ann = items.find(item => item.primary_refs[0].nodeId === 'c-ann');
    assert.deepEqual(ann.reasons.map(r => r.category), ['met_at_event', 'answers_your_request']);
    assert.equal(ann.reasons[1].detail, 'Lists React, which you asked for (not verified)');
    // Not for people the member hasn't met: the existing needs section covers those.
    const notMet = build({ userProfile, community, projects: [], organizations: [], memberships: memberships(), myIntents: seekingReact, now: NOW, maxItems: 5 });
    assert.ok(!notMet.flatMap(item => item.reasons).some(r => r.category === 'answers_your_request'));
    // An expired request is not used.
    const expired = [{ ...seekingReact[0], expires_at: '2027-01-10T00:00:00Z' }];
    const old = build({ userProfile, community, projects: [], organizations: [], memberships: memberships(), nearifyMet: metAnn, myIntents: expired, now: NOW, maxItems: 5 });
    assert.ok(!old.flatMap(item => item.reasons).some(r => r.category === 'answers_your_request'), 'expired requests are ignored');
  }

  // 3. Existing relationships win: a pending request removes the suggestion; a connection is marked as known.
  {
    const pending = build({ userProfile, community, projects: [], organizations: [], memberships: memberships({ pendingCommunityIds: new Set(['c-bo']) }), nearifyMet: met, now: NOW, maxItems: 5 });
    assert.ok(!pending.some(item => item.primary_refs[0].nodeId === 'c-bo'), 'a request already waiting is not suggested again');
    const connected = build({ userProfile, community, projects: [], organizations: [], memberships: memberships({ connectedCommunityIds: new Set(['c-bo']) }), nearifyMet: met, now: NOW, maxItems: 5 });
    const bo = connected.find(item => item.primary_refs[0].nodeId === 'c-bo');
    assert.equal(bo.relationship, 'connected', 'a connection is never offered as a new introduction');
  }

  // 4. End to end through generateDailyBrief: the source is get_nearify_event_peers, kept to the last 7 days.
  let peers = peersResult([
    { community_id: 'c-bo', name: 'Bo K.', occurred_at: '2027-01-18T23:30:00Z', status: 'suggested' },
    { community_id: 'c-cy', name: 'Cy F.', occurred_at: '2027-01-02T23:30:00Z', status: 'suggested' },
  ]);
  let peersError = null;
  const rpcCalls = [];
  function query(table) {
    const chain = {};
    for (const method of ['select', 'or', 'is', 'not', 'gte', 'gt', 'in', 'order', 'limit', 'contains', 'eq']) chain[method] = () => chain;
    chain.single = () => Promise.resolve({ data: table === 'community' ? community[0] : null, error: null });
    chain.maybeSingle = chain.single;
    chain.then = (resolve, reject) => Promise.resolve({ data: table === 'community' ? community : [], error: null }).then(resolve, reject);
    return chain;
  }
  global.window = {
    supabase: {
      from: query,
      rpc: (name) => {
        rpcCalls.push(name);
        if (name === 'get_nearify_event_peers') return Promise.resolve(peersError ? { data: null, error: peersError } : { data: peers, error: null });
        if (name === 'get_my_community_intents') return Promise.resolve({ data: { success: true, intents: [] }, error: null });
        return Promise.resolve({ data: null, error: { message: 'not modelled' } });
      },
    },
  };
  {
    const brief = await engine.generateDailyBrief({ userAuthId: AUTH, now: NOW });
    assert.ok(rpcCalls.includes('get_nearify_event_peers'), 'People you met\'s function is the source');
    assert.ok(brief.meta.used_sources.includes('nearify_met'));
    const people = brief.sections.people_worth_knowing;
    const metIds = people.filter(item => item.reasons?.some(r => r.category === 'met_at_event')).map(item => item.primary_refs[0].nodeId);
    assert.deepEqual(metIds, ['c-bo'], 'only meetings in the last 7 days count (Cy was 17 days ago)');
    assert.equal(people[0].primary_refs[0].nodeId, 'c-bo');
  }
  {
    // A JSON-string result is read the same way.
    peers = JSON.stringify(peers);
    const brief = await engine.generateDailyBrief({ userAuthId: AUTH, now: NOW });
    assert.equal(brief.sections.people_worth_knowing[0].primary_refs[0].nodeId, 'c-bo');
  }
  {
    // Sharing off, or not linked: the server returns no events, and nothing is suggested from meetings.
    peers = { success: true, community_id: ME, events: [] };
    const brief = await engine.generateDailyBrief({ userAuthId: AUTH, now: NOW });
    assert.ok(!brief.sections.people_worth_knowing.flatMap(item => item.reasons || []).some(r => r.category === 'met_at_event'));
  }
  {
    // An error is treated as no meetings; the rest of the brief still builds.
    peersError = { message: 'down' };
    const brief = await engine.generateDailyBrief({ userAuthId: AUTH, now: NOW });
    assert.ok(!brief.meta.used_sources.includes('nearify_met'));
    assert.ok(Array.isArray(brief.sections.people_worth_knowing));
  }

  // 5. Home's card shows the reason as written: no new UI.
  {
    const fs = require('node:fs');
    const digest = fs.readFileSync(path.join(root, 'assets/js/start-daily-digest.js'), 'utf8');
    assert.match(digest, /default: return detail \|\| String\(reason\?\.label \|\| ''\)\.trim\(\) \|\| null;/, 'unknown reason categories show their detail text');
  }

  console.debug = originalDebug;
  console.log('Daily Brief met-at-event follow-up: ok');
})().catch((error) => { console.error(error); process.exit(1); });
