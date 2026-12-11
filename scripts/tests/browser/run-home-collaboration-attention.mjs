// "Waiting on you" (at the top of Inbox): collaboration steps another member
// is waiting on, in the real app (headless Chrome, fake backend), at desktop
// and phone widths. Home shows the question first and one line saying something is waiting.
//   1. An outcome the collaborator proposed is a row in Waiting on you, with
//      its button on the first screen of Inbox; the button opens that
//      collaboration (in You) with the existing Confirm button focused;
//      confirming sends hpoe_change_reusable_outcome. It is not repeated in
//      Your activity.
//   2. An invitation the member received is a row that names nobody; it opens
//      that collaboration (its heading focused), where the existing Accept
//      and Decline controls are.
//   3. The member's own next step (record an outcome) is not an attention
//      item; it stays in Your activity.
//   4. A collaboration row does not hide the next step; an inbound request
//      still does (unchanged).
//   5. A step withdrawn before the click: the existing "no longer available"
//      message, nothing sent.
//   6. Actions paused, not enrolled (a new member), another account, signed
//      out: no collaboration row.
// The fake outcome rules mirror hpoe_change_reusable_outcome; the real
// functions are exercised in run-db-tests.sh. Screenshots go to outDir.
//
//   node scripts/tests/browser/run-home-collaboration-attention.mjs [outDir]
import fs from 'node:fs';
import path from 'node:path';
import { appHarness } from './helpers/app-harness.mjs';

const out = path.resolve(process.argv[2] || '/tmp/ie-home-collaboration-attention');
fs.mkdirSync(out, { recursive: true });
const fail = msg => { throw new Error(msg); };

