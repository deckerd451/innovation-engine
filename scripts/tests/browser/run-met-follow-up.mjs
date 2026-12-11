// Inbox, Waiting on you: "You met <First L.> at <event>." the day after a
// Nearify event, from People you met (the server applies both members'
// Nearify choices). One row per person, at most two, after what others are
// waiting on, with Connect (an ordinary request) and Not now (remembered).
// Home shows the question first and a line that something is waiting. Screenshots of Inbox go to outDir.
//
//   node scripts/tests/browser/run-met-follow-up.mjs [outDir]
import fs from 'node:fs';
import path from 'node:path';
import { appHarness } from './helpers/app-harness.mjs';

const out = path.resolve(process.argv[2] || '/tmp/ie-met-follow-up');
fs.mkdirSync(out, { recursive: true });
const fail = msg => { throw new Error(msg); };

// mode: 'met' (one person met yesterday who lists what the member asked for),
// 'old' (met 12 days ago), 'none' (Nearify returns nothing). Fixed literals only.
const MODE = { met: "'met'", old: "'old'", none: "'none'" };
const seed = mode => `(async () => {
  const mode = ${MODE[mode]};
  const db = window.supabase.__db;
  const me = String(window.currentUserProfile.id);
  const linked = new Set(db.connections.flatMap(c => [String(c.from_user_id), String(c.to_user_id)]));
  const peer = db.community.find(p => String(p.id) !== me && !linked.has(String(p.id)) && !p.is_hidden && String(p.name || '').trim());
  peer.skills = 'React, product design';
  window.__peer = { id: String(peer.id), first: String(peer.name).trim().split(/\\s+/)[0] };
  const day = 86400000;
  const at = new Date(Date.now() - (mode === 'old' ? 12 : 1) * day).toISOString();
  const peers = mode === 'none' ? [] : [{ event_id: 'ev-st', event_name: 'Show & Tell', occurred_at: at,
    peers: [{ edge_id: 'e1', community_id: peer.id, name: 'X', signal_type: 'qr_confirmed', status: 'suggested', occurred_at: at }] }];
  window.__sent = [];
  window.CollaborationConcierge = { sendInvite: async (id, name, reason) => { window.__sent.push({ id: String(id), name, reason }); return { success: true }; } };
  const rpc = window.supabase.rpc.bind(window.supabase);
  window.supabase.rpc = async (name, args) => {
    const answers = {
      get_nearify_event_peers: { success: true, community_id: me, events: peers },
      get_my_community_intents: { success: true, intents: [{ id: 'i1', intent_type: 'seeking', subject_label: 'React', active: true, starts_at: new Date(Date.now() - 30 * day).toISOString(), visibility: 'private' }] },
      get_nearify_authorization_status: { status: 'authorized' },
    };
    return name in answers ? { data: answers[name], error: null } : rpc(name, args);
  };
  window.getStartSequenceData = async () => ({ immediate_actions: {} });
  setTimeout(() => window.dispatchEvent(new CustomEvent('total-unread-messages-updated', { detail: { count: 0 } })), 50);
  window.HomeView.clear(); window.HomeView.show();
  await window.StartDailyDigest.renderNetworkReflection(window.currentUserProfile);
  return true;
})()`;

const rows = `JSON.stringify([...document.querySelectorAll('#messages-modal [data-home=attention] .home-row')].map(li => ({ text: li.querySelector('span')?.textContent || '', buttons: [...li.querySelectorAll('button')].map(b => b.textContent.trim()) })))`;
const homeShown = `(() => { const root = document.querySelector(innerWidth >= 1024 ? '#cd-home' : '#mobile-you-content'); return [...root.querySelectorAll('.home-grid > [data-home]')].filter(el => !el.hidden && el.getClientRects().length).map(el => el.dataset.home).join(); })()`;

