// Home layout (Phase 2): one column in reading order, at every width, for
// returning and new members, populated and empty.
//   1. Section order. Returning: Needs your attention, the opening question,
//      Continue your projects, Your activity, Your next step, Ways to get
//      involved, the curiosity prompt. New members keep discovery first, with
//      Your activity after Continue your projects. No section is pushed to the
//      end (Your activity was, because the ordering list left it out).
//   2. DOM order equals visual order; sections are stacked in one column of
//      equal width; no gap over 48 px between sections (the two-column grid
//      left about 390 px on desktop).
//   3. Empty sections stay hidden; every shown section is named by its heading.
//   4. #444 is unchanged: a proposed outcome is a row in Needs your attention
//      that opens the collaboration with Confirm focused.
// Screenshots (first screen and scrolled) go to outDir.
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

const measure = `(() => {
  const grid = document.querySelector('.home-grid');
  const shown = [...grid.children].filter(el => el.dataset.home && !el.hidden && getComputedStyle(el).display !== 'none'); // the presentation's own sections (no data-home) keep their own spacing
  return {
    mode: document.querySelector('.home-view').dataset.homeMode,
    // The presentation's own sections (no data-home, e.g. its ways in) between Home's sections.
    extras: [...grid.children].filter(el => !el.dataset.home && !el.hidden && getComputedStyle(el).display !== 'none').map(el => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; }),
    dom: [...grid.children].filter(el => el.dataset.home).map(el => el.dataset.home), // the presentation's own additions carry no data-home
    parts: [...grid.querySelectorAll('[data-home=more] > .home-part')].filter(el => !el.hidden).map(el => el.dataset.home),
    sections: shown.map(el => { const r = el.getBoundingClientRect(); const label = document.getElementById(el.getAttribute('aria-labelledby') || '');
      return { home: el.dataset.home, top: r.top, bottom: r.bottom, left: Math.round(r.left), width: Math.round(r.width), labelled: !!label && !!label.textContent.trim() && el.contains(label) }; }),
  };
})()`;
// Harness-only notices from the fake client, hidden for screenshots only.
const clearToasts = `(() => { if (!document.getElementById('test-hide-toasts')) { const st = document.createElement('style'); st.id = 'test-hide-toasts'; st.textContent = '.toast,.toast-notification,.unified-network-notification,.synapse-notification{display:none!important}'; document.head.appendChild(st); } return true; })()`;
const scroller = `(() => { let el = document.querySelector('.home-view'); while (el && el !== document.body) { const cs = getComputedStyle(el); if (/(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight) return el; el = el.parentElement; } return document.scrollingElement; })()`;

// Launchpad: one order for everyone. Existing work sits inside "more".
const ORDER = {
  participating: ['goal', 'attention', 'steps', 'signals', 'more'],
  discover: ['goal', 'attention', 'steps', 'signals', 'more'],
};
// ready: the page expression that says the expected sections are shown;
// parts: what is shown inside "Already working on something?".
const EXPECT = {
  returning: { mode: 'participating', shown: ['goal', 'signals', 'more'], parts: ['mine', 'happening'],
    ready: "m.mode === 'participating' && ['goal', 'signals', 'more'].every(h => s.includes(h)) && ['mine', 'happening'].every(h => m.parts.includes(h))" },
  'returning-attention': { mode: 'participating', shown: ['goal', 'attention', 'signals', 'more'], parts: ['mine', 'happening'],
    ready: "m.mode === 'participating' && ['goal', 'attention', 'signals', 'more'].every(h => s.includes(h)) && ['mine', 'happening'].every(h => m.parts.includes(h))" },
  'returning-empty': { mode: 'participating', shown: ['goal', 'more'], parts: ['mine', 'happening'],
    ready: "m.mode === 'participating' && ['goal', 'more'].every(h => s.includes(h)) && ['mine', 'happening'].every(h => m.parts.includes(h))" },
  new: { mode: 'discover', shown: ['goal', 'more'], parts: ['happening'],
    ready: "m.mode === 'discover' && ['goal', 'more'].every(h => s.includes(h)) && m.parts.includes('happening')" },
};

