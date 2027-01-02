// "Your activity" (on Home) in the real app (headless Chrome, fake backend).
//
//   node scripts/tests/browser/run-home-signals.mjs [outDir]
//
// Serves this repository locally with the test-only fake client (no
// production service is contacted) and checks, at desktop and phone widths:
//   - a member with records sees "Your activity" on Home, after the question,
//     with collaborations, Capability Memory, requests and offers and finished
//     work, each item labelled by where it comes from; You doesn't repeat it
//   - the Next steps panel is not on screen on Home or You, so nothing is
//     shown twice
//   - desktop Network still shows the same sections in the Next steps panel,
//     and Home's section is not on screen there
//   - another member's private playbook, attempt and finished task, and a
//     hidden profile, never appear; an administrator sees the same as a member
//   - with no records the section stays hidden; signed out there is no Home
// Screenshots are written to outDir. Requires Google Chrome.
import fs from 'node:fs';
import path from 'node:path';
import { appHarness } from './helpers/app-harness.mjs';

const out = path.resolve(process.argv[2] || '/tmp/ie-home-signals');
fs.mkdirSync(out, { recursive: true });

// Seeds the fake backend with the member's own records and other members'
// private ones, makes the RPCs answer as the server would (own rows only),
// then regenerates the brief exactly as the app does.
const seed = (withRecords, role) => `(async () => {
  const db = window.supabase.__db;
  const me = window.currentUserProfile.id;
  const day = 86400000, ago = d => new Date(Date.now() - d * day).toISOString();
  const riley = '44444444-4444-4444-8444-444444444444', dana = '22222222-2222-4222-8222-222222222222', sam = '33333333-3333-4333-8333-333333333333';
  window.currentUserProfile.role = ${role === 'admin' ? "'admin'" : 'null'};
  db.community.push({ id: 'quinn-hidden', user_id: 'auth-quinn', name: 'Quinn (hidden fixture)', skills: ['Public speaking'], interests: [], is_hidden: true });
  db.capability_packages.push({ id: 'pkg-riley-secret', project_id: null, creator_id: riley, title: 'SECRET keynote plan', goal: 'Hackathon speakers', summary: 'Private', steps: [], tools: [], constraints: {}, permission_mode: 'private', evidence_status: 'untested', version: 1, updated_at: ago(1) });
  db.project_tasks.push({ id: 'task-dana-secret', project_id: '${'cccccccc-cccc-4ccc-8ccc-cccccccccccc'}', title: 'SECRET investor call', owner_id: dana, status: 'done', completed_at: ago(1), created_at: ago(9) });
  if (${withRecords}) {
    db.capability_attempts.push({ id: 'attempt-me', capability_id: '99999999-0000-4000-8000-000000000002', member_id: me, project_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', task_ids: ['eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'], outcome_status: 'in_progress', verification_status: 'self_reported', updated_at: ago(1) });
    const task = db.project_tasks.find(t => t.id === 'dddddddd-dddd-4ddd-8ddd-dddddddddddd');
    Object.assign(task, { owner_id: me, status: 'done', completed_at: ago(2) });
  }
  const rpc = window.supabase.rpc.bind(window.supabase);
  window.supabase.rpc = async (name, args) => {
    const answers = {
      get_my_community_intents: { success: true, intents: ${withRecords} ? [{ id: 'intent-1', intent_type: 'seeking', subject_label: 'Public speaking', statement: 'Coach for a talk', visibility: 'private', starts_at: ago(3), expires_at: null, active: true }] : [] },
      hpoe_status: [{ eligible: true, enrolled: ${withRecords}, pending: false }],
      hpoe_my_collaborations: ${withRecords} ? [{ id: 'col-1', incoming: false, recipe: 'garden', phase: 'started', own_confirmed: true, jointly_confirmed: true, peer_profile_id: sam }] : [],
      hpoe_my_reusable_outcomes: [],
      get_nearify_authorization_status: { status: 'not_linked' },
    };
    return name in answers ? { data: answers[name], error: null } : rpc(name, args);
  };
  window.HPOECollaborationPilot = true;
  window.HPOEReusableOutcomes = true;
  await window.StartDailyDigest.renderNetworkReflection(window.currentUserProfile);
  return true;
})()`;

const fail = msg => { throw new Error(msg); };

// Whether an element is really on screen. Fixed expressions only: no page code
// is built from variable strings.
const visibleCheck = `window.__ieOnScreen = el => { if (!el) return false; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return !el.closest('[hidden]') && cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0; }; true`;
const ON_SCREEN = {
  '.home-signals': `window.__ieOnScreen(document.querySelector('.home-signals'))`,
  '#network-reflection': `window.__ieOnScreen(document.getElementById('network-reflection'))`,
};
const onScreen = sel => ON_SCREEN[sel] || fail(`unknown selector ${sel}`);
// Your activity is open on Home, its own section after Your steps.
const signalsText = `document.querySelector('.home-signals')?.innerText || ''`;