const app = await appHarness();
const report = [];
const shot = async name => { const s = await app.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(s.data, 'base64')); };
try {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    // 1. Met yesterday: one row with the reason, Connect and Not now; the badge counts it.
    await app.load(width, height);
    await app.evaluate(seed('met'));
    await app.sleep(1200);
    await app.wait(`(${homeShown}).split(',')[0] === 'goal' && (${homeShown}).split(',').includes('waitline')`, `${width}: Home shows the question first, then that something is waiting`, 8000)
      .catch(async () => fail(`${width}: Home shows ${await app.evaluate(homeShown)}`));
    await app.wait(`document.getElementById('app-nav-inbox-badge')?.hidden === false`, `${width}: the Inbox badge counts the row`, 8000);
    await app.evaluate(`window.AppNav.go('inbox'); true`);
    await app.sleep(600);
    const first = JSON.parse(await app.evaluate(rows));
    const peer = await app.evaluate(`JSON.stringify(window.__peer)`).then(JSON.parse);
    if (first.length !== 1) fail(`${width}: expected one row, got ${JSON.stringify(first)}`);
    // A stranger is "First L." (or just the first name when there is no last name).
    const expected = new RegExp(`^You met ${peer.first}( [A-Z]\\.)? at Show & Tell\\. They list React, which you asked for \\(not verified\\)\\.$`);
    if (!expected.test(first[0].text)) fail(`${width}: row text ${first[0].text}`);
    if (JSON.stringify(first[0].buttons) !== '["Connect","Not now"]') fail(`${width}: buttons ${first[0].buttons}`);
    await shot(`met-${width}-inbox`);
    // Connect sends an ordinary request and the row leaves.
    await app.evaluate(`document.querySelector('#messages-modal [data-met-connect]').click(); true`);
    await app.wait(`!document.querySelector('#messages-modal [data-met-connect]')`, `${width}: the row leaves after Connect`, 5000);
    const sent = await app.evaluate(`JSON.stringify(window.__sent)`).then(JSON.parse);
    if (sent.length !== 1 || sent[0].id !== peer.id || sent[0].reason !== 'You met at Show & Tell') fail(`${width}: request ${JSON.stringify(sent)}`);
    await app.wait(`document.getElementById('app-nav-inbox-badge')?.hidden === true`, `${width}: the badge clears`, 5000);

    // 2. Not now: the row leaves and stays gone after the brief is rebuilt.
    await app.load(width, height);
    await app.evaluate(`localStorage.clear(); true`);
    await app.evaluate(seed('met'));
    await app.sleep(1200);
    await app.evaluate(`window.AppNav.go('inbox'); true`);
    await app.sleep(600);
    await app.evaluate(`document.querySelector('#messages-modal [data-met-skip]').click(); true`);
    await app.wait(`!document.querySelector('#messages-modal [data-met-skip]')`, `${width}: Not now removes the row`, 5000);
    await app.evaluate(seed('met'));
    await app.sleep(1200);
    if (JSON.parse(await app.evaluate(rows)).length !== 0) fail(`${width}: a set-aside person came back`);

    // 3. Older than a week, or nothing from Nearify: no row, no badge.
    for (const mode of ['old', 'none']) {
      await app.load(width, height);
      await app.evaluate(`localStorage.clear(); true`);
      await app.evaluate(seed(mode));
      await app.sleep(1200);
      await app.evaluate(`window.AppNav.go('inbox'); true`);
      await app.sleep(600);
      if (JSON.parse(await app.evaluate(rows)).length !== 0) fail(`${width}: ${mode}: unexpected row`);
      if (await app.evaluate(`document.getElementById('app-nav-inbox-badge')?.hidden === false`)) fail(`${width}: ${mode}: badge shown`);
    }
    report.push(`${width}: one row with the reason and the member's own request; Connect sends one ordinary request; Not now is remembered; a week-old meeting and an empty result show nothing; Home unchanged`);
  }
  const ours = app.errors.filter(e => /home-view\.js|start-daily-digest\.js|daily-brief-engine\.js|app-nav\.js/.test(e));
  if (ours.length) fail('page errors: ' + ours.join(' | '));
  console.log(report.map(r => '  ok  ' + r).join('\n'));
  console.log(`Met follow-up (browser): all checks passed; screenshots in ${out}`);
} finally {
  await app.close();
}
