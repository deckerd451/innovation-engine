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

// Understanding: newcomers needs outreach and local knowledge, from the words. Nothing
// is added to make up a number: "start" and "help" say nothing about what it needs.
const newcomer = 'I want to help newcomers to Charleston find their place and start contributing to the community';
const u = CI.understand(newcomer, { themes: [], intent: 'start' });
const keys = u.roles.map(r => r.key);
assert.deepEqual(plain(keys), ['connect', 'local'], `newcomer roles: ${keys}`);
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
// An idea that genuinely calls for organizing, outreach and local knowledge.
const welcome = 'I want to host welcome gatherings to help newcomers to Charleston find their place';
const uw = CI.understand(welcome, { themes: [], intent: 'start' });
assert.deepEqual(plain(uw.roles.map(r => r.key)).sort(), ['connect', 'local', 'organize']);
const team = CI.assembleTeam(data, { text: welcome, roles: uw.roles, concepts: [], steps: [] });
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

// Reachable first: if Olivia's profile was imported and never claimed (no
// sign-in), Owen, who has signed in, is asked first; Olivia stays as an
// alternate. Nothing about sign-in is put in what's shown.
const unclaimed = { ...data, people: people.map(p => (p.id === 'p-org' ? { ...p, user_id: null } : p)) };
const reachTeam = CI.assembleTeam(unclaimed, { text: welcome, roles: uw.roles, concepts: [], steps: [] });
const reachOrganize = reachTeam.members.find(m => m.role.key === 'organize');
assert.equal(reachOrganize.name, 'Owen O.', 'a member who can answer is asked before a stronger unclaimed profile');
assert.deepEqual(plain(reachOrganize.alternates), ['Olivia O.']);
assert.ok(!reachTeam.members.some(m => m.evidence.some(e => /sign|claim|joined/i.test(e.text))), 'sign-in status is never shown');
assert.equal(CI.canAnswer({ user_id: 'u1' }), true);
assert.equal(CI.canAnswer({ user_id: null }), false);
// With everyone signed in, evidence alone decides (as above).
assert.equal(byRole.organize.name, 'Olivia O.');

// Strongest: a clear existing listing is built on; otherwise "start it".
assert.equal(CI.strongest([{ title: 'X', strength: 4 }], team).kind, 'build');
assert.equal(CI.strongest([{ title: 'Y', strength: 1 }], team).kind, 'create');
assert.equal(CI.strongest([], team).kind, 'create');

// Learning: something that didn't work out for this member ranks lower.
const after = CI.assembleTeam(data, { text: welcome, roles: uw.roles, steps: [{ kind: 'person', entityId: 'p-org', status: 'didnt' }] });
assert.equal(after.members.find(m => m.role.key === 'organize').name, 'Olivia O.', 'still the only strong organizer');
assert.ok(after.members.find(m => m.role.key === 'organize').score < byRole.organize.score);

// The plan uses only the member's words and the real people found; no dates.
const plan = CI.teamPlan(welcome, team);
assert.ok(plan.steps.length >= 3 && plan.steps.length <= 5);
assert.ok(plan.steps.some(s => s.includes('Olivia O.')));
assert.ok(!plan.steps.some(s => /\d{1,2}[/:]\d|monday|deadline/i.test(s)));

// Active work on this idea qualifies someone without a matching listed skill,
// and is shown only as participation (not as a skill or an endorsement).
const welcomeCircle = { id: 'pr2', title: 'Newcomer welcome circle', description: 'Helping newcomers find friends', required_skills: 'Community Outreach', tags: [], status: 'active' };
const pastCircle = { id: 'pr3', title: 'Newcomer coffee hour', description: 'Welcoming newcomers', required_skills: 'Community Outreach', tags: [], status: 'completed' };
const studyGroup = { id: 'pr4', title: 'Python study group', description: 'Weekly coding practice', required_skills: 'Python', tags: [], status: 'active' };
const withParticipants = {
  ...data,
  people: [...people,
    { id: 'p-part', user_id: 'u7', name: 'Paul Participant', skills: 'Pottery' },
    { id: 'p-past', user_id: 'u8', name: 'Fran Former', skills: 'Pottery' },
    { id: 'p-code', user_id: 'u9', name: 'Cody Coder', skills: 'Pottery' }],
  participation: new Map([...data.participation, ['p-part', [welcomeCircle]], ['p-past', [pastCircle]], ['p-code', [studyGroup]]]),
};
const participants = CI.assembleTeam(withParticipants, { text: welcome, roles: uw.roles, concepts: [], steps: [] });
const reach = participants.members.find(m => m.role.key === 'connect');
assert.equal(reach?.name, 'Paul P.', 'an active participant in a directly relevant project can fill the role');
assert.deepEqual(plain(reach.evidence.map(e => e.kind)), ['participation']);
assert.equal(plain(reach.evidence)[0].text, 'Takes part in “Newcomer welcome circle”');
assert.equal(reach.skill, null, 'no skill is claimed for him');
assert.ok(!participants.gaps.some(g => g.key === 'connect'));
// The endorsed organizer stays in the role her evidence best supports.
assert.equal(participants.members.find(m => m.role.key === 'organize').name, 'Olivia O.');
// A finished project or an unrelated one doesn't qualify anyone on its own.
assert.ok(!participants.members.some(m => /Fran|Cody/.test(m.name) || m.alternates.some(a => /Fran|Cody/.test(a))));

// The plan's outcome depends only on the member's own actions: nobody has agreed to anything.
assert.ok(!/agreed|committed|available|confirmed/i.test(plan.success), plan.success);
assert.ok(!/agreed|committed|available|confirmed/i.test(plan.steps.join(' ')));