const app = await appHarness();
const results = [];
try {
  for (const [width, height, layout] of [[1280, 900, 'desktop'], [390, 844, 'phone']]) {
    // Member with records.
    await app.load(width, height);
    await app.evaluate(seed(true, null));
    await app.evaluate(visibleCheck);
    await app.wait(`document.querySelector('.home-signals') && !document.querySelector('.home-signals').hidden`, `${layout}: Your activity built`);
    await app.evaluate(`document.querySelector('.home-signals').scrollIntoView({block:'start'}); true`);
    await app.sleep(300);
    if (!await app.evaluate(onScreen('.home-signals'))) fail(`${layout}: Your activity is not on screen`);
    if (await app.evaluate(`document.querySelector('.home-activity-disclosure').open`)) fail(`${layout}: activity history is expanded by default`);
    if (!await app.evaluate(`window.__ieOnScreen(document.querySelector('[data-home-active-collaboration] .ie-brief-action'))`)) fail(`${layout}: actionable collaboration is not directly reachable`);
    await app.evaluate(`document.querySelector('.home-activity-disclosure > summary').click(); true`);
    const text = await app.evaluate(signalsText);
    for (const expected of ['Your collaborations', 'Capability Memory', 'Your requests and offers', 'Work you finished',
      'First action confirmed by both · no outcome yet', 'Self-reported · in progress', 'Your request · matches are listed skills, not verified', 'Marked done by your project team · not verified']) {
      if (!text.toLowerCase().includes(expected.toLowerCase())) fail(`${layout}: missing "${expected}"`);
    }
    for (const secret of ['SECRET keynote plan', 'SECRET investor call', 'Quinn']) if (text.includes(secret)) fail(`${layout}: ${secret} leaked into Your activity`);
    if (await app.evaluate(onScreen('#network-reflection'))) fail(`${layout}: the Next steps panel is on screen on Home (duplicate)`);
    const shot = await app.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(out, `home-signals-${layout}.png`), Buffer.from(shot.data, 'base64'));
    await app.evaluate(`window.AppNav.go('you'); true`);
    await app.sleep(600);
    if (await app.evaluate(`!!document.querySelector('#profile-modal .home-signals')`)) fail(`${layout}: You repeats Your activity`);
    if (await app.evaluate(onScreen('#network-reflection'))) fail(`${layout}: the Next steps panel is on screen in You (duplicate)`);
    await app.evaluate(`window.AppNav.go('home'); true`);
    results.push(`${layout}: Home shows Your activity (4 sections, labelled); not repeated in You; Next steps panel not on screen`);

    if (layout === 'desktop') {
      await app.evaluate(`window.AppNav.go('explore'); true`);
      await app.sleep(800);
      if (await app.evaluate(onScreen('.home-signals'))) fail('desktop Explore: Home section still on screen');
      if (await app.evaluate(onScreen('#network-reflection'))) fail('desktop Explore: duplicate Next steps panel shown');
      await app.evaluate(`window.AppNav.openNetwork(); true`);
      await app.sleep(800);
      if (!await app.evaluate(onScreen('#network-reflection'))) fail('desktop Network: Next steps panel not shown');
      const panel = await app.evaluate(`document.getElementById('network-reflection-brief')?.innerText || ''`);
      for (const expected of ['Capability Memory', 'Your requests and offers', 'Work you finished', 'Your collaborations']) if (!panel.toLowerCase().includes(expected.toLowerCase())) fail(`desktop Network panel: missing ${expected}`);
      const exploreShot = await app.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(out, 'explore-panel-desktop.png'), Buffer.from(exploreShot.data, 'base64'));
      results.push('desktop Network: Next steps panel keeps the sections; Explore and Home do not duplicate the panel');
      await app.evaluate(`window.AppNav.go('home'); try { sessionStorage.removeItem('app-destination'); } catch (_) {} true`);
    }

    // Administrator with the same records: identical content.
    await app.load(width, height);
    await app.evaluate(seed(true, 'admin'));
    await app.wait(`document.querySelector('.home-signals') && !document.querySelector('.home-signals').hidden`, `${layout}: admin Your activity`);
    await app.sleep(300);
    await app.evaluate(`document.querySelector('.home-activity-disclosure > summary').click(); true`);
    const adminText = await app.evaluate(signalsText);
    if (adminText !== text) fail(`${layout}: administrator sees different content than a member`);
    results.push(`${layout}: administrator sees the same content as a member; no other member's private records`);

    // No records: hidden.
    await app.load(width, height);
    await app.evaluate(seed(false, null));
    await app.sleep(1500);
    if (!await app.evaluate(`document.querySelector('.home-signals')?.hidden === true`)) fail(`${layout}: empty Your activity is not hidden`);
    results.push(`${layout}: no records → section hidden`);

    // Signed out: no Home.
    await app.evaluate(`window.dispatchEvent(new CustomEvent('user-logged-out')); true`);
    await app.sleep(300);
    if (await app.evaluate(`Boolean(document.querySelector('.home-signals'))`)) fail(`${layout}: Home remains after signing out`);
    results.push(`${layout}: signed out → no Home section`);
  }
  // Only errors from the files this change touches fail the run; the
  // harness's fake client trips unrelated realtime checks elsewhere.
  const ours = app.errors.filter(e => /home-view\.js|start-daily-digest\.js|daily-brief-engine\.js|evidence-adapter\.js/.test(e));
  if (ours.length) fail('page errors: ' + ours.join(' | '));
  const others = [...new Set(app.errors.map(e => e.split('\n')[0]))];
  if (others.length) console.log('  note: unrelated page errors from the fake client: ' + others.join(' | '));
  console.log(results.map(r => '  ok  ' + r).join('\n'));
  console.log(`Home signals (browser): all checks passed; screenshots in ${out}`);
} finally {
  await app.close();
}
