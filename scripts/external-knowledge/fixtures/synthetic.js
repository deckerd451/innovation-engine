'use strict';

// Fictional fixture for the external knowledge tests and evaluation. No real
// projects, people, events or URLs (example slugs only).
//
// Concepts are HAND-WRITTEN stand-ins in the shape Gemini returns
// (generatedBy: 'fixture'). They exercise the mechanics (abstention,
// deduplication, attribution, labels) and are not evidence about Gemini.
// Real-data evaluation: see docs/EXTERNAL_KNOWLEDGE.md.

const { KINDS, makeRecord, withConcepts, fromEvent } = require('../records.js');
const { applyAuthorization } = require('../authorization.js');

const NOW = Date.parse('2026-12-01T12:00:00Z');

const project = (slug, title, summary, builtWith, terms) => withConcepts(makeRecord({
  kind: KINDS.HISTORICAL,
  id: `devpost:https://devpost.com/software/${slug}`,
  title,
  summary,
  builtWith,
  source: { name: 'CharlestonHacks Devpost', url: `https://devpost.com/software/${slug}` },
  facts: { submittedAt: '2025-03-15T00:00:00.000Z' },
}), { terms, generatedBy: 'fixture' });

const HISTORICAL = [
  project('tidewatch', 'TideWatch', 'Low-cost water level sensors that text neighbors when their street starts flooding', ['arduino', 'twilio'],
    ['flood monitoring', 'street flooding alerts', 'water level sensors', 'neighborhood safety', 'hardware prototyping']),
  project('platefull', 'PlateFull', 'Connects restaurants that have surplus meals at closing time with nearby food pantries', ['react', 'firebase'],
    ['food rescue', 'food insecurity', 'hunger relief', 'restaurant surplus', 'food pantry logistics']),
  project('stoop-skills', 'Stoop Skills', 'A neighborhood board where retirees offer to teach practical skills to teenagers', ['vue'],
    ['intergenerational mentoring', 'skill sharing', 'youth mentoring', 'retirees volunteering', 'teaching trades']),
  project('ride-along', 'RideAlong', 'Coordinates volunteer drivers who take older adults to medical appointments', ['flutter'],
    ['senior transportation', 'volunteer drivers', 'medical appointment access', 'older adults', 'ride coordination']),
  project('shade-map', 'ShadeMap CHS', 'Maps tree cover and heat on walking routes so people can find cooler paths in summer', ['leaflet', 'python'],
    ['urban heat', 'tree canopy mapping', 'heat safety', 'gis mapping', 'walkability']),
  project('fix-it-fair', 'Fix-It Fair Planner', 'Helps organizers run repair cafés: volunteer fixers, sign-ups and parts lists', ['django'],
    ['repair cafe', 'event organizing', 'volunteer coordination', 'waste reduction', 'fixing broken things']),
  project('lingo-link', 'LingoLink', 'Pairs immigrant families with volunteer interpreters for school meetings', ['node.js'],
    ['language access', 'interpreting', 'immigrant families', 'school communication', 'newcomer support']),
  project('reef-count', 'ReefCount', 'A phone app for divers to log oyster reef health surveys', ['swift'],
    ['oyster reef monitoring', 'citizen science', 'marine conservation', 'environmental surveys', 'coastal ecology']),
  project('budget-buddy', 'BudgetBuddy', 'Text-message budgeting coach for first-time renters', ['twilio', 'python'],
    ['financial literacy', 'budgeting', 'first-time renters', 'money coaching', 'housing stability']),
  // Duplicates a native project (same title, normalised).
  project('garden-share', 'Garden Share', 'Lets neighbors lend unused yard space to people who want to grow vegetables', ['rails'],
    ['community gardening', 'yard sharing', 'urban agriculture', 'growing vegetables', 'land access']),
];

