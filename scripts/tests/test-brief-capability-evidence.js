#!/usr/bin/env node
'use strict';

// Daily Brief x Capability Memory (assets/js/intelligence/evidence-adapter.js
// and the capability_evidence builder in daily-brief-engine.js):
//  1. evidence levels map from source status only: self-reported success is
//     "completed", only a different author's verification makes
//     "verified_contribution", only the database's 'proven' makes
//     "demonstrated"; nothing is ever labelled ai_hypothesis by a source
//  2. every record carries source, permission basis, visibility and expiry
//  3. private packages of other members and other members' attempts never
//     appear, even if such rows reach the builder
//  4. playbooks are suggested only on terms the member listed, never the
//     member's own or ones already tried, and say they are about a method
//  5. no attempt notes, goals, hours or costs reach the brief
//  6. the brief reads only labelling columns and the section is rendered

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '../..');
global.window = {};
const ME = 'me';

(async () => {
  const adapter = await import(pathToFileURL(path.join(root, 'assets/js/intelligence/evidence-adapter.js')).href);
  const engine = await import(pathToFileURL(path.join(root, 'assets/js/intelligence/daily-brief-engine.js')).href);
  const build = engine.__testBuildCapabilityEvidence;
  assert.equal(typeof build, 'function', 'the engine exposes the capability_evidence builder for tests');

  // --- 1. Level mapping ----------------------------------------------------
  const attemptLevel = (outcome_status, verification_status) =>
    adapter.capabilityAttemptEvidence({ id: 'a', member_id: ME, capability_id: 'k', outcome_status, verification_status }, { viewerId: ME }).level;
  assert.equal(attemptLevel('planned', 'self_reported'), 'attempted');
  assert.equal(attemptLevel('in_progress', 'self_reported'), 'attempted');
  assert.equal(attemptLevel('not_succeeded', 'self_reported'), 'attempted', 'participation is not mastery');
  assert.equal(attemptLevel('succeeded', 'self_reported'), 'completed', 'self-reported success is not verified');
  assert.equal(attemptLevel('succeeded', 'verified'), 'verified_contribution');
  assert.equal(attemptLevel('succeeded', 'rejected'), 'attempted', 'a rejected result is never positive evidence');
  assert.equal(attemptLevel('in_progress', 'verified'), 'attempted', 'verification without success is not a contribution');

  const pkgLevel = (evidence_status) =>
    adapter.capabilityPackageEvidence({ id: 'k', title: 'T', creator_id: 'ann', permission_mode: 'community', evidence_status }, { viewerId: ME }).level;
  assert.equal(pkgLevel('untested'), 'declared');
  assert.equal(pkgLevel('tested'), 'completed');
  assert.equal(pkgLevel('proven'), 'demonstrated');
  assert.equal(pkgLevel(undefined), 'declared', 'unknown status falls to the weakest level');

  assert.deepEqual([...adapter.EVIDENCE_LEVELS], ['declared', 'observed_participation', 'attempted', 'completed', 'verified_contribution', 'demonstrated']);
  assert.equal(adapter.evidenceRank(adapter.AI_HYPOTHESIS), -1, 'an AI hypothesis ranks below every source level');
  assert.throws(() => adapter.evidenceRecord({ source: 's', sourceTable: 't', sourceId: 1, kind: 'k', level: 'expert', permissionBasis: 'p', visibility: 'v' }), /unknown level/);
  assert.throws(() => adapter.evidenceRecord({ source: 's', sourceTable: 't', sourceId: 1, kind: 'k', level: 'declared', visibility: 'v' }), /permissionBasis/);

  // --- 2/3. Records and visibility ----------------------------------------
  const shared = adapter.capabilityPackageEvidence({ id: 'k', title: 'T', creator_id: 'ann', permission_mode: 'community', evidence_status: 'tested' }, { viewerId: ME });
  assert.equal(shared.source, 'capability_memory');
  assert.equal(shared.permissionBasis, 'shared_by_author');
  assert.equal(shared.visibility, 'signed_in_members');
  assert.equal(shared.expiresAt, null);
  assert.ok(Object.isFrozen(shared) && Object.isFrozen(shared.provenance));
  assert.equal(adapter.capabilityPackageEvidence({ id: 'p', title: 'P', creator_id: 'ann', permission_mode: 'private' }, { viewerId: ME }), null,
    "another member's private package is never evidence for the viewer");
  assert.equal(adapter.capabilityPackageEvidence({ id: 'o', title: 'O', creator_id: ME, permission_mode: 'private' }, { viewerId: ME }).visibility, 'only_you');
  assert.equal(adapter.capabilityAttemptEvidence({ id: 'x', member_id: 'ann', capability_id: 'k', outcome_status: 'succeeded', verification_status: 'verified' }, { viewerId: ME }), null,
    "another member's attempt is never mapped");
  const ownAttempt = adapter.capabilityAttemptEvidence({ id: 'a', member_id: ME, capability_id: 'k', outcome_status: 'succeeded', verification_status: 'verified' }, { viewerId: ME });
  assert.equal(ownAttempt.visibility, 'you_and_package_author');
  assert.equal(ownAttempt.provenance.verifiedBy, 'package_author');

  // --- Builder -------------------------------------------------------------
  const SECRET = 'SECRET-NOTE-123';
  const userProfile = { id: ME, skills: ['grant writing'], interests: ['climate'] };
  const packages = [
    { id: 'k-mine-tried', title: 'Volunteer onboarding', goal: 'onboard volunteers', creator_id: 'ann', permission_mode: 'community', evidence_status: 'tested', project_id: 'proj-1' },
    { id: 'k-proven', title: 'Grant writing sprint', goal: 'win a grant', creator_id: 'ann', permission_mode: 'community', evidence_status: 'proven' },
    { id: 'k-untested', title: 'Climate grant checklist', goal: 'apply for climate grants', creator_id: 'bo', permission_mode: 'community', evidence_status: 'untested' },
    { id: 'k-nomatch', title: 'Bike repair clinic', goal: 'fix bikes', creator_id: 'bo', permission_mode: 'community', evidence_status: 'proven' },
    { id: 'k-private-other', title: 'Grant writing secrets', goal: 'grant', creator_id: 'bo', permission_mode: 'private', evidence_status: 'proven' },
    { id: 'k-own', title: 'My grant writing notes', goal: 'grant writing', creator_id: ME, permission_mode: 'community', evidence_status: 'proven' },
  ];
  const attempts = [
    { id: 'a1', capability_id: 'k-mine-tried', member_id: ME, project_id: 'proj-1', outcome_status: 'succeeded', verification_status: 'self_reported', notes: SECRET, goal: SECRET, actual_cost: 999 },
    { id: 'a0', capability_id: 'k-mine-tried', member_id: ME, outcome_status: 'in_progress', verification_status: 'self_reported' },
    { id: 'a-other', capability_id: 'k-proven', member_id: 'ann', outcome_status: 'succeeded', verification_status: 'verified', notes: SECRET },
    { id: 'a-gone', capability_id: 'k-private-other', member_id: ME, outcome_status: 'in_progress', verification_status: 'self_reported' },
  ];
  const items = build({
    userProfile,
    capabilityPackages: packages,
    capabilityAttempts: attempts,
    community: [{ id: 'ann', name: 'Ann' }],
    projects: [{ id: 'proj-1', title: 'Food bank' }],
    maxItems: 5,
  });
  const ids = items.map(item => item.evidence.sourceId);

  assert.equal(items[0].category, 'capability_attempt', 'own attempts come first');
  assert.equal(items[0].evidence.sourceId, 'a1', 'one item per package, newest attempt');
  assert.match(items[0].subhead, /Self-reported · not yet verified/, 'self-reported success is labelled as such');
  assert.doesNotMatch(items[0].headline + items[0].subhead, /verified\./i);
  assert.deepEqual(items[0].primary_refs, [{ nodeType: 'project', nodeId: 'proj-1', label: 'Food bank' }]);
  assert.ok(!ids.includes('a-other'), "another member's attempt never appears");
  assert.ok(!ids.includes('a-gone'), 'an attempt on a package the member can no longer see does not appear');
  assert.ok(!ids.includes('k-private-other'), "another member's private package never appears");
  assert.ok(!ids.includes('k-own'), "the member's own package is not suggested to them");
  assert.ok(!ids.includes('k-mine-tried'), 'a package the member already tried is not suggested again');
  assert.ok(!ids.includes('k-nomatch'), 'only playbooks matching listed terms are suggested');

  const suggested = items.filter(item => item.category === 'capability_package').map(item => item.evidence.sourceId);
  assert.deepEqual(suggested, ['k-proven', 'k-untested'], 'stronger package evidence first');
  const proven = items.find(item => item.evidence.sourceId === 'k-proven');
  assert.match(proven.subhead, /^Verified by members · Matches what you listed: grant, writing/);
  const untested = items.find(item => item.evidence.sourceId === 'k-untested');
  assert.match(untested.subhead, /^Untested · no results yet/);

  for (const item of items) {
    assert.ok(item.why_key, 'every item is explainable');
    assert.ok(item.evidence.permissionBasis && item.evidence.visibility, 'every item keeps its permission basis and visibility');
    assert.ok('expiresAt' in item.evidence);
  }
  const why = engine.getWhy(proven.why_key);
  assert.ok(why.factors.some(f => /about the playbook, not about any person/.test(f)), 'package evidence is not presented as a person\'s capability');

  // --- 5. No private content -----------------------------------------------
  assert.doesNotMatch(JSON.stringify(items), new RegExp(SECRET), 'attempt notes or goals never reach the brief');
  assert.doesNotMatch(JSON.stringify(items), /999/, 'costs never reach the brief');

  // Verified and rejected wording.
  const verifiedItems = build({ userProfile, capabilityPackages: packages, capabilityAttempts: [{ id: 'v', capability_id: 'k-proven', member_id: ME, outcome_status: 'succeeded', verification_status: 'verified' }], community: [], projects: [], maxItems: 5 });
  assert.equal(verifiedItems[0].evidence.level, 'verified_contribution');
  assert.match(verifiedItems[0].subhead, /Verified by the playbook's author/);
  const rejectedItems = build({ userProfile, capabilityPackages: packages, capabilityAttempts: [{ id: 'r', capability_id: 'k-proven', member_id: ME, outcome_status: 'succeeded', verification_status: 'rejected' }], community: [], projects: [], maxItems: 5 });
  assert.equal(rejectedItems[0].evidence.level, 'attempted');
  assert.match(rejectedItems[0].headline, /was not confirmed/);

  // Limits and empty inputs.
  assert.deepEqual(build({ userProfile: null, capabilityPackages: packages, capabilityAttempts: attempts }), []);
  assert.deepEqual(build({ userProfile: { id: ME }, capabilityPackages: packages, capabilityAttempts: [], community: [], projects: [], maxItems: 5 }), [],
    'a member who listed nothing gets no playbook suggestions');
  assert.equal(build({ userProfile, capabilityPackages: packages, capabilityAttempts: attempts, community: [], projects: [], maxItems: 1 }).length, 1);

  // --- 6. Query and rendering contracts -----------------------------------
  const source = fs.readFileSync(path.join(root, 'assets/js/intelligence/daily-brief-engine.js'), 'utf8');
  const pkgSelect = source.match(/from\('capability_packages'\)\s*\.select\('([^']+)'\)/);
  const attemptSelect = source.match(/from\('capability_attempts'\)\s*\.select\('([^']+)'\)/);
  assert.ok(pkgSelect && attemptSelect, 'the brief reads both Capability Memory tables');
  for (const column of ['steps', 'tools', 'constraints', 'failure_notes']) assert.ok(!pkgSelect[1].split(/,\s*/).includes(column), `packages: ${column} is not read`);
  for (const column of ['notes', 'goal', 'quality_note', 'baseline_hours', 'actual_hours', 'baseline_cost', 'actual_cost', 'task_ids']) assert.ok(!attemptSelect[1].split(/,\s*/).includes(column), `attempts: ${column} is not read`);
  assert.match(source, /from\('capability_attempts'\)[\s\S]{0,200}\.eq\('member_id', communityId\)/, 'only the member\'s own attempts are requested');
  assert.match(source, /capability_evidence:\s+_buildCapabilityEvidence\(sectionCtx\)/);
  const digest = fs.readFileSync(path.join(root, 'assets/js/start-daily-digest.js'), 'utf8');
  assert.match(digest, /key: 'capability_evidence'/, 'the Intelligence Signals block renders the section');

  console.log('daily brief capability evidence: ok');
})().catch((error) => { console.error(error); process.exit(1); });

// Cache safety: the engine imports the adapter with the same version value
// that start-daily-digest.js and command-dashboard.js use to load the engine,
// so a deploy cannot pair a new engine with a cached older adapter.
{
  const engineSource = fs.readFileSync(path.join(root, 'assets/js/intelligence/daily-brief-engine.js'), 'utf8');
  const adapterVersion = (engineSource.match(/from '\.\/evidence-adapter\.js\?v=([^']+)'/) || [])[1];
  assert.ok(adapterVersion, 'the adapter import carries a version');
  for (const loader of ['assets/js/start-daily-digest.js', 'assets/js/command-dashboard.js']) {
    const loaderSource = fs.readFileSync(path.join(root, loader), 'utf8');
    const engineVersion = (loaderSource.match(/intelligence\/daily-brief-engine\.js\?v=([^'"]+)['"]/) || [])[1];
    assert.equal(engineVersion, adapterVersion, `${loader} loads the engine with the adapter's version`);
  }
  console.log('daily brief engine/adapter versions: ok');
}
