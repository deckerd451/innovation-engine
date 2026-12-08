// Home is one question, at every width, for returning and new members,
// populated and empty:
//   1. Home shows the question alone: the heading, one input and Discover,
//      all on the first screen. No photograph, credit line, ways in, example
//      or search links, settings or other sections.
//   2. Waiting on you is at the top of Inbox (only when something is
//      waiting) and counted in the Inbox badge.
//   3. Your work is in You: your activity when there are records, your
//      projects when there are projects; empty parts stay hidden.
//   4. #444 is unchanged: a proposed outcome is a Waiting on you row that
//      opens the collaboration (now in You) with Confirm focused.
// Screenshots of Home, Inbox and You go to outDir.
//
//   node scripts/tests/browser/run-home-layout.mjs [outDir]
import fs from 'node:fs';
import path from 'node:path';
import { appHarness } from './helpers/app-harness.mjs';

const out = path.resolve(process.argv[2] || '/tmp/ie-home-layout');
fs.mkdirSync(out, { recursive: true });
const fail = msg => { throw new Error(msg); };

// kind: 'returning' (records, nothing pending), 'returning-attention'
// (a collaborator's proposed outcome and an inbound request), 'returning-empty'
// (projects, no records), 'new' (no projects or connections).
// Page code is built only from these fixed literals.
const KIND_LITERAL = { returning: "'returning'", 'returning-attention': "'returning-attention'", 'returning-empty': "'returning-empty'", new: "'new'" };
const seed = kind => `(async () => {
  const kind = ${KIND_LITERAL[kind]};
  const db = window.supabase.__db;
  const me = window.currentUserProfile.id;
  const sam = '33333333-3333-4333-8333-333333333333';
  const day = 86400000, ago = d => new Date(Date.now() - d * day).toISOString();
  const returning = kind !== 'new';
  if (kind === 'new') {
    db.connections.length = 0;
    if (db.project_members) db.project_members.length = 0;
    db.projects.forEach(p => { if (String(p.creator_id) === String(me)) p.creator_id = sam; });
  }
  if (kind === 'returning' || kind === 'returning-attention') {
    db.capability_attempts.push({ id: 'attempt-me', capability_id: '99999999-0000-4000-8000-000000000002', member_id: me, project_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', task_ids: ['eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'], outcome_status: 'in_progress', verification_status: 'self_reported', updated_at: ago(1) });
    const task = db.project_tasks.find(t => t.id === 'dddddddd-dddd-4ddd-8ddd-dddddddddddd');
    Object.assign(task, { owner_id: me, status: 'done', completed_at: ago(2) });
  }
  const collaborating = kind === 'returning' || kind === 'returning-attention';
  if (collaborating) db.hpoe_opt_in = [{ user_id: window.currentUserProfile.user_id }];
  window.__collab = { confirmed: false, calls: [] };
  const rpc = window.supabase.rpc.bind(window.supabase);
  window.supabase.rpc = async (name, args) => {
    const row = { id: 'col-1', incoming: false, recipe: 'garden', phase: 'started', own_confirmed: true, jointly_confirmed: true, peer_profile_id: sam };
    const answers = {
      get_my_community_intents: { success: true, intents: [] },
      hpoe_status: [{ eligible: true, enrolled: collaborating, pending: false }],
      hpoe_my_collaborations: collaborating ? [row] : [],
      // returning: the member's own step (record an outcome); with attention:
      // Sam proposed one for the member to confirm.
      hpoe_my_reusable_outcomes: kind === 'returning-attention' ? [{ proposal_id: 'p1', collaboration_id: 'col-1', kind: 'asset', description: 'PAIR-PRIVATE', own_proposal: false, confirmed: window.__collab.confirmed, own_reuse: false, joint_reuse: false }] : [],
      get_nearify_authorization_status: { status: 'not_linked' },
    };
    if (name === 'hpoe_change_reusable_outcome') { window.__collab.calls.push(args); window.__collab.confirmed = true; return { data: null, error: null }; }
    return name in answers ? { data: answers[name], error: null } : rpc(name, args);
  };
  if (kind !== 'returning-attention') {
    window.getStartSequenceData = async () => ({ immediate_actions: {} });
    setTimeout(() => window.dispatchEvent(new CustomEvent('total-unread-messages-updated', { detail: { count: 0 } })), 50);
  }
  window.HPOECollaborationPilot = true;
  window.HPOEReusableOutcomes = true;
  window.HomeView.clear(); window.HomeView.show();
  await window.StartDailyDigest.renderNetworkReflection(window.currentUserProfile);
  return true;
})()`;

// A selector as a JavaScript string literal for the page, with the
// characters that could end the literal or a script escaped.
const UNSAFE = { '<': '\\u003C', '>': '\\u003E', '/': '\\u002F', '\u2028': '\\u2028', '\u2029': '\\u2029' };
const literal = text => JSON.stringify(String(text)).replace(/[<>/\u2028\u2029]/g, ch => UNSAFE[ch]);
const visible = sel => `(() => { const el = document.querySelector(${literal(sel)}); return !!el && !el.closest('[hidden]') && el.getClientRects().length > 0; })()`;
const home = `(() => {
  const root = document.querySelector(innerWidth >= 1024 ? '#cd-home' : '#mobile-you-content');
  const shown = [...root.querySelectorAll('.home-grid > [data-home]')].filter(el => !el.hidden && el.getClientRects().length).map(el => el.dataset.home);
  const goal = root.querySelector('[data-home=goal]');
  const r = el => el?.getBoundingClientRect();
  const button = goal?.querySelector('form button');
  return {
    // Your work and Waiting on you wait off-stage (hidden) until You or Inbox opens.
    shown, extras: [...root.querySelectorAll('.xp-hero-art, .xp-ways, [data-idea-example], [data-idea-search], [data-participation-settings], .home-collaboration')].filter(el => !el.closest('.home-offstage')).length,
    inputs: [...root.querySelectorAll('input, textarea, select')].filter(el => el.getClientRects().length).map(el => el.id),
    buttons: [...goal.querySelectorAll('form button')].map(b => b.textContent.trim()),
    firstScreen: !!button && r(button).bottom <= innerHeight && r(goal.querySelector('#home-idea-title')).top >= 0,
  };
})()`;