const EVENTS = [
  fromEvent({ title: 'CharlestonHacks Spring Build Weekend', summary: 'A weekend to build civic tech prototypes on flooding, heat and food access, with mentors.', url: 'https://charlestonhacks.com/events/spring-build', startsAt: '2026-12-12T14:00:00Z', endsAt: '2026-12-13T22:00:00Z', location: 'Charleston' }, 'charlestonhacks', { now: NOW }),
  fromEvent({ title: 'Repair Café Night', summary: 'Bring something broken and fix it with volunteer fixers.', url: 'https://nearify.app/e/repair-cafe-night', startsAt: '2026-12-05T23:00:00Z', endsAt: '2026-12-06T02:00:00Z', location: 'North Charleston' }, 'nearify', { now: NOW }),
  // Past: must never be imported or offered.
  fromEvent({ title: 'Oyster Reef Cleanup Day', summary: 'Volunteers survey reefs.', url: 'https://nearify.app/e/reef-cleanup', startsAt: '2026-11-01T13:00:00Z', endsAt: '2026-11-01T17:00:00Z' }, 'nearify', { now: NOW }),
].filter(Boolean);

// Event concepts (fixture stand-ins).
const withEventConcepts = (event, terms) => withConcepts(event, { terms, generatedBy: 'fixture' });
const EVENT_RECORDS = [
  withEventConcepts(EVENTS[0], ['civic tech', 'hackathon', 'flood monitoring', 'urban heat', 'food access', 'prototyping']),
  withEventConcepts(EVENTS[1], ['repair cafe', 'fixing broken things', 'waste reduction', 'volunteer fixers']),
];

// Native Innovation Engine projects (shape used by Discover).
const NATIVE = [
  { id: 'n-garden', title: 'Garden Share', description: 'Neighbors lending yard space for vegetables', required_skills: ['Gardening'], status: 'open', creator_id: 'someone' },
  { id: 'n-tutor', title: 'After-school coding club', description: 'Teaching kids to code after school', required_skills: ['Python', 'Teaching'], status: 'open', creator_id: 'someone' },
  { id: 'n-pantry', title: 'Westside pantry volunteers', description: 'Sorting and delivering groceries for the Westside food pantry', required_skills: ['Logistics'], status: 'open', creator_id: 'someone' },
  { id: 'n-mural', title: 'Mural for the rec center', description: 'Painting a mural with neighborhood kids', required_skills: ['Painting'], status: 'open', creator_id: 'someone' },
];

// The fixture is authorized like any source: a signed (synthetic) authorization.
const UNAUTHORIZED_RECORDS = [...HISTORICAL, ...EVENT_RECORDS];
const SYNTHETIC_AUTHORIZATION = Object.freeze({
  schemaVersion: 1, source: 'Synthetic fixture', authorizedBy: 'Fixture (fictional records)', authorizedAt: '2026-12-01',
  basis: 'Fictional records written for tests', scope: 'offline-evaluation',
  records: Object.fromEntries(UNAUTHORIZED_RECORDS.map(r => [r.id, { reuse: true, aiProcessing: true, fields: ['title', 'summary', 'builtWith'] }])),
});
const RECORDS = applyAuthorization(UNAUTHORIZED_RECORDS, SYNTHETIC_AUTHORIZATION);
const id = (slug) => `devpost:https://devpost.com/software/${slug}`;
const SPRING = EVENTS[0].id, REPAIR = EVENTS[1].id;

