// Discover: reflection, current pathways only, real matches only, limited
// names for non-connections, and approaches backed by real possibilities.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '../..');
const window = { localStorage: { store: {}, getItem(k) { return this.store[k] ?? null; }, setItem(k, v) { this.store[k] = String(v); } }, dispatchEvent() {}, addEventListener() {} };
const context = { window, document: {}, console, URL, Date, JSON, Math, Set, Map, CustomEvent: class { constructor(type) { this.type = type; } } };
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(root, 'assets/js/discover.js'), 'utf8'), context);
const T = window.DiscoverTesting;
const DAY = 86400000;
// Values come from another realm (vm context): compare as plain JSON.
const eq = (actual, expected, message) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected, message);
const now = Date.parse('2026-12-01T12:00:00Z');

// Reflection: themes, intent and obstacle from the member's own words.
const r = T.reflect('I want to help kids read more but I don’t know where to start', ['Teaching', 'Python']);
eq([...r.themes].sort(), ['reading', 'youth']);
assert.equal(r.intent, 'help');
assert.equal(r.obstacle, 'start');
assert.ok(r.terms.includes('kids') && r.terms.includes('read'), 'keeps the member’s own words');
assert.ok(!r.terms.includes('want') && !r.terms.includes('help'), 'drops filler words');
eq([...r.bringOn], ['Teaching', 'Python']);
eq([...T.reflect('', []).themes], []);

// Pathways: published, Charleston, adult, https, within 7 days of review and before cutoff.
const row = (over) => ({ title: 'Book sorting room', organization: 'FRIENDS', sourceUrl: 'https://example.org/v', pathwayId: 'book-sorting', status: 'published', participationType: 'contribution', geographicRelevance: 'charleston-sc', eligibility: 'adult_public', topics: ['literacy', 'volunteering'], reviewedAt: new Date(now - DAY).toISOString(), deadline: new Date(now + 6 * DAY).toISOString(), ...over });
const inventory = { schemaVersion: 1, opportunities: [
  row({}),
  row({ pathwayId: 'expired', deadline: new Date(now - 1000).toISOString() }),
  row({ pathwayId: 'stale', reviewedAt: new Date(now - 8 * DAY).toISOString(), deadline: new Date(now + 300 * DAY).toISOString() }),
  row({ pathwayId: 'insecure', sourceUrl: 'http://example.org/v' }),
  row({ pathwayId: 'draft', status: 'draft' }),
  row({ pathwayId: 'elsewhere', geographicRelevance: 'columbia-sc' }),
  row({ pathwayId: 'future', reviewedAt: new Date(now + DAY).toISOString() }),
] };
const current = T.currentPathways(inventory, now);
eq(current.map(item => item.pathwayId), ['book-sorting'], 'only current, reviewed, published pathways');
eq(T.currentPathways({ schemaVersion: 2, opportunities: [row({})] }, now), []);

// The real inventory in the repository is still current when it was renewed.
const repo = JSON.parse(fs.readFileSync(path.join(root, 'data/hpe-published-opportunities.json'), 'utf8'));
const newest = Math.max(...repo.opportunities.map(item => Date.parse(item.reviewedAt)));
assert.equal(T.currentPathways(repo, newest + 1000).length, repo.opportunities.length, 'every published pathway is current right after its review');
assert.equal(T.currentPathways(repo, newest + 8 * DAY).length, 0, 'nothing is shown once reviews lapse');

// Matching: reading theme finds the literacy pathway; unrelated text finds nothing.
const pm = T.pathwayMatches(r, current);
assert.equal(pm.length, 1);
assert.equal(pm[0].url, 'https://example.org/v');
assert.equal(T.pathwayMatches(T.reflect('quantum chromodynamics lattice', []), current).length, 0, 'no invented matches');

// Projects: own projects excluded; skill matches say "You list"; done projects never loaded.
const data = {
  me: { id: 'me', user_id: 'auth-me' },
  people: [
    { id: 'p1', user_id: 'a1', name: 'Ada Lovelace', skills: ['Teaching', 'Writing', 'Design', 'Tutoring'] },
    { id: 'p2', user_id: 'a2', name: 'Grace Hopper', skills: ['Cooking', 'Gardening', 'Logistics', 'Tutoring'] },
    { id: 'p3', user_id: 'a3', name: 'Connected Friend', skills: ['Cooking', 'Gardening', 'Logistics', 'Tutoring'] },
    { id: 'me', user_id: 'auth-me', name: 'Me', skills: ['Teaching'] },
  ],
  projects: [
    { id: 'x', title: 'Reading buddies', description: 'Pair volunteers with kids who are learning to read', required_skills: ['Teaching'], status: 'open', creator_id: 'other' },
    { id: 'y', title: 'My own reading club', description: 'kids read', required_skills: ['Teaching'], status: 'open', creator_id: 'me' },
    { id: 'z', title: 'Solar map', description: 'mapping', required_skills: ['GIS'], status: 'active', creator_id: 'other' },
  ],
  connected: new Set(['p3']),
  membership: new Map(),
  opportunities: [{ id: 'o1', title: 'Literacy night volunteers', description: 'Help kids read at the library' }],
  interested: new Set(),
};
const projects = T.projectMatches(r, data);
eq(projects.map(p => p.entityId), ['x']);
assert.ok(projects[0].usesSkills);
assert.ok(projects[0].why.some(line => line.includes('You list Teaching')));
assert.equal(T.opportunityMatches(r, data).length, 1);

