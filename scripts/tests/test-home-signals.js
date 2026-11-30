#!/usr/bin/env node
'use strict';

// Home "Your activity": the Daily Brief's evidence sections on Home.
//  1. Eligible signals appear: collaborations, Capability Memory, requests and
//     offers, finished work, in that order, each item labelled by where it
//     comes from (self-reported, shared by others, confirmed by both).
//  2. Empty sections are left out; with none, nothing renders (Home hides
//     the section). Nothing renders signed out or for another account's brief.
//  3. Privacy: built from a real brief generated against a backend that
//     returns other members' rows too (the broadest access an administrator
//     could have). No other member's private playbook, attempt, finished task
//     or hidden profile reaches Home, and an administrator sees exactly what a
//     regular member with the same records sees.
//  4. No duplication: Home's other sections never show these items; the Next
//     steps panel (where Explore and Network show them) is hidden on Home on
//     desktop and on phones.
//  5. Labels never present a match or recommendation as a relationship or an
//     accomplishment.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '../..');
const ME = 'me-1', AUTH = 'auth-me';
const RILEY = 'riley-1', SAM = 'sam-1', DANA = 'dana-1', QUINN = 'quinn-1';
const now = new Date();
const daysAgo = d => new Date(now.getTime() - d * 86400000).toISOString();

// --- Records: the member's own, and other members' private ones -----------
function records({ empty = false } = {}) {
  if (empty) return { community: [{ id: ME, user_id: AUTH, name: 'Me', skills: 'Python', interests: '' }], capability_packages: [], capability_attempts: [], project_tasks: [], projects: [] };
  return {
    community: [
      { id: ME, user_id: AUTH, name: 'Me', skills: 'Python, Grant writing', interests: 'Hackathons' },
      { id: DANA, user_id: 'auth-dana', name: 'Dana', skills: 'Public speaking, Event planning', interests: '' },
      { id: RILEY, user_id: 'auth-riley', name: 'Riley', skills: 'Public speaking', interests: '' },
      { id: SAM, user_id: 'auth-sam', name: 'Sam', skills: 'React', interests: '' },
      { id: QUINN, user_id: 'auth-quinn', name: 'Quinn (hidden)', skills: 'Public speaking', interests: '', is_hidden: true },
    ],
    projects: [
      { id: 'p-harbor', title: 'Harborhack prep', status: 'active', creator_id: ME },
      { id: 'p-stealth', title: 'Investor day (private)', status: 'active', creator_id: RILEY },
    ],
    capability_packages: [
      { id: 'pkg-dana', title: 'Recruit hackathon speakers through sponsors', goal: 'Get speakers for a hackathon', summary: 'Ask sponsors', creator_id: DANA, project_id: null, permission_mode: 'community', evidence_status: 'tested', updated_at: daysAgo(3) },
      { id: 'pkg-riley-private', title: 'PRIVATE keynote shortlist', goal: 'Pick hackathon keynote speakers', summary: 'Private', creator_id: RILEY, project_id: 'p-stealth', permission_mode: 'private', evidence_status: 'untested', updated_at: daysAgo(2) },
    ],
    capability_attempts: [
      { id: 'att-me', capability_id: 'pkg-dana', member_id: ME, project_id: 'p-harbor', task_ids: ['t-open'], outcome_status: 'in_progress', verification_status: 'self_reported', updated_at: daysAgo(1) },
      { id: 'att-sam', capability_id: 'pkg-dana', member_id: SAM, project_id: null, task_ids: [], outcome_status: 'succeeded', verification_status: 'self_reported', updated_at: daysAgo(1) },
    ],
    project_tasks: [
      { id: 't-done', project_id: 'p-harbor', title: 'Book the venue', owner_id: ME, completed_at: daysAgo(2) },
      { id: 't-open', project_id: 'p-harbor', title: 'Select speakers', owner_id: ME, completed_at: null },
      { id: 't-dana', project_id: 'p-stealth', title: 'PRIVATE investor call', owner_id: DANA, completed_at: daysAgo(1) },
    ],
  };
}
const ownIntents = [{ id: 'int-1', intent_type: 'seeking', subject_label: 'Public speaking', statement: 'Need a speaker coach', visibility: 'private', starts_at: daysAgo(5), expires_at: null, active: true }];
const collaborations = [{ id: 'col-1', incoming: false, recipe: 'garden', phase: 'started', own_confirmed: true, jointly_confirmed: true, peer_profile_id: SAM }];