// One collaboration with Sam. state: 'proposed-by-sam' | 'invited' | 'record';
// status: hpoe_status for the viewer.
const setup = `(async () => {
  const sam = '33333333-3333-4333-8333-333333333333';
  window.__collab = { state: 'proposed-by-sam', status: { eligible: true, enrolled: true, pending: false }, calls: [] };
  window.supabase.__db.hpoe_opt_in = [{ user_id: window.currentUserProfile.user_id }];
  const rpc = window.supabase.rpc.bind(window.supabase);
  window.supabase.rpc = async (name, args) => {
    const s = window.__collab;
    const row = s.state === 'invited'
      ? { id: 'col-1', incoming: true, recipe: 'garden', phase: 'invited', own_confirmed: false, jointly_confirmed: false, peer_profile_id: null }
      : { id: 'col-1', incoming: false, recipe: 'garden', phase: 'started', own_confirmed: true, jointly_confirmed: true, peer_profile_id: sam };
    const outcome = s.state === 'proposed-by-sam' ? [{ proposal_id: 'p1', collaboration_id: 'col-1', kind: 'asset', description: 'PAIR-PRIVATE checklist', own_proposal: false, confirmed: s.confirmed === true, own_reuse: false, joint_reuse: false }] : [];
    switch (name) {
      case 'hpoe_status': return { data: [{ ...s.status, pending: s.state === 'invited' }], error: null };
      case 'hpoe_my_collaborations': return { data: s.status.enrolled ? [row] : [], error: null };
      case 'hpoe_my_reusable_outcomes': return { data: outcome, error: null };
      case 'hpoe_change_reusable_outcome': {
        s.calls.push(args);
        if (args.p_action === 'confirm' && s.state === 'proposed-by-sam') { s.confirmed = true; return { data: null, error: null }; }
        return { data: null, error: { code: '42501', message: 'Outcome unavailable' } };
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
const visit = `(async () => {
  window.AppNav.go('home');
  window.HomeView.clear(); window.HomeView.show();
  await window.StartDailyDigest.renderNetworkReflection(window.currentUserProfile);
  window.AppNav.go('inbox');
  return true;
})()`;
const rowButton = `document.querySelector('[data-home=attention] [data-attention-collaboration]')`;
const rowText = `(${rowButton}?.closest('.home-row')?.innerText || '')`;
// Your activity is on Home; read whether or not Home is on screen.
const signalsText = `(document.querySelector('.home-signals')?.hidden ? '' : (document.querySelector('.home-signals')?.textContent || ''))`;
const scrollTop = `document.querySelector('#messages-modal .modal-content')?.scrollTo(0,0); document.querySelector('#messages-modal .home-waiting')?.scrollIntoView({block:'start'}); true`;
const onFirstScreen = `(() => { const r = ${rowButton}?.getBoundingClientRect(); return !!r && r.top >= 0 && r.bottom <= innerHeight; })()`;
// Harness-only notices from the fake client (as run-home-purpose-flow.mjs).
const clearToasts = `document.querySelectorAll('.toast,.toast-notification,.unified-network-notification,.synapse-notification').forEach(n => n.remove()); true`;
const homeSections = `[...document.querySelector('.home-grid').children].filter(el => el.dataset.home && !el.hidden).map(el => el.dataset.home).join()`;

const app = await appHarness();
const results = [];
try {
  for (const [width, height, layout] of [[1440, 900, 'desktop'], [390, 844, 'phone']]) {
    // 1. A proposal from Sam, waiting on the member.
    await app.load(width, height);
    await app.evaluate(setup);
    await app.evaluate(visit);
    await app.wait(rowButton, `${layout}: proposal row in Waiting on you`);
    const proposal = await app.evaluate(rowText);
    if (!/proposed an outcome of "Explore a small community garden"\. Confirm it if you agree\./.test(proposal)) fail(`${layout}: proposal text ${proposal}`);
    if (!proposal.includes('Review the outcome')) fail(`${layout}: proposal action`);
    if (/PAIR-PRIVATE/.test(proposal)) fail(`${layout}: outcome text copied into attention`);
    { const shown = (await app.evaluate(homeSections)).split(','); if (shown[0] !== 'goal' || !shown.includes('waitline')) fail(`${layout}: Home shows ${shown.join(',')}, expected the question first and the waiting line`); }
    if (!await app.evaluate(`Boolean(document.querySelector('#messages-modal [data-home=attention] .home-row [data-attention-collaboration]'))`)) fail(`${layout}: the row is not in Inbox`);
    await app.evaluate(scrollTop); await app.sleep(200);
    if (!await app.evaluate(onFirstScreen)) fail(`${layout}: the action is not on the first screen`);
    const below = await app.evaluate(signalsText);
    if (/proposed an outcome/.test(below)) fail(`${layout}: the proposal is repeated in Your activity`);
    await app.evaluate(clearToasts);
    let shot = await app.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(out, `proposal-${layout}.png`), Buffer.from(shot.data, 'base64'));
    await app.evaluate(`${rowButton}.click(); true`);
    await app.wait(`document.activeElement?.textContent === 'Confirm outcome and agree to reuse together'`, `${layout}: Confirm focused`);
    if (!await app.evaluate(`Boolean(document.activeElement.closest('#profile-modal .home-collaboration details[open]')) && document.body.dataset.destination === 'you'`)) fail(`${layout}: not in the opened collaboration in You`);
    await app.evaluate(clearToasts);
    shot = await app.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(out, `proposal-confirm-focused-${layout}.png`), Buffer.from(shot.data, 'base64'));
    await app.evaluate(`document.activeElement.click(); true`);
    await app.wait(`window.__collab.confirmed === true`, `${layout}: confirmed`);
    const call = await app.evaluate(`JSON.stringify(window.__collab.calls.at(-1))`);
    if (call !== JSON.stringify({ p_collaboration: 'col-1', p_action: 'confirm', p_proposal: 'p1' })) fail(`${layout}: confirm call ${call}`);
    await app.evaluate(visit);
    await app.wait(`(${signalsText}).includes('Report that you reused it')`, `${layout}: after confirming, the member's own step`);
    if (await app.evaluate(`Boolean(${rowButton})`)) fail(`${layout}: attention row remains after confirming`);
    results.push(`${layout}: proposal is the first row on the first screen; opens with Confirm focused; confirm sent; then gone from attention, reuse step in Your activity`);

    // 4. A collaboration row does not hide the next step; inbound still does.
    await app.evaluate(`window.__collab.state = 'proposed-by-sam'; window.__collab.confirmed = false; true`);
    await app.evaluate(`window.__realInbound = window.__realInbound || window.StartDailyDigest.inboundAttention; window.StartDailyDigest.inboundAttention = () => []; window.__next = { status: 'ready', person: { id: 'person_riley', type: 'person', entityId: 'riley-fixture', name: 'Riley', reason: 'Shared Python', reasons: [{ category: 'shared_skill', detail: 'Python' }] }, joinIn: [], community: { projects: [], opportunities: [], skills: [] } }; window.__realSuggestions = window.__realSuggestions || window.StartDailyDigest.homeSuggestions; window.StartDailyDigest.homeSuggestions = () => window.__next; true`);
    await app.evaluate(visit);
    await app.evaluate(`window.dispatchEvent(new CustomEvent('total-unread-messages-updated', { detail: { count: 0 } })); true`);
    await app.wait(`${rowButton} && document.querySelectorAll('[data-home=attention] .home-row').length === 1`, `${layout}: only the collaboration row`);
    if (await app.evaluate(`Boolean(document.querySelector('[data-home=picked]'))`)) fail(`${layout}: a separate next-step card is still on Home`);
    await app.evaluate(`window.StartDailyDigest.inboundAttention = () => [{ key: 'pending_requests', count: 1, message: () => 'A connection request', action: 'See who', handler: 'openConnectionRequests' }]; window.dispatchEvent(new CustomEvent('total-unread-messages-updated', { detail: { count: 0 } })); true`);
    await app.wait(`document.querySelectorAll('[data-home=attention] .home-row').length === 2`, `${layout}: an inbound request joins the collaboration row in attention`);
    await app.evaluate(`window.StartDailyDigest.inboundAttention = window.__realInbound; window.StartDailyDigest.homeSuggestions = window.__realSuggestions; true`);
    results.push(`${layout}: no competing next-step card; collaboration and inbound rows both in attention`);

    // 5. Withdrawn before the click.
    await app.evaluate(visit);
    await app.wait(rowButton, `${layout}: proposal row again`);
    await app.evaluate(`window.__collab.state = 'record'; window.__collab.calls.length = 0; ${rowButton}.click(); true`);
    await app.wait(`(document.querySelector('.home-collaboration [role=status]')?.textContent || '').includes('That step is no longer available')`, `${layout}: no longer available`);
    if (await app.evaluate(`window.__collab.calls.length`)) fail(`${layout}: something was sent for a withdrawn step`);
    results.push(`${layout}: a step withdrawn before the click shows "no longer available"; nothing sent`);

    // 3. The member's own step stays in Your activity.
    await app.evaluate(visit);
    await app.wait(`(${signalsText}).includes('Record what came out of it')`, `${layout}: own step in Your activity`);
    if (await app.evaluate(`Boolean(${rowButton})`)) fail(`${layout}: the member's own step is an attention item`);
    results.push(`${layout}: "Record what came out of it" stays in Your activity, not attention`);

    // 2. An invitation received.
    await app.evaluate(`window.__collab.state = 'invited'; true`);
    await app.evaluate(visit);
    await app.wait(rowButton, `${layout}: invitation row`);
    const invitation = await app.evaluate(rowText);
    if (!/A connection invited you to explore "Explore a small community garden"\./.test(invitation) || !invitation.includes('Review invitation')) fail(`${layout}: invitation text ${invitation}`);
    if (/Sam/.test(invitation)) fail(`${layout}: the invitation names the inviter`);
    if (/invited you to explore/.test(await app.evaluate(signalsText))) fail(`${layout}: the invitation is repeated in Your activity`);
    await app.evaluate(scrollTop); await app.sleep(200);
    if (!await app.evaluate(onFirstScreen)) fail(`${layout}: the invitation action is not on the first screen`);
    await app.evaluate(clearToasts);
    shot = await app.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(out, `invitation-${layout}.png`), Buffer.from(shot.data, 'base64'));
    await app.evaluate(`${rowButton}.click(); true`);
    await app.wait(`document.activeElement?.dataset?.hpoeCollaboration === 'col-1'`, `${layout}: the invited collaboration is focused`);
    if (!await app.evaluate(`[...document.querySelectorAll('.home-collaboration button')].some(b => /^Accept/.test(b.textContent)) && [...document.querySelectorAll('.home-collaboration button')].some(b => /^Decline/.test(b.textContent))`)) fail(`${layout}: Accept and Decline not shown`);
    await app.evaluate(clearToasts);
    shot = await app.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(out, `invitation-opened-${layout}.png`), Buffer.from(shot.data, 'base64'));
    results.push(`${layout}: invitation row names nobody, is on the first screen, opens that collaboration with Accept and Decline`);

    // 6. Who gets no row.
    await app.evaluate(`window.__collab.state = 'proposed-by-sam'; window.__collab.status = { eligible: false, enrolled: true, pending: false }; true`);
    await app.evaluate(visit); await app.sleep(1200);
    if (await app.evaluate(`Boolean(${rowButton})`)) fail(`${layout}: actions paused but a row is shown`);
    await app.evaluate(`window.__collab.status = { eligible: true, enrolled: false, pending: false }; true`);
    await app.evaluate(visit); await app.sleep(1200);
    if (await app.evaluate(`Boolean(${rowButton})`)) fail(`${layout}: not enrolled but a row is shown`);
    results.push(`${layout}: actions paused, or not enrolled (new member): no collaboration row`);
    await app.evaluate(`window.__collab.status = { eligible: true, enrolled: true, pending: false }; true`);
    await app.evaluate(visit);
    await app.wait(rowButton, `${layout}: row before switching account`);
    await app.evaluate(`window.currentUserProfile = { ...window.currentUserProfile, id: 'someone-else', user_id: 'auth-someone-else' }; window.dispatchEvent(new CustomEvent('daily-brief-updated')); true`);
    await app.sleep(300);
    if (await app.evaluate(`Boolean(${rowButton})`)) fail(`${layout}: another account sees the row`);
    await app.evaluate(`window.dispatchEvent(new CustomEvent('user-logged-out')); true`);
    await app.sleep(300);
    if (await app.evaluate(`Boolean(document.querySelector('[data-attention-collaboration]'))`)) fail(`${layout}: row remains signed out`);
    results.push(`${layout}: another account's brief gives no row; signed out, none`);
  }
  const ours = app.errors.filter(e => /home-view\.js|start-daily-digest\.js|daily-brief-engine\.js|hpoe-collaboration\.js/.test(e));
  if (ours.length) fail('page errors: ' + ours.join(' | '));
  console.log(results.map(r => '  ok  ' + r).join('\n'));
  console.log(`Home collaboration attention (browser): all checks passed; screenshots in ${out}`);
} finally {
  await app.close();
}