// People: first three skills only for non-connections, limited names.
const people = T.peopleMatches(r, data);
eq(people.map(p => p.title).sort(), ['Ada L.', 'Connected Friend'], 'Grace’s 4th skill is not visible to a non-connection');
assert.ok(!people.some(p => p.entityId === 'me'), 'never yourself');

// Approaches: each real one has items; the stated intent leads; a first move is always available.
const found = { pathways: pm, projects, opportunities: T.opportunityMatches(r, data), people };
const ways = T.approaches(r, found);
assert.equal(ways[0].key, 'join', 'intent "help" leads with joining');
assert.ok(ways.every(way => way.items.length > 0));
assert.ok(ways.some(way => way.key === 'start'));
const none = T.approaches(T.reflect('lattice', []), { pathways: [], projects: [], opportunities: [], people: [] });
eq(none.map(way => way.key), ['start'], 'with nothing real, only the first move is offered');

// Intention first: an intention outside every area still reflects, with no area.
const repair = T.reflect('I want to start a repair café where neighbors fix broken things together', []);
eq([...repair.themes], [], 'no area is assumed');
assert.ok(repair.terms.includes('repair') && repair.terms.includes('broken'), 'their own words drive matching');
// One intention can touch several areas at once.
eq([...T.reflect('Teach kids to grow food in community gardens', []).themes].sort(), ['food', 'green', 'teaching', 'youth']);

// stillCurrent: a row stays current only within its review window, whatever calls it.
const live = current[0];
assert.equal(T.stillCurrent(live, now), true);
assert.equal(T.stillCurrent(live, live.expires + 1), false, 'past its cutoff');
assert.equal(T.stillCurrent(live, live.reviewed + 7 * DAY), false, 'past the 7-day review ceiling');
assert.equal(T.stillCurrent({}, now), false);

// Gemini phrases need real evidence: broad words alone never match.
const charleston = {
  me: { id: 'me', user_id: 'auth-me' },
  people: [
    { id: 'd1', user_id: 'd1', name: 'Dana Designer', skills: ['UX Design', 'Figma', 'Prototyping'] },
    { id: 'd2', user_id: 'd2', name: 'Gil Graphic', skills: ['Graphic Design', 'Branding', 'Illustration'] },
    { id: 'd3', user_id: 'd3', name: 'Ira Interior', skills: ['Interior Design', 'Space Planning', 'Public Speaking'] },
    { id: 'c1', user_id: 'c1', name: 'Pat Placemaker', skills: ['Placemaking', 'Grant Writing', 'Photography'] },
    { id: 'c2', user_id: 'c2', name: 'Eve Events', skills: ['Community Events', 'Logistics', 'Budgeting'] },
  ],
  projects: [
    { id: 'pj1', title: 'Neighborhood block party network', description: 'Helping streets host gatherings', required_skills: ['Community Events'], status: 'open', creator_id: 'x' },
    { id: 'pj2', title: 'Design system refresh', description: 'A public design system for our community app', required_skills: ['UX Design'], status: 'open', creator_id: 'x' },
    { id: 'pj3', title: 'Riverfront clean-up', description: 'Public space programming and neighborhood gatherings by the water', required_skills: ['Logistics'], status: 'active', creator_id: 'x' },
  ],
  connected: new Set(), membership: new Map(),
  opportunities: [{ id: 'op1', title: 'Pop-up placemaking day', description: 'Help set up seating' }, { id: 'op2', title: 'Website designer needed', description: 'Design our public community site' }],
  interested: new Set(),
};
const angle = { text: 'I want to bring people together to make Charleston a more connected and resilient community', terms: [], themes: [], intent: null, bringOn: [],
  aiPhrases: ['placemaking', 'public space programming', 'community events', 'neighborhood gatherings', 'design', 'public space'] };
const angleTitles = [...T.peopleMatches(angle, charleston), ...T.projectMatches(angle, charleston), ...T.opportunityMatches(angle, charleston)].map(item => item.title);
eq(angleTitles.slice().sort(), ['Eve E.', 'Neighborhood block party network', 'Pat P.', 'Pop-up placemaking day', 'Riverfront clean-up'].sort(), 'only direct evidence, never designers for “design” or “public space”');
const eve = T.peopleMatches(angle, charleston).find(p => p.title === 'Eve E.');
eq(JSON.parse(JSON.stringify(eve.why)), ['Lists “Community Events” as a skill']);
eq(JSON.parse(JSON.stringify(T.projectMatches(angle, charleston).find(p => p.entityId === 'pj1').why)), ['Needs “Community Events”']);
eq(JSON.parse(JSON.stringify(T.projectMatches(angle, charleston).find(p => p.entityId === 'pj3').why)), ['Describes “public space programming” and “neighborhood gatherings”']);
// One description phrase alone is not enough.
eq(T.projectMatches({ ...angle, aiPhrases: ['public space programming'] }, charleston).map(p => p.entityId), []);
// Only broad words: zero honest matches.
eq([...T.peopleMatches({ ...angle, aiPhrases: ['design', 'community', 'public'] }, charleston), ...T.projectMatches({ ...angle, aiPhrases: ['design', 'community', 'public'] }, charleston)].length, 0);

console.log('discover: ok');