// A backend that ignores every ownership filter (worst case for an
// administrator), except what the server itself enforces: hidden profiles
// are excluded by the request's own is_hidden filter, and the RPCs return
// only the caller's rows.
let communityRequests = [];
function backend(data, { profileRole = null } = {}) {
  const query = table => {
    let hiddenFilter = false;
    const chain = {};
    for (const m of ['select', 'eq', 'is', 'not', 'gte', 'gt', 'in', 'order', 'limit', 'contains', 'neq', 'ilike']) chain[m] = () => chain;
    chain.or = (expr) => { if (table === 'community' && /is_hidden\.is\.null,is_hidden\.eq\.false/.test(expr)) hiddenFilter = true; return chain; };
    const rows = () => {
      let out = (data[table] || []).map(r => ({ ...r }));
      if (table === 'community') { communityRequests.push(hiddenFilter); if (hiddenFilter) out = out.filter(r => !r.is_hidden); }
      return out;
    };
    chain.single = () => Promise.resolve({ data: table === 'community' ? { ...data.community.find(r => r.id === ME), role: profileRole } : null, error: null });
    chain.maybeSingle = chain.single;
    chain.then = (resolve, reject) => Promise.resolve({ data: rows(), error: null }).then(resolve, reject);
    return chain;
  };
  return {
    from: query,
    rpc: (name) => Promise.resolve({ data: ({
      get_my_community_intents: data.capability_attempts.length ? { success: true, intents: ownIntents } : { success: true, intents: [] },
      hpoe_status: [{ eligible: true, enrolled: data.capability_attempts.length > 0, pending: false }],
      hpoe_my_collaborations: data.capability_attempts.length ? collaborations : [],
      hpoe_my_reusable_outcomes: [],
      get_nearify_authorization_status: { status: 'not_linked' },
    })[name] ?? null, error: null }),
  };
}

// --- A minimal DOM for the renderer ----------------------------------------
class El {
  constructor(tag) { this.tagName = tag.toUpperCase(); this.children = []; this.style = {}; this.dataset = {}; this.className = ''; this._text = ''; this.listeners = {};
    this.classList = { add: c => { this.className = (this.className + ' ' + c).trim(); }, contains: c => this.className.split(' ').includes(c) }; }
  appendChild(node) { this.children.push(node); return node; }
  append(...nodes) { nodes.forEach(n => this.appendChild(n)); }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  setAttribute() {}
  set textContent(value) { this._text = String(value); this.children = []; }
  get textContent() { return this._text + this.children.map(c => c.textContent).join(' '); }
  all() { return this.children.flatMap(c => [c, ...c.all()]); }
}

function loadDigest(profile) {
  const source = fs.readFileSync(path.join(root, 'assets/js/start-daily-digest.js'), 'utf8');
  const page = {
    console: { log() {}, info() {}, warn() {}, debug() {}, error() {} },
    setTimeout, clearTimeout, Promise, Date, JSON, Math, Map, Set,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: { currentScript: null, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: tag => new El(tag), head: { appendChild() {} }, body: { appendChild() {}, classList: { add() {}, remove() {} } } },
    addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    currentUserProfile: profile,
  };
  page.window = page;
  vm.createContext(page);
  vm.runInContext(source, page, { filename: 'start-daily-digest.js' });
  return page;
}
function renderHome(brief, profile) {
  const page = loadDigest(profile);
  page.__brief = brief;
  vm.runInContext('_lastDailyBrief = window.__brief', page);
  const slot = new El('div');
  const count = page.StartDailyDigest.renderHomeSignals(slot);
  const sections = slot.children.map(section => ({
    key: section.dataset.briefSection,
    title: section.children[0].textContent,
    items: section.children.slice(1).map(card => ({ text: card.textContent, source: card.all().find(el => String(el.className).includes('ie-brief-source'))?.textContent || null })),
  }));
  return { count, sections, text: slot.textContent, page };
}

