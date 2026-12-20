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
// choice preferParticipation makes. (Home is now one question and paints
// neither; the browser test for them was retired with that change.)

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '../..');
const ME = 'me';

const homePage = { addEventListener() {} };
homePage.window = homePage;
vm.runInNewContext(fs.readFileSync(path.join(root, 'assets/js/home-view.js'), 'utf8'), homePage);
const { preferParticipation, waysToGetInvolved, whyItFits } = homePage.HomeViewTesting;
assert.equal(typeof waysToGetInvolved, 'function', 'Home exposes the list it shows');

function digest({ matches, person, extraMatchOutsideCommunity = false, brief = null }) {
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
  if (brief) page.__brief = brief;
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

// A match the community list does not hold says why it fits exactly as a
// community card does: "You list Python", from the needs it lists and the
// member's listed skills, never the brief's reason text ("Matches what you
// listed: python"). The community list keeps only open and recruiting
// projects, so an active project the member could join is never in it.
(async () => {
  const { pathToFileURL } = require('node:url');
  global.window = global.window || {};
  const originalDebug = console.debug;
  console.debug = () => {};
  const engine = await import(pathToFileURL(path.join(root, 'assets/js/intelligence/daily-brief-engine.js')).href);
  console.debug = originalDebug;
  const member = { id: ME, skills: ['Python'], interests: ['Climate'] };
  const memberships = engine.__testBuildMembershipMaps({ communityId: ME });
  const [projectMatch] = engine.__testBuildProjectsForYou({ userProfile: member, memberships, maxItems: 5, projects: [
    { id: 'p-active', title: 'River sensors', description: 'Water data', status: 'active', creator_id: 'riley', tags: [], required_skills: ['GIS', 'Python'] },
  ] });
  const now = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const [opportunityMatch] = engine.__testBuildOpportunitiesForYou({ userProfile: member, memberships, activityHitMap: {}, now, windowDays: 14, maxItems: 5, opportunityInterests: [], opportunities: [
    { id: 'o-far', title: 'Data mentor', description: '', status: 'open', is_public: true, skills: ['Python', 'Teaching'], organization_id: 'org-other', posted_by: 'riley', created_at: now.toISOString(), application_deadline: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString() },
  ] });
  assert.ok(projectMatch && opportunityMatch, 'the engine offers both');
  assert.deepEqual(projectMatch.needs, ['GIS', 'Python'], 'a project match carries the needs it lists');
  assert.deepEqual(opportunityMatch.needs, ['Python', 'Teaching'], 'an opportunity match carries the skills it lists');
  assert.match(projectMatch.invitation_reason, /^Matches what you listed: python/, 'the reason text is not the skill wording Home shows');

  const home = digest({ matches: 0, person: false, brief: {
    user: { community_id: ME },
    sections: { people_worth_knowing: [], projects_for_you: [projectMatch], opportunities_for_you: [opportunityMatch] },
    // Neither match is in the community list.
    community: { projects: [{ id: 'p-hcd', title: 'HCD Event', needs: ['Facilitation'] }], opportunities: [{ id: 'o-judge', title: 'Judge pitch night', needs: [] }], skills: [] },
  } });
  const list = waysToGetInvolved({ joinIn: home.joinIn, visiblePick: null, community: home.community });
  const project = list.projects.find(row => row.id === 'p-active');
  const opportunity = list.opportunities.find(row => row.id === 'o-far');
  assert.ok(project && opportunity, 'both matches are listed although the community list holds neither');
  assert.equal(whyItFits(project.needs, project.reason, member.skills), 'You list Python', 'the project shown from its match says "You list Python"');
  assert.equal(whyItFits(opportunity.needs, opportunity.reason, member.skills), 'You list Python', 'the opportunity shown from its match says "You list Python"');
  // Same words as a community card for the same needs.
  assert.equal(whyItFits(['GIS', 'Python'], undefined, member.skills), 'You list Python');
  // A match with no listed need the member has keeps the brief's own reason
  // (for example, people they are connected to); a community card says nothing.
  assert.equal(whyItFits([], 'Someone you’re connected to is on this project', member.skills), 'Someone you’re connected to is on this project');
  assert.equal(whyItFits(['Facilitation'], undefined, member.skills), '');

  console.log(`Home match visibility: ${cases} combinations passed; a match outside the community list says "You list Python"`);
})().catch(error => { console.error(error); process.exit(1); });
