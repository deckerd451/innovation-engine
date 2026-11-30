// Home: a member's matches never disappear (the disappearing-match defect),
// in the real app (headless Chrome, fake backend), at desktop and phone.
// The member lists Python and has their own projects. Their matches are the
// brief's picks (up to two: a project and an opportunity), read from the page.
// In each state, each match is on screen exactly once:
//   1. Nothing pending; Your next step introduces a person (Riley).
//   2. A connection request in Needs your attention; Your next step hidden.
//   3. A participation-pilot member, nothing pending; Your next step shows
//      the project match, and the opportunity match is in the list.
//   4. "Not now" on the next step's match: gone from the whole page, and it
//      does not move into the list.
//   6. A match the community list does not hold (an active project; the list
//      keeps open and recruiting ones): its card still says exactly
//      "You list Python", as a community card does.
//   5. The usability review's case: no connections yet, a request pending.
//      The matches are the two items that need Python, "Flood map for West
//      Ashley" and "Python mentor for a coding club"; before this fix neither
//      was on screen.
// Always: never the member's own projects; each Ways to get involved card
// opens its project or opportunity; Needs your attention (#444) and the
// one-column order (#445) unchanged. Screenshots go to outDir.
//
//   node scripts/tests/browser/run-home-match-visibility.mjs [outDir]
import fs from 'node:fs';
import path from 'node:path';
import { appHarness } from './helpers/app-harness.mjs';

const out = path.resolve(process.argv[2] || '/tmp/ie-home-match-visibility');
fs.mkdirSync(out, { recursive: true });
const fail = msg => { throw new Error(msg); };

const FLOOD = 'Flood map for West Ashley';
const MENTOR = 'Python mentor for a coding club';
const OWN = ['Harborhack 2026 prep', 'Startup lab'];

// Page code is built only from these fixed literals.
const STATE = { person: "'person'", attention: "'attention'", pilot: "'pilot'", contributor: "'contributor'", outside: "'outside'" };
const seed = state => `(async () => {
  const state = ${STATE[state]};
  // Each case starts with nothing set aside ("Not now" is kept for the day).
  Object.keys(localStorage).filter(key => key.startsWith('ie:collaboration-concierge:')).forEach(key => localStorage.removeItem(key));
  if (state === 'contributor' || state === 'outside') window.supabase.__db.connections.length = 0;
  if (state === 'outside') window.supabase.__db.projects.find(p => p.title === 'Flood map for West Ashley').status = 'active';
  const rpc = window.supabase.rpc.bind(window.supabase);
  window.supabase.rpc = async (name, args) => {
    if (name === 'get_my_community_intents') return { data: { success: true, intents: [] }, error: null };
    if (name === 'hpoe_status') return { data: [{ eligible: true, enrolled: false, pending: false }], error: null };
    if (name === 'get_nearify_authorization_status') return { data: { status: 'not_linked' }, error: null };
    return rpc(name, args);
  };
  if (state !== 'attention' && state !== 'contributor' && state !== 'outside') {
    window.getStartSequenceData = async () => ({ immediate_actions: {} });
    setTimeout(() => window.dispatchEvent(new CustomEvent('total-unread-messages-updated', { detail: { count: 0 } })), 50);
  }
  if (state === 'pilot') {
    // An enrolled pilot member: the consent row Home loads on show.
    window.HPEParticipationPilot = true;
    window.supabase.__db.hpe_participation_consent = [{ user_id: window.currentUserProfile.user_id, consent_version: 1, adult_confirmed: true, scope: 'charleston-sc' }];
  }
  window.HomeView.clear(); window.HomeView.show();
  if (state === 'pilot') window.HomeView.enrollPilot({ adultConfirmed: true, scope: 'charleston-sc', consentVersion: 1 });
  await window.StartDailyDigest.renderNetworkReflection(window.currentUserProfile);
  return true;
})()`;
// Titles a person can see: the next step's pick and Ways to get involved.
const visibleTitles = `(() => [...document.querySelectorAll('[data-home=join] .home-pick strong, [data-home=happening] .home-invite-title')]
  .filter(el => el.offsetParent && !el.closest('[hidden]')).map(el => el.textContent.trim()))()`;