// What's missing: checked gaps, gaps read from the member's words, and open
// questions are kept apart.
const gaps = CI.missing(CI.understand('Free weekend meetups to help newcomers', {}), team);
assert.deepEqual(plain(gaps.confirmed.map(g => g.key)), plain(team.gaps.map(g => `role:${g.key}`)), 'every unfilled role is a checked gap');
assert.ok(gaps.confirmed.every(g => g.detail === 'No member you can see lists this'));
assert.ok(!gaps.confirmed.some(g => g.key === 'partners'), 'an organization was found, so partners are not missing');
assert.deepEqual(plain(gaps.inferred.map(g => [g.label, g.detail])), [['More hands to share the work', 'You said “weekend”'], ['Money or free resources', 'You said “free”']]);
assert.ok(gaps.questions.includes('Who would use this first, and what do they need most?'));
assert.ok(!gaps.questions.includes('Who is this for?'), 'newcomers were named');
const bare = CI.missing(CI.understand('quantum lattice', {}), { members: [], gaps: [], organizations: [] });
assert.deepEqual(plain(bare.confirmed.map(g => g.key)), ['partners']);
assert.deepEqual(plain(bare.inferred), []);
assert.equal(bare.questions[0], 'Who is this for?');
// Proposal steps are shared with the project, so they never name members.
const proposal = CI.proposalSteps(team);
assert.ok(proposal.length >= 3 && proposal.length <= 5);
assert.ok(!proposal.some(step => /Olivia|Lena|Owen/.test(step)), proposal.join(' | '));
assert.ok(proposal.includes('Ask members who could help whether they’d like to join'));
assert.ok(proposal.some(step => /^Find someone for (each missing role: )?outreach and bringing people in/.test(step)), proposal.join(' | '));

// Only defensible roles, and only people with evidence for them.
const town = {
  me: { id: 'me', user_id: 'u-me' },
  people: [
    { id: 't-ev', user_id: 'v1', name: 'Evan Events', skills: 'Event Planning, Event Management' },
    { id: 't-dev', user_id: 'v2', name: 'Tina Tech', skills: 'App Development, React' },
    { id: 't-chef', user_id: 'v3', name: 'Carl Cook', skills: 'Culinary, Baking' },
    { id: 't-prof', user_id: 'v4', name: 'Pat Physics', skills: 'Teaching' },
  ],
  connected: new Set(), endorsements: new Map(), participation: new Map(), myProjects: new Set(),
  organizations: [], orgMembers: new Map(), orgOf: new Map(),
};
const teamFor = (text, d = town) => { const ux = CI.understand(text, { themes: [], intent: 'start' }); return { ux, t: CI.assembleTeam(d, { text, roles: ux.roles, concepts: [], steps: [] }) }; };
// Quantum lattice research: no event organizer just because they list event planning.
const quantum = teamFor('Quantum lattice research');
assert.ok(!quantum.ux.roles.some(r => r.key === 'organize' || r.key === 'connect'), JSON.stringify(plain(quantum.ux.roles)));
assert.ok(!quantum.t.members.some(m => /Evan/.test(m.name)), 'no organizer for an unrelated idea');
assert.deepEqual(plain(quantum.t.members), [], 'no weak matches fill the space');
assert.ok(quantum.ux.roles.length <= 1, 'no roles made up to reach a number');
// Organize a neighborhood festival: the organizer is found.
const festival = teamFor('Organize a neighborhood festival');
assert.equal(festival.t.members.find(m => m.role.key === 'organize')?.name, 'Evan E.');
assert.ok(festival.t.members.find(m => m.role.key === 'organize').evidence.some(e => e.kind === 'declared' && /Event Planning/.test(e.text)));
assert.ok(!festival.t.members.some(m => /Tina|Carl/.test(m.name)));
// Build an app for local food access: technical and food capabilities, no organizer.
const food = teamFor('Build an app for local food access');
assert.equal(food.t.members.find(m => m.role.key === 'tech')?.name, 'Tina T.');
assert.equal(food.t.members.find(m => m.role.key === 'hands')?.name, 'Carl C.');
assert.deepEqual(plain(food.ux.roles.find(r => r.key === 'hands').reasons[0]), { source: 'words', text: 'food' });
assert.ok(!food.t.members.some(m => /Evan|Pat/.test(m.name)), 'no organizer or teacher for an app');
// Relevant participation still qualifies someone without a matching skill.
const pantry = { id: 'pr-pantry', title: 'Food access app', description: 'Improving food access with an app for families nearby', required_skills: 'App Development', tags: [], status: 'active' };
const withPantry = { ...town, people: [...town.people, { id: 't-vol', user_id: 'v5', name: 'Val Volunteer', skills: 'Pottery' }],
  participation: new Map([['t-vol', [pantry]]]) };
const foodWithPantry = teamFor('Build an app for local food access', { ...withPantry, people: withPantry.people.filter(p => p.id !== 't-dev') });
const val = foodWithPantry.t.members.find(m => /Val/.test(m.name));
assert.equal(val?.role.key, 'tech', 'active work on a relevant project calling for the role qualifies her');
assert.deepEqual(plain(val.evidence.map(e => e.kind)), ['participation']);
assert.equal(val.skill, null, 'participation is not presented as expertise');
// Generic project advice lives in the first steps, not in who could help.
assert.ok(CI.proposalSteps(quantum.t).includes('Write two sentences on who this is for and what would change for them'));

console.log('community intelligence: ok');
