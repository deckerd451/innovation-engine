#!/usr/bin/env node
'use strict';

// Daily Brief x community intents (needs_and_offers):
//  1. only the member's own intents are used, read through
//     get_my_community_intents(); the table is never queried directly
//  2. expired, not-yet-started, inactive and unknown-type intents are dropped;
//     the expiry is carried into the item and its evidence
//  3. a need is matched to members who list the skill (labelled "not
//     verified", declared level) and to shared playbooks; an offer to open
//     projects and opportunities that list it -- never the member's own
//     projects, joined projects, own opportunities, private packages or self
//  4. every match keeps its own evidence record

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '../..');
global.window = {};
const ME = 'me';
const now = new Date('2026-11-29T12:00:00Z');

(async () => {
  const adapter = await import(pathToFileURL(path.join(root, 'assets/js/intelligence/evidence-adapter.js')).href);
  const engine = await import(pathToFileURL(path.join(root, 'assets/js/intelligence/daily-brief-engine.js')).href);
  const build = engine.__testBuildNeedsAndOffers;
  const memberships = engine.__testBuildMembershipMaps({
    communityId: ME,
    connections: [{ from_user_id: ME, to_user_id: 'dana', status: 'accepted' }],
    pendingConnections: [],
    projectMembers: [{ project_id: 'p-joined', user_id: ME, role: 'member' }],
    orgMembers: [{ organization_id: 'org-mine', community_id: ME, role: 'owner' }],
    themeParticipants: [],
  });

  // --- Adapter -------------------------------------------------------------
  const intent = (extra) => ({ id: 'i', intent_type: 'seeking', subject_label: 'Product design', active: true, starts_at: '2026-11-01T00:00:00Z', expires_at: null, visibility: 'nearify', ...extra });
  const ev = adapter.communityIntentEvidence(intent({ expires_at: '2026-12-15T00:00:00Z' }), { viewerId: ME, now });
  assert.equal(ev.level, 'declared');
  assert.equal(ev.kind, 'stated_need');
  assert.equal(ev.permissionBasis, 'own_record');
  assert.equal(ev.visibility, 'you_and_authorized_experiences');
  assert.equal(ev.expiresAt, '2026-12-15T00:00:00Z');
  assert.equal(adapter.communityIntentEvidence(intent({ expires_at: '2026-11-28T00:00:00Z' }), { viewerId: ME, now }), null, 'expired');
  assert.equal(adapter.communityIntentEvidence(intent({ starts_at: '2026-12-01T00:00:00Z' }), { viewerId: ME, now }), null, 'not started');
  assert.equal(adapter.communityIntentEvidence(intent({ active: false }), { viewerId: ME, now }), null, 'inactive');
  assert.equal(adapter.communityIntentEvidence(intent({ intent_type: 'demanding' }), { viewerId: ME, now }), null, 'unknown type');
  assert.equal(adapter.communityIntentEvidence(intent({ visibility: 'private' }), { viewerId: ME, now }).visibility, 'only_you');
  assert.equal(adapter.listedSkillEvidence({ id: 'ann' }, 'Product design').level, 'declared', 'a listed skill is a declaration');
  assert.equal(adapter.statedNeedEvidence({ id: 'p', application_deadline: '2027-01-01' }, { table: 'opportunities', need: 'x' }).expiresAt, '2027-01-01');
  assert.equal(adapter.statedNeedEvidence({ id: 'p' }, { table: 'community_intent_statements' }), null);

  // --- Builder: seeking ----------------------------------------------------
  const community = [
    { id: ME, user_id: 'auth-me', name: 'Me', skills: 'Product design' },
    { id: 'dup-me', user_id: 'auth-me', name: 'Me (old row)', skills: ['Product design'] },
    { id: 'ann', name: 'Ann Lee', skills: ['Product design', 'Research'] },
    { id: 'dana', name: 'Dana Cruz', skills: 'UX, product design' },
    { id: 'eli', name: 'Eli Park (he/him)', skills: ['Design'] },
    { id: 'fay', name: 'Fay', skills: ['Product management'] },
  ];
  const packages = [
    { id: 'k-shared', title: 'Product design critique', goal: 'run a critique', creator_id: 'ann', permission_mode: 'community', evidence_status: 'tested' },
    { id: 'k-private', title: 'Product design secrets', creator_id: 'ann', permission_mode: 'private', evidence_status: 'proven' },
  ];
  const projects = [
    { id: 'p-open', title: 'Food bank app', status: 'open', creator_id: 'ann', required_skills: ['Product design'] },
    { id: 'p-mine', title: 'My app', status: 'open', creator_id: ME, required_skills: ['Product design'] },
    { id: 'p-joined', title: 'Joined app', status: 'open', creator_id: 'ann', required_skills: ['Product design'] },
    { id: 'p-closed', title: 'Done app', status: 'completed', creator_id: 'ann', required_skills: ['Product design'] },
  ];
  const opportunities = [
    { id: 'o-open', title: 'Design fellow', skills: ['Product design'], posted_by: 'gus', application_deadline: '2027-01-01' },
    { id: 'o-mine', title: 'My posting', skills: ['Product design'], posted_by: ME },
    { id: 'o-org', title: 'My org posting', skills: ['Product design'], organization_id: 'org-mine' },
  ];
  const userProfile = { id: ME, user_id: 'auth-me' };
  const seeking = build({ userProfile, myIntents: [intent({ expires_at: '2026-12-15T00:00:00Z' })], community, projects, opportunities, capabilityPackages: packages, memberships, now, maxItems: 5 });
  assert.equal(seeking.length, 1);
  const item = seeking[0];
  const matchIds = item.matches.map(m => m.id);
  assert.deepEqual(matchIds.filter(id => ['ann', 'dana', 'eli', 'fay'].includes(id)), ['dana', 'ann', 'eli'], 'people who list the skill, connected first; unrelated skills excluded');
  assert.ok(!matchIds.includes(ME) && !matchIds.includes('dup-me'), 'never the member themselves, including a duplicate row');
  assert.ok(matchIds.includes('k-shared') && !matchIds.includes('k-private'), 'shared playbooks only');
  assert.ok(!matchIds.some(id => id.startsWith('p-') || id.startsWith('o-')), 'a need is not matched to projects or opportunities');
  assert.match(item.subhead, /list it as a skill \(not verified\)/);
  assert.equal(item.expires_at, '2026-12-15T00:00:00Z');
  for (const m of item.matches) assert.ok(m.evidence && m.evidence.level && m.evidence.permissionBasis, `${m.id} keeps its evidence`);
  assert.equal(item.matches.find(m => m.id === 'ann').evidence.level, 'declared');
  assert.deepEqual(item.primary_refs[0], { nodeType: 'person', nodeId: 'dana', label: 'Dana Cruz' }, 'a connection is named in full');
  assert.equal(item.matches.find(m => m.id === 'ann').label, 'Ann L.', 'someone you are not connected to is "First L."');
  assert.doesNotMatch(JSON.stringify(item), /Ann Lee/, 'no full name of a non-connection anywhere in the item');
  assert.equal(item.matches.find(m => m.id === 'eli').label, 'Eli P.', 'a pronoun or note in brackets is not taken for a surname');
  const why = engine.getWhy(item.why_key);
  assert.ok(why.factors.some(f => /others’ requests are not read/.test(f)));

  // --- Builder: offering ---------------------------------------------------
  const offering = build({ userProfile, myIntents: [intent({ id: 'o', intent_type: 'offering' })], community, projects, opportunities, capabilityPackages: packages, memberships, now, maxItems: 5 });
  const offerIds = offering[0].matches.map(m => m.id).sort();
  assert.deepEqual(offerIds, ['o-open', 'p-open'], 'open projects and opportunities only; never own, joined, closed or own-org postings');
  assert.equal(offering[0].matches.find(m => m.id === 'o-open').evidence.expiresAt, '2027-01-01');
  assert.match(offering[0].headline, /^You offered to help with Product design\./);

  // --- Dropped intents and empty cases -------------------------------------
  assert.deepEqual(build({ userProfile, myIntents: [intent({ expires_at: '2026-11-01T00:00:00Z' })], community, projects, opportunities, capabilityPackages: packages, memberships, now, maxItems: 5 }), []);
  assert.deepEqual(build({ userProfile, myIntents: [intent({ subject_label: 'Underwater basket weaving' })], community, projects, opportunities, capabilityPackages: packages, memberships, now, maxItems: 5 }), [], 'no match, no item');
  assert.deepEqual(build({ userProfile, myIntents: [], community, memberships, now, maxItems: 5 }), []);

  // --- Source contract -----------------------------------------------------
  const source = fs.readFileSync(path.join(root, 'assets/js/intelligence/daily-brief-engine.js'), 'utf8');
  assert.match(source, /rpc\('get_my_community_intents'\)/, 'own intents come from the existing function');
  assert.doesNotMatch(source, /from\('community_intent_statements'\)/, 'the intents table is never queried directly');
  assert.match(source, /needs_and_offers:\s+_buildNeedsAndOffers\(sectionCtx\)/);
  assert.match(fs.readFileSync(path.join(root, 'assets/js/start-daily-digest.js'), 'utf8'), /key: 'needs_and_offers'/);

  console.log('daily brief needs and offers: ok');
})().catch((error) => { console.error(error); process.exit(1); });
