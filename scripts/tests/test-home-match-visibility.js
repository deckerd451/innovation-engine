#!/usr/bin/env node
'use strict';

// Home: a member's matches never disappear (the disappearing-match defect).
// The brief picks up to two matches (a project and an opportunity). Before
// this fix, Ways to get involved left both out on the assumption that they
// were shown as Your next step, which shows at most one and only for pilot
// members with nothing in Needs your attention; otherwise neither was on
// screen anywhere.
//
// For every combination of pilot member or not x a person suggestion or not
// x something in Needs your attention or not x 0, 1 or 2 matches (and a
// match the community list does not hold), with the real homeSuggestions
// (start-daily-digest.js) and the real preferParticipation and
// waysToGetInvolved (home-view.js):
//   - every match is on screen exactly once (as the next step or in the list)
//   - nothing appears twice; the list keeps its limits (3, at most 2 projects)
//   - the member's own project and anything set aside with "Not now" never
//     appear
// The screen rule for Your next step mirrors paintPicked: it is hidden while
// an inbound request is in Needs your attention, and otherwise shows the
// choice preferParticipation makes. The browser test
// (scripts/tests/browser/run-home-match-visibility.mjs) checks the real page.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '../..');
const ME = 'me';

const homePage = { addEventListener() {} };
homePage.window = homePage;
vm.runInNewContext(fs.readFileSync(path.join(root, 'assets/js/home-view.js'), 'utf8'), homePage);
const { preferParticipation, waysToGetInvolved } = homePage.HomeViewTesting;
assert.equal(typeof waysToGetInvolved, 'function', 'Home exposes the list it shows');

function digest({ matches, person, extraMatchOutsideCommunity = false }) {
  const store = new Map();
  const page = {
    console: { log() {}, info() {}, warn() {}, debug() {}, error() {} },
    setTimeout, clearTimeout, Promise, Date, JSON, Math, Map, Set,
    localStorage: { getItem: key => (store.has(key) ? store.get(key) : null), setItem: (key, value) => store.set(key, String(value)), removeItem: key => store.delete(key) },
    document: { currentScript: null, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({ style: {} }), head: { appendChild() {} }, body: { appendChild() {}, classList: { add() {}, remove() {} } } },
    addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    currentUserProfile: { id: ME },
  };
  page.window = page;
  vm.createContext(page);
  vm.runInContext(fs.readFileSync(path.join(root, 'assets/js/start-daily-digest.js'), 'utf8'), page, { filename: 'start-daily-digest.js' });
  const item = (type, id, name, score) => ({ id: `${type}_${id}`, category: type, headline: name, score,
    invitation_reason: `Shared skill: Python · ${name}`, primary_refs: [{ nodeType: type, nodeId: id, label: name }] });
  const projectsForYou = [];
  const opportunitiesForYou = [];
  if (matches >= 1) projectsForYou.push(item('project', extraMatchOutsideCommunity ? 'p-old' : 'p-flood', extraMatchOutsideCommunity ? 'Old map' : 'Flood map', 0.9));
  if (matches >= 2) opportunitiesForYou.push(item('opportunity', 'o-python', 'Python mentor', 0.8));
  // Set aside with "Not now" today, and the member's own project: neither may appear.
  projectsForYou.push(item('project', 'p-skipped', 'Skipped', 0.95));
  projectsForYou.push(item('project', 'p-mine', 'My own', 0.99));
  page.__brief = {
    user: { community_id: ME },
    sections: {
      people_worth_knowing: person ? [{ id: 'person_riley', category: 'person', headline: 'Riley', score: 0.9, subhead: 'Shared Python', primary_refs: [{ nodeType: 'person', nodeId: 'riley', label: 'Riley' }] }] : [],
      projects_for_you: projectsForYou,
      opportunities_for_you: opportunitiesForYou,
    },
    community: {
      projects: [{ id: 'p-skipped', title: 'Skipped', needs: [] }, { id: 'p-flood', title: 'Flood map', needs: ['Python'] }, { id: 'p-hcd', title: 'HCD Event', needs: [] }, { id: 'p-fridge', title: 'Community fridge', needs: [] }, { id: 'p-mine', title: 'My own', needs: [] }],
      opportunities: [{ id: 'o-judge', title: 'Judge pitch night', organization: null, deadline: null }, { id: 'o-python', title: 'Python mentor', organization: null, deadline: null }],
      skills: [],
    },
  };
  vm.runInContext('_lastDailyBrief = window.__brief', page);
  page.StartDailyDigest.setAsideSuggestion('project:p-skipped');
  return JSON.parse(JSON.stringify(page.StartDailyDigest.homeSuggestions({ ownProjectIds: ['p-mine'] })));
}

let cases = 0;
for (const pilot of [false, true]) for (const person of [false, true]) for (const inbound of [false, true])
  for (const [matches, outside] of [[0, false], [1, false], [2, false], [2, true]]) {
    const label = `pilot=${pilot} person=${person} attention=${inbound} matches=${matches}${outside ? ' (one outside the community list)' : ''}`;
    const home = digest({ matches, person, extraMatchOutsideCommunity: outside });
    const joinIn = home.joinIn;
    assert.equal(joinIn.length, matches, `${label}: the brief's matches`);
    // Your next step, as paintPicked shows it.
    const selected = preferParticipation(pilot, joinIn.length > 0, !!home.person);
    const pickedVisible = !inbound && !!selected;
    const visiblePick = pickedVisible && selected === 'join' ? joinIn[0] : null;
    const list = waysToGetInvolved({ joinIn, visiblePick, community: home.community });
    const listIds = [...list.projects, ...list.opportunities].map(row => String(row.id));
    const onScreen = [...(visiblePick ? [String(visiblePick.entityId)] : []), ...listIds];

    for (const match of joinIn) {
      assert.equal(onScreen.filter(id => id === String(match.entityId)).length, 1, `${label}: ${match.name} is on screen exactly once`);
    }
    assert.equal(new Set(onScreen).size, onScreen.length, `${label}: nothing appears twice`);
    assert.ok(listIds.length <= 3 && list.projects.length <= 2, `${label}: the list keeps its limits`);
    assert.ok(!onScreen.includes('p-mine'), `${label}: never the member's own project`);
    assert.ok(!onScreen.includes('p-skipped'), `${label}: never what was set aside with Not now`);
    // Matches come first in the list, so its limit never drops one.
    const listedMatches = joinIn.filter(match => match !== visiblePick).map(match => String(match.entityId));
    for (const id of listedMatches) assert.ok(listIds.includes(id), `${label}: ${id} is in the list`);
    // A match carries its reason; one the community list holds keeps its own fields.
    for (const row of [...list.projects, ...list.opportunities]) {
      if (listedMatches.includes(String(row.id))) assert.ok(row.reason, `${label}: ${row.id} says why it fits`);
    }
    if (outside && listedMatches.includes('p-old')) {
      const old = list.projects.find(row => row.id === 'p-old');
      assert.equal(old.title, 'Old map', `${label}: a match outside the community list is shown from the match`);
    }
    cases += 1;
  }

// The defect as it was: with a person suggestion or something in attention,
// neither match was on screen. Now both are, in the list.
{
  const home = digest({ matches: 2, person: true });
  const list = waysToGetInvolved({ joinIn: home.joinIn, visiblePick: null, community: home.community });
  assert.equal(list.projects[0].id, 'p-flood', 'the project match leads the projects');
  assert.equal(list.opportunities[0].id, 'o-python', 'the opportunity match leads the opportunities');
}

console.log(`Home match visibility: ${cases} combinations passed`);