const app = await appHarness();
const report = [];
const shot = async name => { const s = await app.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(s.data, 'base64')); };
try {
  for (const [width, height] of [[1440, 900], [1024, 768], [768, 1024], [390, 844]]) {
    for (const kind of ['returning', 'returning-attention', 'returning-empty', 'new']) {
      const tag = `${kind} @ ${width}`;
      await app.load(width, height);
      await app.evaluate(seed(kind));
      await app.sleep(1200);
      // 1. Home is the question alone.
      const h = await app.evaluate(home);
      if (h.shown.join() !== 'goal') fail(`${tag}: Home shows ${h.shown.join(', ')}`);
      if (h.extras) fail(`${tag}: ${h.extras} extra element(s) on Home`);
      if (h.inputs.join() !== 'home-idea-input') fail(`${tag}: Home inputs ${h.inputs.join(', ')}`);
      if (JSON.stringify(h.buttons) !== '["Discover"]') fail(`${tag}: form buttons ${h.buttons}`);
      if (!h.firstScreen) fail(`${tag}: the question and Discover are not on the first screen`);
      await shot(`${kind}-${width}-home`);
      // 2. Inbox badge and Waiting on you.
      const waiting = kind === 'returning-attention';
      await app.wait(`(document.getElementById('app-nav-inbox-badge')?.hidden === ${!waiting})`, `${tag}: Inbox badge ${waiting ? 'shown' : 'hidden'}`, 8000);
      await app.evaluate(`window.AppNav.go('inbox'); true`);
      await app.sleep(600);
      const inboxShows = await app.evaluate(visible('#messages-modal .home-waiting [data-home=attention]'));
      if (inboxShows !== waiting) fail(`${tag}: Waiting on you in Inbox is ${inboxShows ? 'shown' : 'hidden'}`);
      if (waiting) {
        const text = await app.evaluate(`document.querySelector('#messages-modal [data-home=attention]').innerText`);
        if (!/^Waiting on you/.test(text)) fail(`${tag}: Waiting on you heading ${text.slice(0, 60)}`);
        await shot(`${kind}-${width}-inbox`);
      }
      // 3. Your work in You.
      await app.evaluate(`window.AppNav.go('you'); true`);
      await app.wait(`document.querySelector('#profile-modal .home-work')`, `${tag}: Your work in You`, 8000);
      await app.sleep(600);
      const work = await app.evaluate(`JSON.stringify({ signals: ${visible('#profile-modal [data-home=signals]')}, mine: ${visible('#profile-modal [data-home=mine]')}, title: ${visible('#profile-modal #home-work-title')} })`).then(JSON.parse);
      if (!work.title) fail(`${tag}: Your work has no visible title`);
      if (work.signals !== (kind === 'returning' || kind === 'returning-attention')) fail(`${tag}: Your activity ${work.signals ? 'shown' : 'hidden'}`);
      if (work.mine !== (kind !== 'new')) fail(`${tag}: Your projects ${work.mine ? 'shown' : 'hidden'}`);
      await app.evaluate(`document.querySelector('#profile-modal .home-work').scrollIntoView({ block: 'start' }); true`);
      await app.sleep(200);
      await shot(`${kind}-${width}-you`);
      // 4. #444 unchanged: from Inbox, Confirm focused in You.
      if (waiting) {
        await app.evaluate(`window.AppNav.go('inbox'); true`);
        await app.sleep(400);
        const row = `document.querySelector('#messages-modal [data-home=attention] [data-attention-collaboration]')`;
        const text = await app.evaluate(`${row}?.closest('.home-row')?.innerText || ''`);
        if (!/proposed an outcome of "Explore a small community garden"\. Confirm it if you agree\./.test(text) || !text.includes('Review the outcome')) fail(`${tag}: #444 row ${text}`);
        await app.evaluate(`${row}.click(); true`);
        await app.wait(`document.body.dataset.destination === 'you' && document.activeElement?.textContent === 'Confirm outcome and agree to reuse together'`, `${tag}: #444 opens in You with Confirm focused`);
      }
      await app.evaluate(`window.AppNav.go('home'); true`);
      await app.sleep(300);
      report.push(`${tag}: Home is the question alone; Inbox ${waiting ? 'shows Waiting on you' : 'has nothing waiting'}; Your work: ${[work.signals && 'activity', work.mine && 'projects'].filter(Boolean).join(', ') || 'settings only'}`);
    }
  }
  const ours = app.errors.filter(e => /home-view\.js|start-daily-digest\.js|hpoe-collaboration\.js|app-nav\.js|profile\.js/.test(e));
  if (ours.length) fail('page errors: ' + ours.join(' | '));
  console.log(report.map(r => '  ok  ' + r).join('\n'));
  console.log(`Home layout (browser): ${report.length} layouts passed; screenshots in ${out}`);
} finally {
  await app.close();
}