const count = (titles, t) => titles.filter(x => x === t).length;
const matchNames = `window.StartDailyDigest.homeSuggestions({ ownProjectIds: [] }).joinIn.map(item => item.name)`;
const hide = `(() => { if (!document.getElementById('test-hide-toasts')) { const st = document.createElement('style'); st.id = 'test-hide-toasts'; st.textContent = '.toast,.toast-notification,.unified-network-notification,.synapse-notification{display:none!important}'; document.head.appendChild(st); } return true; })()`;
const scrollTo = sel => `(() => { const el = document.querySelector(${sel}); el && el.scrollIntoView({ block: 'start' }); return !!el; })()`;
const SEL = { happening: "'[data-home=happening]'", picked: "'[data-home=picked]'" };

const app = await appHarness();
const results = [];
try {
  for (const [width, height, layout] of [[1440, 900, 'desktop'], [390, 844, 'phone']]) {
    for (const state of ['person', 'attention', 'pilot', 'contributor', 'outside']) {
      const tag = `${layout} · ${state}`;
      await app.load(width, height);
      await app.evaluate(seed(state));
      await app.wait(`(${visibleTitles}).length >= 3`, `${tag}: suggestions shown`, 20000);
      await app.sleep(1200);
      const titles = await app.evaluate(visibleTitles);
      const matches = await app.evaluate(matchNames);
      if (matches.length !== 2) fail(`${tag}: expected two matches, got ${matches.join(', ')}`);
      if ((state === 'contributor' || state === 'outside') && matches.join() !== [FLOOD, MENTOR].join()) fail(`${tag}: matches ${matches.join(', ')}`);
      if (state === 'outside') {
        const communityTitles = await app.evaluate(`window.StartDailyDigest.homeSuggestions({ ownProjectIds: [] }).community.projects.map(p => p.title)`);
        if (communityTitles.includes(FLOOD)) fail(`${tag}: setup: "${FLOOD}" is still in the community list`);
        const shown = await app.evaluate(`[...document.querySelectorAll('[data-home=happening] .home-invite')].find(b => b.querySelector('.home-invite-title')?.textContent.trim() === 'Flood map for West Ashley')?.querySelector('.home-invite-match')?.textContent.trim() ?? '(no line)'`);
        if (shown !== 'You list Python') fail(`${tag}: the card shown from the match says "${shown}", expected "You list Python"`);
      }
      for (const name of matches) if (count(titles, name) !== 1) fail(`${tag}: match "${name}" shown ${count(titles, name)} times (${titles.join(' | ')})`);
      if (new Set(titles).size !== titles.length) fail(`${tag}: something appears twice (${titles.join(' | ')})`);
      for (const own of OWN) if (titles.includes(own)) fail(`${tag}: own project "${own}" suggested`);
      const picked = await app.evaluate(`document.querySelector('[data-home=picked]').hidden ? 'hidden' : (document.querySelector('[data-home=meet]:not([hidden]) .home-meet-card') ? 'person' : 'match')`);
      const expectPicked = { person: 'person', attention: 'hidden', pilot: 'match', contributor: 'hidden', outside: 'hidden' }[state];
      if (picked !== expectPicked) fail(`${tag}: Your next step shows ${picked}, expected ${expectPicked}`);
      if ((state === 'attention' || state === 'contributor' || state === 'outside') && !(await app.evaluate(`!document.querySelector('[data-home=attention]').hidden`))) fail(`${tag}: Needs your attention not shown`);
      // Where each match is: the visible pick shows the first; the rest are in the list.
      const listTitles = await app.evaluate(`[...document.querySelectorAll('[data-home=happening] .home-invite-title')].map(el => el.textContent.trim())`);
      const inList = matches.filter(t => listTitles.includes(t));
      if (state === 'pilot' ? inList.join() !== matches[1] : inList.join() !== matches.join()) fail(`${tag}: matches in the list: ${inList.join(', ')}`);
      // A Python item's card, when listed, says why it fits.
      if (listTitles.includes(FLOOD)) {
        const floodCard = await app.evaluate(`[...document.querySelectorAll('[data-home=happening] .home-invite')].find(b => b.querySelector('.home-invite-title')?.textContent.trim() === 'Flood map for West Ashley')?.innerText || ''`);
        if (!/You list Python/.test(floodCard)) fail(`${tag}: the Flood map card does not say why it fits (${floodCard})`);
      }
      // #445 order unchanged; Ways to get involved after Your activity / projects.
      const order = await app.evaluate(`[...document.querySelector('.home-grid').children].map(el => el.dataset.home).join(',')`);
      if (order !== 'attention,goal,steps,mine,signals,picked,happening,profile') fail(`${tag}: section order ${order}`);

      await app.evaluate(hide);
      await app.evaluate(scrollTo(state === 'pilot' ? SEL.picked : SEL.happening));
      await app.sleep(250);
      let shot = await app.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(out, `${state}-${layout}.png`), Buffer.from(shot.data, 'base64'));

      // Each list card opens what it names.
      await app.evaluate(`[...document.querySelectorAll('[data-home=happening] .home-invite')].find(b => b.querySelector('.home-invite-title')?.textContent.trim() === ${JSON.stringify(MENTOR)}).click(); true`);
      await app.wait(`[...document.querySelectorAll('h1,h2,h3,.node-panel-title,[class*=title]')].some(el => el.offsetParent && el.textContent.trim() === ${JSON.stringify(MENTOR)})`, `${tag}: the opportunity card opens its details`, 8000);

      if (state === 'pilot') {
        // 4. Not now on the next step's match.
        await app.load(width, height);
        await app.evaluate(seed('pilot'));
        await app.wait(`!document.querySelector('[data-home=picked]').hidden && !document.querySelector('[data-home=join]').hidden`, `${tag}: pick shown`, 20000);
        await app.sleep(800);
        const skipped = await app.evaluate(`document.querySelector('[data-home=join] .home-pick strong').textContent.trim()`);
        await app.evaluate(`document.querySelector('[data-home=join] [data-skip]').click(); true`);
        await app.sleep(800);
        const after = await app.evaluate(visibleTitles);
        if (after.includes(skipped)) fail(`${tag}: "${skipped}" still on the page after Not now (${after.join(' | ')})`);
        if (count(after, MENTOR) !== 1) fail(`${tag}: after Not now, "${MENTOR}" shown ${count(after, MENTOR)} times`);
        if (new Set(after).size !== after.length) fail(`${tag}: duplicate after Not now (${after.join(' | ')})`);
        for (const own of OWN) if (after.includes(own)) fail(`${tag}: own project after Not now`);
        await app.evaluate(hide);
        await app.evaluate(scrollTo(SEL.picked));
        await app.sleep(250);
        shot = await app.send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(out, `pilot-not-now-${layout}.png`), Buffer.from(shot.data, 'base64'));
        results.push(`${tag}: Not now removes "${skipped}" from the whole page; it does not move into the list`);
      }
      results.push(`${tag}: next step = ${picked}; matches ${matches.join(' + ')} each once; on screen: ${titles.join(' | ')}; no own project`);
    }
  }
  const ours = app.errors.filter(e => /home-view\.js|start-daily-digest\.js/.test(e));
  if (ours.length) fail('page errors: ' + ours.join(' | '));
  console.log(results.map(r => '  ok  ' + r).join('\n'));
  console.log(`Home match visibility (browser): all checks passed; screenshots in ${out}`);
} finally {
  await app.close();
}
