// Home's one next step, and the member's own record behind it, in the real
// app (headless Chrome, fake backend).
//
//   node scripts/tests/browser/run-home-signals.mjs [outDir]
//
// Serves this repository locally with the test-only fake client (no
// production service is contacted) and checks, at desktop and phone widths:
//   - a member with an actionable collaboration sees one next step on Home,
//     and it opens that collaboration on its own page, where
//     one press of "We’ve started" records it and Home moves on
//   - the activity dashboard, report, endorsements and network statistics are
//     gone, not hidden
//   - the evidence behind them still has every section, each item labelled by
//     where it comes from; desktop Network shows it in the Next steps panel,
//     and Home, Explore and You don't repeat it
//   - another member's private playbook, attempt and finished task, and a
//     hidden profile, never appear; an administrator sees the same as a member
//   - with no actionable collaboration there is no section; signed out, no Home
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
  // Enrolled members have an opt-in on record; Settings reads it.
  db.hpoe_opt_in = ${withRecords} ? [{ user_id: window.currentUserProfile.user_id }] : [];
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
  window.HomeView.clear(); window.HomeView.show();
  await window.StartDailyDigest.renderNetworkReflection(window.currentUserProfile);
  return true;
})()`;

const fail = msg => { throw new Error(msg); };
const panelShown = `!!document.getElementById('network-reflection')?.getClientRects().length`;

// The retired activity dashboard must be absent from the DOM. The existing
// permission-filtered brief and collaboration detail remain authoritative.
const evidence = `(() => {
  const slot = document.createElement('div');
  window.StartDailyDigest.renderHomeSignals(slot);
  return slot.textContent;
})()`;
const next = `document.querySelector('[data-home=next] .home-next-action')`;
const retired = `!document.querySelector('.home-signals,.home-activity-disclosure,#network-reflection-download,#endorsements-modal,#network-stats-modal') && !window.StartDailyDigest.downloadNetworkReport && !window.EnhancedStartUI.downloadReport && !window.openEndorsementsModal && !window.openNetworkStatsModal`;

const app = await appHarness();
const results = [];
try {
  for (const [width, height, layout] of [[1280, 900, 'desktop'], [390, 844, 'phone']]) {
    await app.load(width, height);
    await app.evaluate(seed(true, null));
    await app.wait(next, 'one next action');
    if (!await app.evaluate(retired)) fail('retired features are still reachable: ' + layout);
    const text = await app.evaluate(evidence);
    for (const label of ['Your collaborations', 'Capability Memory', 'Your requests and offers', 'Work you finished',
      'First action confirmed by both · no outcome yet', 'Self-reported · in progress', 'Your request · matches are listed skills, not verified', 'Marked done by your project team · not verified']) {
      if (!text.toLowerCase().includes(label.toLowerCase())) fail(layout + ': missing evidence ' + label);
    }
    for (const secret of ['SECRET keynote plan', 'SECRET investor call', 'Quinn']) if (text.includes(secret)) fail(layout + ': private record leaked');
    if (!await app.evaluate(`document.querySelectorAll('[data-home=next] button').length === 1 && document.querySelector('[data-home=next]').textContent.includes('Explore a small community garden') && document.querySelector('.home-next-action').textContent === 'Record outcome'`)) fail(layout + ': not a single actionable collaboration');
    if (await app.evaluate(panelShown)) fail(layout + ': the Next steps panel is on screen on Home (duplicate)');
    const shot = await app.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(out, 'home-next-' + layout + '.png'), Buffer.from(shot.data, 'base64'));
    await app.evaluate(`document.querySelector('.home-next-action').click(); true`);
    await app.wait(`document.body.dataset.destination === 'home' && document.querySelector('.collab-page[open] details[open]')`, 'the collaboration opens over Home');
    await app.evaluate(`document.querySelector('.collab-page .collab-close').click(); true`);
    await app.wait(`!document.querySelector('.collab-page[open]') && document.activeElement?.classList.contains('home-next-action')`, 'closing returns to the button that opened it');

    // Escape closes it too, although the app has its own Escape shortcut.
    await app.evaluate(`document.querySelector('.home-next-action').click(); true`);
    await app.wait(`document.querySelector('.collab-page[open] details[open]')`, 'open again');
    for (const type of ['keyDown', 'keyUp']) await app.send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await app.wait(`!document.querySelector('.collab-page[open]')`, 'Escape closes the collaboration');

    // Closed and reopened at once: the late close event belongs to the old
    // page, so the new one still loads and still follows its own changes.
    await app.evaluate(`document.querySelector('.home-next-action').click(); true`);
    await app.wait(`document.querySelector('.collab-page[open] details[open]')`, 'open before a quick reopen');
    await app.evaluate(`(() => { // the server takes a moment, as a real one does
      const rpc = window.supabase.rpc;
      window.supabase.rpc = async (name, args) => { if (name === 'hpoe_my_collaborations') await new Promise(r => setTimeout(r, 200)); return rpc(name, args); };
      window.__quick = () => { window.supabase.rpc = rpc; };
      document.querySelector('.collab-page .collab-close').click(); document.querySelector('.home-next-action').click(); return true;
    })()`);
    await app.sleep(1000);
    if (!await app.evaluate(`document.querySelector('.collab-page').open && document.querySelector('.collab-page h2').textContent === 'Explore a small community garden' && !document.querySelector('.collab-page').textContent.includes('Opening…')`)) fail(layout + ': a quick reopen left the page unloaded');
    await app.evaluate(`window.__quick(); document.querySelector('.collab-page .collab-close').click(); true`);

    // Agreed but not started: Home's button opens only that collaboration, and
    // one press records the start.
    await app.evaluate(`(async () => {
      const rpc = window.supabase.rpc.bind(window.supabase);
      window.__start = { phase: 'accepted', calls: [] };
      const row = (id, recipe, phase) => ({ id, incoming: false, recipe, phase, own_confirmed: false, jointly_confirmed: false, peer_profile_id: '33333333-3333-4333-8333-333333333333' });
      window.supabase.rpc = async (name, args) => {
        if (name === 'hpoe_my_collaborations') return { data: [row('col-1', 'garden', window.__start.phase), row('col-2', 'workshop', 'declined')], error: null };
        if (name === 'hpoe_advance') { window.__start.calls.push(args); window.__start.phase = 'started'; return { data: null, error: null }; }
        return rpc(name, args);
      };
      window.HomeView.clear(); window.HomeView.show();
      await window.StartDailyDigest.renderNetworkReflection(window.currentUserProfile);
      return true;
    })()`);
    await app.wait(`${next}?.textContent === 'Open'`, 'the button says what it does');
    await app.evaluate(`${next}.click(); true`);
    const act = `document.querySelector('.collab-page[open] .collab-body > .home-action')`;
    await app.wait(`${act}?.textContent === 'We’ve started'`, 'one filled button on the page');
    const page = await app.evaluate(`document.querySelector('.collab-page').innerText`);
    if (!page.includes('Explore a small community garden') || !/With Sam/.test(page)) fail(layout + ': the page does not say what and with whom: ' + page);
    if (/coding session|fictional|211|delete my records|Remove for both/.test(page)) fail(layout + ': something else is on show: ' + page);
    if (!await app.evaluate(`(() => { const r = ${act}.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && document.querySelector('.collab-page').scrollWidth <= innerWidth; })()`)) fail(layout + ': the button is not on the first screen');
    await app.evaluate(`document.querySelectorAll('.toast,.toast-notification,.unified-network-notification,.synapse-notification').forEach(n => n.remove()); true`);
    let picture = await app.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(out, 'start-' + layout + '.png'), Buffer.from(picture.data, 'base64'));
    await app.evaluate(`${act}.click(); true`);
    await app.wait(`${act}?.textContent === 'We did the first step' && document.querySelector('.collab-page [role=status]').textContent.startsWith('Started.')`, 'it says it started and what comes next');
    const calls = await app.evaluate(`JSON.stringify(window.__start.calls.map(({ p_id, p_action }) => [p_id, p_action]))`);
    if (calls !== '[["col-1","start"]]') fail(layout + ': start recorded as ' + calls);
    await app.evaluate(`document.querySelector('.collab-page .collab-more').open = true; true`);
    picture = await app.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(out, 'started-more-' + layout + '.png'), Buffer.from(picture.data, 'base64'));
    await app.evaluate(`document.querySelector('.collab-page .collab-close').click(); window.AppNav.go('you'); true`);
    await app.wait(`document.querySelectorAll('#profile-modal .collab-list [data-open-collaboration]').length === 2`, 'You lists each on one line');
    await app.evaluate(`document.querySelector('.collab-list').scrollIntoView({ block: 'center' }); true`);
    picture = await app.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(out, 'you-' + layout + '.png'), Buffer.from(picture.data, 'base64'));
    if (/fictional|211|delete my records/.test(await app.evaluate(`document.querySelector('#profile-modal').innerText`))) fail(layout + ': You still holds what moved to Settings');
    await app.evaluate(`window.SettingsModal.open(); document.querySelector('#settings-collaboration summary').click(); true`);
    await app.wait(`/delete my records/.test(document.querySelector('#settings-collaboration').innerText)`, 'leaving is in Settings');
    await app.evaluate(`document.querySelector('#settings-collaboration').scrollIntoView(); true`);
    picture = await app.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(out, 'settings-' + layout + '.png'), Buffer.from(picture.data, 'base64'));
    await app.evaluate(`window.SettingsModal.close(); true`);
    if (await app.evaluate(panelShown)) fail(layout + ': the Next steps panel is on screen in You (duplicate)');
    results.push(layout + ': Home opens one collaboration, one press starts it, and You lists it on one line');
    await app.evaluate(`window.AppNav.go('home'); try { sessionStorage.removeItem('app-destination'); } catch (_) {} true`);
    results.push(layout + ': one next action opens existing collaboration; no activity dashboard, report, endorsement or network-statistics feature');

    // Retiring Home's dashboard removes a copy, not the record: desktop
    // Network still shows every section, and only Network does.
    if (layout === 'desktop') {
      await app.evaluate(`window.AppNav.go('explore'); true`);
      await app.sleep(800);
      if (await app.evaluate(panelShown)) fail('desktop Explore: duplicate Next steps panel shown');
      await app.evaluate(`window.AppNav.openNetwork(); true`);
      await app.sleep(800);
      if (!await app.evaluate(panelShown)) fail('desktop Network: Next steps panel not shown');
      const panel = await app.evaluate(`document.getElementById('network-reflection-brief')?.innerText || ''`);
      for (const label of ['Capability Memory', 'Your requests and offers', 'Work you finished', 'Your collaborations']) if (!panel.toLowerCase().includes(label.toLowerCase())) fail('desktop Network panel: missing ' + label);
      await app.evaluate(`window.AppNav.go('home'); try { sessionStorage.removeItem('app-destination'); } catch (_) {} true`);
      results.push('desktop Network: the Next steps panel keeps every section of the record');
    }

    // Administrator sees exactly the same permission-filtered evidence.
    await app.load(width, height);
    await app.evaluate(seed(true, 'admin'));
    await app.wait(next, 'admin next action');
    if (await app.evaluate(evidence) !== text) fail(layout + ': administrator sees different evidence');
    await app.load(width, height);
    await app.evaluate(seed(false, null));
    await app.sleep(1000);
    if (!await app.evaluate(`document.querySelector('[data-home=next]')?.hidden === true && !document.querySelector('.home-signals')`)) fail(layout + ': no actionable collaboration should mean no section');
    await app.evaluate(`window.dispatchEvent(new CustomEvent('user-logged-out')); true`);
    await app.sleep(200);
    if (await app.evaluate(`Boolean(document.querySelector('[data-home=next]'))`)) fail(layout + ': Home survives sign-out');
    results.push(layout + ': evidence stays permission-filtered; no empty or signed-out next action');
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