// Queries as members write them. relevant: ids a good answer includes
// (external and native). [] means nothing relevant exists: abstain.
// concepts: stand-ins for the searchTerms discover-intelligence returns.
const QUERIES = [
  // dev
  { id: 'q1', split: 'dev', text: 'Build flood sensors for my street', relevant: [id('tidewatch'), SPRING], concepts: ['flood monitoring', 'water level sensors', 'hardware prototyping'] },
  { id: 'q2', split: 'dev', text: 'My street floods every time it rains hard and nobody warns us', relevant: [id('tidewatch'), SPRING], concepts: ['flood monitoring', 'street flooding alerts', 'emergency alerts'] },
  { id: 'q3', split: 'dev', text: 'Stop restaurants throwing away good food', relevant: [id('platefull'), 'native:n-pantry'], concepts: ['food rescue', 'restaurant surplus', 'food waste reduction'] },
  { id: 'q4', split: 'dev', text: 'Help hungry families get groceries', relevant: [id('platefull'), 'native:n-pantry', SPRING], concepts: ['food insecurity', 'hunger relief', 'grocery delivery', 'food access'] },
  { id: 'q5', split: 'dev', text: 'Older neighbors cannot get to their doctor appointments', relevant: [id('ride-along')], concepts: ['senior transportation', 'volunteer drivers', 'medical appointment access'] },
  { id: 'q6', split: 'dev', text: 'Teach teenagers carpentry and other practical trades', relevant: [id('stoop-skills'), 'native:n-tutor'], concepts: ['youth mentoring', 'teaching trades', 'carpentry'] },
  { id: 'q7', split: 'dev', text: 'Quantum lattice research', relevant: [], concepts: ['quantum computing', 'lattice models', 'physics research'] },
  { id: 'q8', split: 'dev', text: 'Build a community app for everyone', relevant: [], concepts: ['community engagement', 'app development'] },
  { id: 'q9', split: 'dev', text: 'Start a garden where neighbors can grow vegetables', relevant: ['native:n-garden'], concepts: ['community gardening', 'urban agriculture', 'yard sharing'] },
  { id: 'q10', split: 'dev', text: 'Fix broken lamps and bikes instead of throwing them out', relevant: [id('fix-it-fair'), REPAIR], concepts: ['repair cafe', 'fixing broken things', 'waste reduction'] },
  // held out: not used while choosing thresholds
  { id: 'h1', split: 'heldout', text: 'Sidewalks are dangerously hot in July', relevant: [id('shade-map'), SPRING], concepts: ['urban heat', 'heat safety', 'tree canopy mapping'] },
  { id: 'h2', split: 'heldout', text: 'Families who just moved here struggle to talk with their kids’ teachers', relevant: [id('lingo-link')], concepts: ['language access', 'interpreting', 'immigrant families', 'school communication'] },
  { id: 'h3', split: 'heldout', text: 'Track the health of oyster beds in the harbor', relevant: [id('reef-count')], concepts: ['oyster reef monitoring', 'citizen science', 'marine conservation'] },
  { id: 'h4', split: 'heldout', text: 'Young people renting for the first time keep running out of money', relevant: [id('budget-buddy')], concepts: ['financial literacy', 'budgeting', 'housing stability'] },
  { id: 'h5', split: 'heldout', text: 'Retired engineers mentoring kids', relevant: [id('stoop-skills')], concepts: ['intergenerational mentoring', 'youth mentoring', 'stem mentoring'] },
  { id: 'h6', split: 'heldout', text: 'Rides for seniors without cars', relevant: [id('ride-along')], concepts: ['senior transportation', 'volunteer drivers'] },
  { id: 'h7', split: 'heldout', text: 'Write a fantasy novel', relevant: [], concepts: ['creative writing', 'fiction'] },
  { id: 'h8', split: 'heldout', text: 'Help people in Charleston', relevant: [], concepts: ['volunteering', 'community service'] },
  { id: 'h9', split: 'heldout', text: 'Too much good food goes to waste at closing time', relevant: [id('platefull')], concepts: ['food rescue', 'food waste reduction', 'restaurant surplus'] },
  { id: 'h10', split: 'heldout', text: 'Repair things together on a weekend', relevant: [id('fix-it-fair'), REPAIR], concepts: ['repair cafe', 'fixing broken things'] },
];

module.exports = {
  NOW, RECORDS, UNAUTHORIZED_RECORDS, SYNTHETIC_AUTHORIZATION, NATIVE, QUERIES,
  QUERY_CONCEPTS: Object.fromEntries(QUERIES.map(q => [q.id, q.concepts])),
  DUPLICATE_IDS: [id('garden-share')],
  PAST_EVENT_TITLE: 'Oyster Reef Cleanup Day',
};