const app = await appHarness();
const report = [];
try {
  for (const [width, height, layout] of [[1440, 900, 'desktop'], [1024, 768, 'desktop-narrow'], [768, 1024, 'tablet'], [390, 844, 'phone']]) {
    for (const kind of ['returning', 'returning-attention', 'returning-empty', 'new']) {
      const tag = `${kind} @ ${width}`;
      await app.load(width, height);
      await app.evaluate(seed(kind));
      const want = EXPECT[kind];
      await app.wait(`(() => { const m = ${measure}; const s = m.sections.map(x => x.home); return ${want.ready}; })()`, `${tag}: expected sections shown`, 20000);
      if (want.mode !== (await app.evaluate(measure)).mode) fail(`${tag}: mode`);
      await app.sleep(800);
      const m = await app.evaluate(measure);
      const shown = m.sections.map(s => s.home);

      // 1. Order: the full DOM order is the mode's list; shown sections follow it.
      if (JSON.stringify(m.dom) !== JSON.stringify(ORDER[m.mode])) fail(`${tag}: DOM order ${m.dom.join(',')}`);
      for (const h of want.shown) if (!shown.includes(h)) fail(`${tag}: ${h} not shown (${shown.join(',')})`);
      for (const h of want.parts) if (!m.parts.includes(h)) fail(`${tag}: ${h} not shown inside Already working on something? (${m.parts.join(',')})`);
      if (kind === 'returning-empty' && shown.includes('signals')) fail(`${tag}: empty Your activity is shown`);
      if (kind === 'new' && (shown.includes('signals') || m.parts.includes('mine') || shown.includes('attention'))) fail(`${tag}: a new member sees an empty section`);
      if (m.sections[0].home !== 'goal') fail(`${tag}: Discover is not first`);
      if (kind === 'returning-attention' && shown.includes('picked')) { /* allowed only if no inbound row */ }
      // 2. Visual order equals DOM order; one column; small gaps.
      for (let i = 1; i < m.sections.length; i++) {
        const a = m.sections[i - 1], b = m.sections[i];
        if (b.top < a.bottom - 1) fail(`${tag}: ${b.home} is beside or above ${a.home} (not one column)`);
        // Measured to the nearest edge, so a presentation section in between counts as content.
        const inBetween = m.extras.filter(x => x.top >= a.bottom - 1 && x.bottom <= b.top + 1);
        const edges = [a.bottom, ...inBetween.flatMap(x => [x.top, x.bottom]), b.top].sort((p, q) => p - q);
        const gap = Math.max(...edges.slice(1).map((e, k) => (k % 2 === 0 ? e - edges[k] : 0)));
        if (gap > (inBetween.length ? 80 : 48)) fail(`${tag}: ${Math.round(gap)} px gap between ${a.home} and ${b.home}`); // the presentation sets its ways in apart (56px margin)
      }
      // With the Experience Presentation the hero (the goal section) widens
      // for its photograph by design; the other sections keep a reading measure.
      const xpHero = await app.evaluate(`!!document.querySelector('.home-grid > [data-home="goal"].xp-hero')`);
      const aligned = m.sections.filter(s => !(xpHero && s.home === 'goal'));
      const lefts = new Set(m.sections.map(s => s.left)), widths = new Set(aligned.map(s => s.width));
      if (lefts.size !== 1 || widths.size !== 1) fail(`${tag}: sections differ in left/width ${[...lefts]}/${[...widths]}`);
      // 3. Every shown section is named by its own heading.
      for (const s of m.sections) if (!s.labelled) fail(`${tag}: ${s.home} has no heading naming it`);

      // 4. #444 unchanged.
      if (kind === 'returning-attention') {
        const row = `document.querySelector('[data-home=attention] [data-attention-collaboration]')`;
        const text = await app.evaluate(`${row}?.closest('.home-row')?.innerText || ''`);
        if (!/proposed an outcome of "Explore a small community garden"\. Confirm it if you agree\./.test(text) || !text.includes('Review the outcome')) fail(`${tag}: #444 row ${text}`);
        if (m.sections[1]?.home !== 'attention') fail(`${tag}: attention does not follow Discover`);
        await app.evaluate(`${row}.click(); true`);
        await app.wait(`document.activeElement?.textContent === 'Confirm outcome and agree to reuse together'`, `${tag}: #444 opens with Confirm focused`);
      }

      // Screenshots: first screen and the rest of the page.
      await app.evaluate(`window.__sc = ${scroller}; window.__sc.scrollTo(0, 0); ${clearToasts}`);
      await app.sleep(200);
      const total = await app.evaluate('window.__sc.scrollHeight');
      for (let y = 0, i = 0; y < total && i < 4; y += height - 80, i++) {
        await app.evaluate(`window.__sc.scrollTo(0, ${y}); ${clearToasts}`); await app.sleep(150);
        const shot = await app.send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(out, `${kind}-${width}-${i}.png`), Buffer.from(shot.data, 'base64'));
      }
      const maxGap = Math.max(0, ...m.sections.slice(1).map((s, i) => Math.round(s.top - m.sections[i].bottom)));
      report.push(`${tag}: ${m.mode}; ${shown.join(' > ')}; width ${[...widths][0]} px; largest gap ${maxGap} px; page ${total} px`);
    }
  }
  const ours = app.errors.filter(e => /home-view\.js|start-daily-digest\.js|hpoe-collaboration\.js/.test(e));
  if (ours.length) fail('page errors: ' + ours.join(' | '));
  console.log(report.map(r => '  ok  ' + r).join('\n'));
  console.log(`Home layout (browser): ${report.length} layouts passed; screenshots in ${out}`);
} finally {
  await app.close();
}