(async () => {
  console.debug = () => {};
  global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  global.window = { HPOECollaborationPilot: true, HPOEReusableOutcomes: true, HPOECollaboration: { recipeTitle: () => 'Explore a small community garden' } };
  const engine = await import(pathToFileURL(path.join(root, 'assets/js/intelligence/daily-brief-engine.js')).href);
  const brief = async (data, role) => { window.supabase = backend(data, { profileRole: role }); communityRequests = []; return engine.generateDailyBrief({ userAuthId: AUTH }); };

  // --- 1. Eligible signals appear, labelled -----------------------------------
  const memberBrief = await brief(records(), null);
  const member = renderHome(memberBrief, { id: ME, user_id: AUTH });
  assert.equal(member.count, 4, 'all four evidence sections render');
  assert.deepEqual(member.sections.map(s => s.key), ['collaboration', 'capability_evidence', 'needs_and_offers', 'completed_work']);
  assert.deepEqual(member.sections.map(s => s.title.replace(/^\S+\s/, '')), ['Your collaborations', 'Capability Memory', 'Your requests and offers', 'Work you finished']);
  const sources = Object.fromEntries(member.sections.map(s => [s.key, s.items.map(i => i.source)]));
  assert.deepEqual(sources.collaboration, ['First action confirmed by both · no outcome yet'], 'no outcome recorded yet: never an outcome confirmation');
  assert.ok(sources.capability_evidence.includes('Self-reported · in progress'), 'own attempt: self-reported');
  assert.deepEqual(sources.needs_and_offers, ['Your request · matches are listed skills, not verified']);
  assert.deepEqual(sources.completed_work, ['Marked done by your project team · not verified']);
  assert.match(member.text, /You're trying "Recruit hackathon speakers through sponsors"/);
  assert.match(member.text, /Book the venue/);
  assert.match(member.text, /list[s]? it as a skill \(not verified\)/, 'matches are labelled as listed skills');

  // --- 5. Labels never overstate ----------------------------------------------
  const allSources = member.sections.flatMap(s => s.items.map(i => i.source || ''));
  for (const label of allSources) {
    if (/[Cc]onfirmed|Verified/.test(label) && !/not (yet )?confirmed/.test(label)) assert.ok(/First action confirmed by both|Outcome confirmed by both of you|Outcome confirmed and reused by both of you|Verified by the playbook's author/.test(label), `only real confirmations say confirmed: ${label}`);
  }
  assert.ok(!sources.needs_and_offers.some(l => /confirmed|verified\b(?!,)/i.test(l.replace('not verified', ''))), 'a match is never called confirmed');
  const label = item => vm.runInContext('_briefEvidenceLabel', member.page)(item);
  assert.equal(label({ category: 'people_worth_knowing', evidence: null }), null, 'a recommendation carries no source claim');
  assert.equal(label({ category: 'capability_package', evidence: { kind: 'capability_method', level: 'demonstrated', permissionBasis: 'shared_by_author' } }).text, 'Shared playbook · about the method, not about you', 'a proven playbook is not your accomplishment');
  // Attempt labels follow the attempt's recorded outcome and verification,
  // not just evidence strength (planned, failed and rejected share a level).
  const attemptLabel = (outcomeStatus, verificationStatus, level) => label({ category: 'capability_attempt', evidence: { kind: 'capability_attempt', level, provenance: { outcomeStatus, verificationStatus } } });
  assert.equal(attemptLabel('planned', 'self_reported', 'attempted').text, 'Self-reported · planned');
  assert.equal(attemptLabel('in_progress', 'self_reported', 'attempted').text, 'Self-reported · in progress');
  assert.equal(attemptLabel('not_succeeded', 'self_reported', 'attempted').text, 'Self-reported result · did not work out');
  assert.equal(attemptLabel('succeeded', 'self_reported', 'completed').text, 'Self-reported result · not verified');
  assert.equal(attemptLabel('succeeded', 'rejected', 'attempted').text, "Self-reported result · not confirmed by the playbook's author");
  assert.equal(attemptLabel('not_succeeded', 'rejected', 'attempted').tone, 'self');
  const verified = attemptLabel('succeeded', 'verified', 'verified_contribution');
  assert.deepEqual([verified.tone, verified.text], ['confirmed', "Verified by the playbook's author"]);
  for (const [o, v] of [['planned', 'self_reported'], ['in_progress', 'self_reported'], ['not_succeeded', 'self_reported'], ['succeeded', 'self_reported'], ['succeeded', 'rejected']]) {
    assert.notEqual(attemptLabel(o, v, 'attempted').tone, 'confirmed', `${o}/${v} is never shown as confirmed`);
  }
  assert.equal(label({ category: 'collaboration_invitation', evidence: null }).text, 'Invitation · not yet accepted');
  assert.equal(label({ category: 'collaboration_start', stage: 'start', evidence: { kind: 'collaboration', level: 'declared' } }).text, 'Agreed · not started');
  // Collaboration labels follow the stage: the first action confirmed is not
  // an outcome confirmed, and a proposed outcome is never confirmed.
  const stageLabel = (stage, extra = {}) => label({ category: `collaboration_${stage}`, stage, evidence: { kind: 'collaboration', level: 'verified_contribution' }, ...extra }).text;
  assert.equal(stageLabel('outcome'), 'First action confirmed by both · no outcome yet');
  assert.equal(stageLabel('outcome_confirm'), 'Outcome proposed · not confirmed by both');
  assert.equal(stageLabel('outcome_waiting'), 'Outcome proposed · not confirmed by both');
  assert.equal(stageLabel('reuse'), 'Outcome confirmed by both of you');
  assert.equal(stageLabel('confirmed'), 'First action confirmed by both of you', 'outcomes unavailable: only the first action is claimed');
  assert.equal(stageLabel('confirmed', { supporting_evidence: [{ kind: 'collaboration_outcome', provenance: { confirmed: true, bothReportedReuse: true } }] }), 'Outcome confirmed and reused by both of you');
  assert.equal(stageLabel('confirmed', { supporting_evidence: [{ kind: 'collaboration_outcome', provenance: { confirmed: false } }] }), 'First action confirmed by both of you', 'an unconfirmed outcome is never called confirmed');

  // --- 3. Privacy: no other member's private records; admin = member ---------
  for (const secret of ['PRIVATE keynote shortlist', 'PRIVATE investor call', 'Quinn', 'Investor day (private)']) {
    assert.doesNotMatch(member.text, new RegExp(secret), `${secret} never reaches Home`);
  }
  assert.ok(communityRequests.length && communityRequests.every(Boolean), 'every member query asks the server to leave out hidden profiles');
  const adminBrief = await brief(records(), 'admin');
  const admin = renderHome(adminBrief, { id: ME, user_id: AUTH, role: 'admin' });
  assert.deepEqual(admin.sections, member.sections, 'an administrator sees exactly what a member with the same records sees');
  for (const secret of ['PRIVATE keynote shortlist', 'PRIVATE investor call', 'Quinn']) assert.doesNotMatch(admin.text, new RegExp(secret));
  assert.ok(!/Sam/.test(member.sections.find(s => s.key === 'capability_evidence').items.map(i => i.text).join(' ')), "another member's attempt is not shown as yours");

  // --- 2. Empty, signed out, another account ----------------------------------
  const emptyBrief = await brief(records({ empty: true }), null);
  const empty = renderHome(emptyBrief, { id: ME, user_id: AUTH });
  assert.equal(empty.count, 0, 'no evidence: nothing renders (Home hides the section)');
  assert.equal(empty.sections.length, 0);
  const partial = { ...memberBrief, sections: { ...memberBrief.sections, completed_work: [], needs_and_offers: [] } };
  assert.deepEqual(renderHome(partial, { id: ME }).sections.map(s => s.key), ['collaboration', 'capability_evidence'], 'empty sections are left out');
  assert.equal(renderHome(memberBrief, null).count, 0, 'signed out: nothing');
  assert.equal(renderHome(memberBrief, { id: 'someone-else' }).count, 0, "another account's brief: nothing");
  assert.equal(renderHome(null, { id: ME }).count, 0, 'no brief yet: nothing');

  // --- 4. No duplication ------------------------------------------------------
  const page = member.page;
  const home = JSON.parse(JSON.stringify(page.StartDailyDigest.homeSuggestions({ ownProjectIds: [] })));
  const evidenceIds = new Set(member.sections.length ? ['collaboration', 'capability_evidence', 'needs_and_offers', 'completed_work'].flatMap(k => memberBrief.sections[k].map(i => i.id)) : []);
  const shown = [home.person?.id, ...home.joinIn.map(i => i.id)].filter(Boolean);
  assert.ok(shown.every(id => !evidenceIds.has(id)), "Home's other sections never show these items");
  const css = fs.readFileSync(path.join(root, 'assets/css/command-dashboard.css'), 'utf8');
  assert.match(css, /body\[data-destination="home"\] #network-reflection \{ display:none!important; \}/, 'desktop: the Next steps panel is hidden on Home');
  assert.match(css, /html body\.mobile-surface-you #network-reflection,/, 'phones: the panel is hidden on Home (the "you" surface)');
  const nav = fs.readFileSync(path.join(root, 'assets/js/mobile-nav.js'), 'utf8');
  assert.match(nav, /home: \(\) => \{\s*setMobileSurface\('you'\)/, 'phone Home is the "you" surface');
  const digest = fs.readFileSync(path.join(root, 'assets/js/start-daily-digest.js'), 'utf8');
  for (const key of ['capability_evidence', 'needs_and_offers', 'completed_work', 'collaboration']) {
    assert.match(digest, new RegExp(`var SECTIONS = \\[[\\s\\S]*key: '${key}'`), `Explore/Network panel keeps ${key}`);
  }
  const homeView = fs.readFileSync(path.join(root, 'assets/js/home-view.js'), 'utf8');
  assert.match(homeView, /data-home="signals"[^>]*hidden/, 'the Home section starts hidden');
  assert.match(homeView, /el\.hidden = count === 0/, 'and stays hidden when empty');
  assert.doesNotMatch(homeView.slice(homeView.indexOf('function paintSignals'), homeView.indexOf('function paintSignals') + 900), /supabase|\.rpc\(|\.from\(/, 'Home reads nothing new');

  console.log('home signals: ok');
})().catch((error) => { console.error(error); process.exit(1); });
