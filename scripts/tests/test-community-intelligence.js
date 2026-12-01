// Community intelligence: understanding an aspiration, assembling a team of
// real members by evidence, gaps, organizations, privacy and learning.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const window = {};
vm.createContext({ window, console });
vm.runInContext(fs.readFileSync(path.join(__dirname, '../../assets/js/community-intelligence.js'), 'utf8'), vm.createContext({ window, console }));
const CI = window.CommunityIntelligence;
const plain = (value) => JSON.parse(JSON.stringify(value));

// Understanding: newcomers needs connecting, organizing and local knowledge, from the words.
const newcomer = 'I want to help newcomers to Charleston find their place and start contributing to the community';
const u = CI.understand(newcomer, { themes: [], intent: 'start' });
const keys = u.roles.map(r => r.key);
assert.ok(keys.includes('connect') && keys.includes('local') && keys.includes('organize'), `newcomer roles: ${keys}`);
assert.deepEqual(plain(u.roles.find(r => r.key === 'connect').reasons[0]), { source: 'words', text: 'newcomers' });
assert.deepEqual(plain(u.beneficiaries), [{ label: 'Newcomers', word: 'newcomers' }]);
assert.deepEqual(plain(CI.understand('A free weekend repair cafe online', {}).constraints.map(c => c.label)), ['Limited time', 'Little or no money', 'Online']);
// Gemini concepts add roles, marked as Gemini's.
const withAI = CI.understand('I want to do something good', { concepts: ['grant writing'] });
assert.equal(plain(withAI.roles.find(r => r.key === 'resources').reasons[0]).source, 'gemini');

// Skill fit: real equivalents, never a broad word alone.
assert.ok(CI.fits('Community Organizing', 'community organizing'));
assert.ok(CI.fits('Volunteer Coordination', 'coordination'));
assert.ok(!CI.fits('UX Design', 'graphic design'));
assert.ok(!CI.fits('Design', 'design'));
assert.ok(!CI.fits('Event', 'events'));

const people = [
  { id: 'me', user_id: 'u-me', name: 'Me Myself', skills: 'Python' },
  { id: 'p-org', user_id: 'u1', name: 'Olivia Organizer', skills: 'Community Organizing, Event Planning, Cooking' },
  { id: 'p-org2', user_id: 'u2', name: 'Owen Other', skills: 'Event Planning' },
  { id: 'p-out', user_id: 'u3', name: 'Rita Reach', skills: 'Writing, Photography, Painting, Community Outreach' },
  { id: 'p-friend', user_id: 'u4', name: 'Frank Friend', skills: 'Graphic Design', bio: 'I volunteer helping newcomers settle in', interests: [] },
  { id: 'p-des', user_id: 'u5', name: 'Dana Designer', skills: 'UX Design, Figma' },
  { id: 'p-local', user_id: 'u6', name: 'Lena Local', skills: 'Accounting' },
];
const projectWelcome = { id: 'pr1', title: 'Neighbor welcome nights', description: 'Monthly dinners for newcomers', required_skills: 'Event Planning', tags: [], status: 'active' };
const data = {
  me: { id: 'me', user_id: 'u-me' },
  people,
  connected: new Set(['p-friend']),
  endorsements: new Map([['p-org', new Map([['community organizing', 2]])], ['p-out', new Map([['community outreach', 5]])]]),
  participation: new Map([['p-org', [projectWelcome]], ['me', [projectWelcome]]]),
  myProjects: new Set(['pr1']),
  organizations: [{ id: 'o1', name: 'Lowcountry Newcomers Network', description: 'Helping newcomers settle in Charleston', industry: 'Nonprofit' }, { id: 'o2', name: 'Pixel Studio', description: 'Design agency' }],
  orgMembers: new Map([['o1', [{ community_id: 'p-local', title: 'Volunteer lead' }]]]),
  orgOf: new Map([['p-local', [{ id: 'o1', name: 'Lowcountry Newcomers Network', description: 'Helping newcomers settle in Charleston' }]]]),
};
const team = CI.assembleTeam(data, { text: newcomer, roles: u.roles, concepts: [], steps: [] });
const byRole = Object.fromEntries(team.members.map(m => [m.role.key, m]));

// Organizing: the participating, endorsed organizer wins over someone who only lists it.
assert.equal(byRole.organize.name, 'Olivia O.');
assert.deepEqual(plain(byRole.organize.evidence.map(e => e.kind)).sort(), ['declared', 'endorsed', 'participation'].sort());
assert.equal(byRole.organize.shared, 'Neighbor welcome nights', 'a warm path through a shared project');
assert.deepEqual(plain(byRole.organize.alternates), ['Owen O.']);
// Privacy: Rita lists outreach only as her 4th skill, so it isn't used (she isn't connected).
assert.ok(!team.members.some(m => m.name.startsWith('Rita')), 'fourth skill of a non-connection is never used');
// Local knowledge through an organization membership.
assert.equal(byRole.local?.name, 'Lena L.');
assert.ok(byRole.local.evidence.some(e => e.text === 'Member of Lowcountry Newcomers Network'));
// No designer is offered for a newcomer idea.
assert.ok(!team.members.some(m => /Dana|Frank/.test(m.name)));
// The newcomer organization is found; the design agency is not.
assert.deepEqual(plain(team.organizations.map(o => o.org.name)), ['Lowcountry Newcomers Network']);
assert.deepEqual(plain(team.organizations[0].people), [{ id: 'p-local', name: 'Lena L.', title: 'Volunteer lead' }]);
// Outreach has nobody (Rita's skill isn't visible) — an honest gap.
assert.ok(team.gaps.some(g => g.key === 'connect'), 'missing capability becomes a gap');

// Strongest: a clear existing listing is built on; otherwise "start it".
assert.equal(CI.strongest([{ title: 'X', strength: 4 }], team).kind, 'build');
assert.equal(CI.strongest([{ title: 'Y', strength: 1 }], team).kind, 'create');
assert.equal(CI.strongest([], team).kind, 'create');

// Learning: something that didn't work out for this member ranks lower.
const after = CI.assembleTeam(data, { text: newcomer, roles: u.roles, steps: [{ kind: 'person', entityId: 'p-org', status: 'didnt' }] });
assert.equal(after.members.find(m => m.role.key === 'organize').name, 'Olivia O.', 'still the only strong organizer');
assert.ok(after.members.find(m => m.role.key === 'organize').score < byRole.organize.score);

// The plan uses only the member's words and the real people found; no dates.
const plan = CI.teamPlan(newcomer, team);
assert.ok(plan.steps.length >= 3 && plan.steps.length <= 5);
assert.ok(plan.steps.some(s => s.includes('Olivia O.')));
assert.ok(!plan.steps.some(s => /\d{1,2}[/:]\d|monday|deadline/i.test(s)));

console.log('community intelligence: ok');
