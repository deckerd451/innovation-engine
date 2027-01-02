// The collaboration outcome workflow in the real app (headless Chrome, fake
// backend), as both participants. The member's own steps are in Your
// activity on Home; what others wait on is in Inbox (Waiting on you); the
// collaboration itself opens in You.
//   1. With the first action confirmed by both, Your activity shows "Record
//      what came out of it"; it opens that collaboration's outcome form in You
//      with the description focused, and proposing sends
//      hpoe_change_reusable_outcome.
//   2. The proposer then sees it as proposed, never confirmed, with no action.
//   3. The other participant sees "Review the outcome" in Waiting on you
//      (Inbox); it opens the same form in You with Confirm focused; the
//      proposer never has a Confirm.
//   4. Once confirmed, each sees "Report that you reused it", which focuses
//      the existing Report reuse button.
// The backend is a fake whose outcome rules mirror hpoe_change_reusable_outcome
// (one outcome per collaboration; only the other participant confirms; reuse
// only after confirmation). The real functions are exercised separately in
// run-db-tests.sh. Screenshots go to outDir. Requires Google Chrome.
//
//   node scripts/tests/browser/run-collaboration-outcome.mjs [outDir]
import fs from 'node:fs';
import path from 'node:path';
import { appHarness } from './helpers/app-harness.mjs';

const out = path.resolve(process.argv[2] || '/tmp/ie-collaboration-outcome');
fs.mkdirSync(out, { recursive: true });
const fail = msg => { throw new Error(msg); };

// The fake server state for one collaboration between the member and Sam.
// viewer 'me' or 'sam' decides what the outcome functions report.
const setup = `(async () => {
  const sam = '33333333-3333-4333-8333-333333333333';
  window.__collab = { viewer: 'me', outcome: null, calls: [] };
  window.supabase.__db.hpoe_opt_in = [{ user_id: window.currentUserProfile.user_id }];
  const rpc = window.supabase.rpc.bind(window.supabase);
  window.supabase.rpc = async (name, args) => {
    const s = window.__collab;
    const own = o => o && o.proposer === s.viewer;
    const view = o => o && ({ proposal_id: 'p1', collaboration_id: 'col-1', kind: o.kind, description: o.description, own_proposal: own(o), confirmed: o.confirmed,
      own_reuse: !!o.reuse[s.viewer], joint_reuse: !!(o.reuse.me && o.reuse.sam) });
    switch (name) {
      case 'hpoe_status': return { data: [{ eligible: true, enrolled: true, pending: false }], error: null };
      case 'hpoe_my_collaborations': return { data: [{ id: 'col-1', incoming: false, recipe: 'garden', phase: 'started', own_confirmed: true, jointly_confirmed: true, peer_profile_id: sam }], error: null };
      case 'hpoe_my_reusable_outcomes': return { data: s.outcome ? [view(s.outcome)] : [], error: null };
      case 'hpoe_change_reusable_outcome': {
        s.calls.push({ viewer: s.viewer, ...args });
        const refuse = { data: null, error: { code: '42501', message: 'Outcome unavailable' } };
        if (args.p_action === 'propose') { if (s.outcome) return refuse; s.outcome = { proposer: s.viewer, kind: args.p_kind, description: args.p_description, confirmed: false, reuse: {} }; return { data: null, error: null }; }
        if (args.p_action === 'confirm') { if (!s.outcome || own(s.outcome)) return refuse; s.outcome.confirmed = true; return { data: null, error: null }; }
        if (args.p_action === 'report_reuse') { if (!s.outcome?.confirmed) return refuse; s.outcome.reuse[s.viewer] = true; return { data: null, error: null }; }
        if (args.p_action === 'withdraw') { s.outcome = null; return { data: null, error: null }; }
        return refuse;
      }
      case 'get_my_community_intents': return { data: { success: true, intents: [] }, error: null };
      case 'get_nearify_authorization_status': return { data: { status: 'not_linked' }, error: null };
      default: return rpc(name, args);
    }
  };
  window.HPOECollaborationPilot = true;
  window.HPOEReusableOutcomes = true;
  return true;
})()`;
// Rebuild Home and the brief for the current viewer (a new page visit), and
// stay on Home, where Your activity is.
const visit = `(async () => {
  window.AppNav.go('home');
  window.HomeView.clear(); window.HomeView.show();
  await window.StartDailyDigest.renderNetworkReflection(window.currentUserProfile);
  return true;
})()`;
const homeAction = label => `[...document.querySelectorAll('[data-home=next] .home-next-action')].find(b => b.textContent === ${label === 'record' ? "'Record outcome'" : label === 'review' ? "'Review the outcome'" : "'Report reuse'"})`;
const attentionReview = `[...document.querySelectorAll('[data-home=attention] [data-attention-collaboration]')].find(b => b.textContent === 'Review the outcome')`;
const sourceLabel = `(() => { const slot = document.createElement('div'); window.StartDailyDigest.renderHomeSignals(slot); return [...slot.querySelectorAll('.ie-brief-source')].map(b => b.textContent).join(' | '); })()`;
const homeText = `document.querySelector('[data-home=next]')?.innerText || ''`;

const app = await appHarness();
const results = [];
try {
  for (const [width, height, layout] of [[1280, 900, 'desktop'], [390, 844, 'phone']]) {
    await app.load(width, height);
    await app.evaluate(setup);
    await app.evaluate(visit);
    await app.wait(homeAction('record'), `${layout}: "Record what came out of it" in Your activity`);
    if (!(await app.evaluate(sourceLabel)).includes('First action confirmed by both · no outcome yet')) fail(`${layout}: label before an outcome`);

    // 1. Record (as the member).
    await app.evaluate(`${homeAction('record')}.click(); true`);
    await app.wait(`document.activeElement?.tagName === 'INPUT' && document.activeElement.closest('.home-collaboration details[open]')`, `${layout}: description focused in the opened form`);
    if ((await app.evaluate(`document.body.dataset.destination`)) !== 'you') fail(`${layout}: not in You`);
    if (!await app.evaluate(`[...document.querySelectorAll('.home-collaboration [data-hpoe-collaboration]')].some(h => h.dataset.hpoeCollaboration === 'col-1')`)) fail(`${layout}: wrong collaboration`);
    let shot = await app.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(out, `record-${layout}.png`), Buffer.from(shot.data, 'base64'));
    await app.evaluate(`document.activeElement.value = 'Shared planting checklist'; [...document.querySelectorAll('.home-collaboration button')].find(b => b.textContent === 'Propose for shared reuse').click(); true`);
    await app.wait(`window.__collab.outcome`, `${layout}: proposal sent`);
    const proposeCall = await app.evaluate(`JSON.stringify(window.__collab.calls.at(-1))`);
    if (proposeCall !== JSON.stringify({ viewer: 'me', p_collaboration: 'col-1', p_action: 'propose', p_kind: 'asset', p_description: 'Shared planting checklist' })) fail(`${layout}: propose call ${proposeCall}`);
    results.push(`${layout}: member records an outcome from Your activity on Home (the form opens in You, description focused, proposed)`);

    // 2. The proposer's next visit: proposed, not confirmed, no action.
    await app.evaluate(visit);
    await app.wait(`(${sourceLabel}).includes('Outcome proposed · not confirmed by both')`, `${layout}: proposer sees it proposed`);
    if (await app.evaluate(`Boolean(${homeAction('review')})`)) fail(`${layout}: the proposer is offered a review`);
    if (await app.evaluate(`Boolean(document.querySelector('[data-home=attention] [data-attention-collaboration]'))`)) fail(`${layout}: the proposer's own proposal is an attention item`);
    if (/Outcome confirmed|Confirmed outcome/.test(await app.evaluate(homeText))) fail(`${layout}: shown as confirmed before both confirmed`);
    // The proposer has no Confirm in the form either.
    await app.evaluate(`window.HPOECollaboration.openCollaboration('col-1', { focus: 'confirm' }); true`);
    await app.wait(`document.activeElement?.dataset?.hpoeCollaboration === 'col-1'`, `${layout}: proposer lands on the collaboration`);
    if (await app.evaluate(`[...document.querySelectorAll('.home-collaboration button')].some(b => b.textContent.startsWith('Confirm outcome'))`)) fail(`${layout}: proposer can confirm their own outcome`);
    results.push(`${layout}: proposer sees "Outcome proposed · not confirmed by both", no action, no Confirm`);

    // 3. The other participant's next visit: Review the outcome -> Confirm.
    // Someone is waiting on them, so the step is in Waiting on you, in Inbox
    // (and not repeated in Your activity).
    await app.evaluate(`window.__collab.viewer = 'sam'; true`);
    await app.evaluate(visit);
    await app.evaluate(`window.AppNav.go('inbox'); true`);
    await app.wait(`${attentionReview} && ${attentionReview}.closest('#messages-modal')`, `${layout}: collaborator sees "Review the outcome" in Waiting on you (Inbox)`);
    if (await app.evaluate(`Boolean(${homeAction('review')})`)) fail(`${layout}: the review is repeated in Your activity`);
    await app.evaluate(`${attentionReview}.click(); true`);
    await app.wait(`document.activeElement?.textContent === 'Confirm outcome and agree to reuse together'`, `${layout}: Confirm focused`);
    shot = await app.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(out, `review-${layout}.png`), Buffer.from(shot.data, 'base64'));
    await app.evaluate(`document.activeElement.click(); true`);
    await app.wait(`window.__collab.outcome?.confirmed === true`, `${layout}: confirmed`);
    results.push(`${layout}: collaborator reviews from Inbox (opens in You, Confirm focused) and confirms`);

    // 4. Reuse, each participant separately.
    for (const viewer of ['sam', 'me']) {
      await app.evaluate(`window.__collab.viewer = '${viewer}'; true`);
      await app.evaluate(visit);
      await app.wait(homeAction('reuse'), `${layout}/${viewer}: "Report that you reused it"`);
      if (!(await app.evaluate(sourceLabel)).includes('Outcome confirmed by both of you')) fail(`${layout}/${viewer}: confirmed label`);
      await app.evaluate(`${homeAction('reuse')}.click(); true`);
      await app.wait(`document.activeElement?.textContent === 'Report that we reused this outcome'`, `${layout}/${viewer}: Report reuse focused`);
      await app.evaluate(`document.activeElement.click(); true`);
      await app.wait(`window.__collab.outcome?.reuse?.['${viewer}'] === true`, `${layout}/${viewer}: reuse reported`);
    }
    await app.evaluate(visit);
    await app.wait(`(${sourceLabel}).includes('Outcome confirmed and reused by both of you')`, `${layout}: done`);
    if (await app.evaluate(`document.querySelectorAll('[data-home=next] .home-next-action').length`)) fail(`${layout}: an action remains when done`);
    shot = await app.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(out, `done-${layout}.png`), Buffer.from(shot.data, 'base64'));
    results.push(`${layout}: both report reuse from Your activity; then "Outcome confirmed and reused by both of you", no action`);
    if (await app.evaluate(`window.__collab.calls.some(c => c.p_action === 'confirm' && c.viewer === 'me')`)) fail(`${layout}: the proposer's confirmation was sent`);
    await app.evaluate(`window.AppNav.go('home'); try { sessionStorage.removeItem('app-destination'); } catch (_) {} true`);
  }
  const ours = app.errors.filter(e => /home-view\.js|start-daily-digest\.js|daily-brief-engine\.js|hpoe-collaboration\.js/.test(e));
  if (ours.length) fail('page errors: ' + ours.join(' | '));
  console.log(results.map(r => '  ok  ' + r).join('\n'));
  console.log(`Collaboration outcome (browser): all checks passed; screenshots in ${out}`);
} finally {
  await app.close();
}
