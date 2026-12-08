// Claiming a CharlestonHacks project from its link, in the real app
// (headless Chrome, fake backend whose rules mirror 20261208_hackathon_projects;
// the real functions are tested in run-db-tests.sh), at phone and desktop:
//   1. Opening …#claim=CODE removes the code from the address bar and history
//      at once and keeps it only in this tab; signed out, the sign-in screen
//      says what signing in is for.
//   2. Signed in, the code is sent once and forgotten; "Is this your
//      project?" shows the project; "No, not mine" withdraws the claim.
//   3. "Yes": every choice starts off; the member publishes, shows their name,
//      allows messages, sets a status and rewrites the summary; Save sends
//      exactly those choices.
//   4. You → Your work → "Your hackathon projects" lists it and reopens the
//      choices; withdrawing asks first, then removes the claim.
//   5. An invalid link, too many tries and a network failure each say so; a
//      network failure keeps the code for a retry. Text from the database is
//      text, never markup. Focus stays in the dialog; axe finds nothing.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { appHarness } from './helpers/app-harness.mjs';

const require = createRequire(import.meta.url);
const axe = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const app = await appHarness();
const run = app.evaluate, wait = app.wait;
let passed = 0;
const check = (ok, label) => { assert.ok(ok, label); console.log('PASS', label); passed++; };

// Installed before the page's own scripts: wraps the client's rpc as soon as
// window.supabase is set, so the claim on sign-in already meets the fake.
const init = `(() => {
  const P = '44444444-4444-4444-8444-444444444444';
  window.__hc = { calls: [], mode: 'ok', claims: [], project: { id: P, source_url: 'https://harborhack-2026.devpost.com/submissions/1263971-second-seating',
    hackathon: 'HarborHack 2026 (CharlestonHacks)', submitted_at: '2026-10-25T16:55:40Z', title: 'Second Seating <img src=x onerror=window.__xss=1>',
    summary: 'Second Seating is a free, phone-first web app for donors and pantries.', team_summary: null, built_with: ['next.js'], status: 'unknown', published: false } };
  const handle = async (rpc, name, args) => {
    if (!/hackathon/.test(name)) return rpc(name, args);
    const s = window.__hc; s.calls.push({ name, args: JSON.parse(JSON.stringify(args || {})) });
    if (s.mode === 'network' && name === 'claim_hackathon_project') return { data: null, error: { message: 'Failed to fetch' } };
    const mineRow = () => s.claims.includes('me') ? [{ ...s.project, published: !!s.project.published_at, show_name: !!s.show_name, allow_messages: !!s.allow_messages,
      claimed_at: '2026-12-08T10:00:00Z', teammates: [{ name: 'Ben <b>Team</b>' }] }] : [];
    switch (name) {
      case 'claim_hackathon_project':
        if (s.mode === 'rate') return { data: [{ project_id: null, outcome: 'rate_limited' }], error: null };
        if (String(args.p_code).replace(/[^A-Za-z0-9]/g, '').toUpperCase() !== 'GOODCODE2345') return { data: [{ project_id: null, outcome: 'invalid' }], error: null };
        if (!s.claims.includes('me')) s.claims.push('me');
        return { data: [{ project_id: P, outcome: 'claimed' }], error: null };
      case 'my_hackathon_projects':
        if (s.mode === 'hold') { const rows = mineRow(); await new Promise(resolve => { s.release = resolve; }); return { data: rows, error: null }; }
        return { data: mineRow(), error: null };
      case 'set_hackathon_project_choices':
        if (!s.claims.includes('me')) return { data: null, error: { code: '42501', message: 'Only a member who claimed this project can change it.' } };
        if (args.p_publish != null) s.project.published_at = args.p_publish ? 'now' : null;
        if (args.p_status) s.project.status = args.p_status;
        if (args.p_clear_summary) s.project.team_summary = null; else if (args.p_team_summary) s.project.team_summary = args.p_team_summary;
        if (args.p_show_name != null) s.show_name = args.p_show_name;
        if (args.p_allow_messages != null) s.allow_messages = args.p_allow_messages;
        return { data: null, error: null };
      case 'withdraw_hackathon_project_claim': s.claims = []; s.project.published_at = null; return { data: null, error: null };
      default: return { data: null, error: { message: 'unknown ' + name } };
    }
  };
  const wrap = value => {
    if (value && typeof value.rpc === 'function' && !value.__hcWrapped) {
      const rpc = value.rpc.bind(value);
      value.rpc = (name, args) => handle(rpc, name, args);
      value.__hcWrapped = true;
    }
    return value;
  };
  // The fake client may already be in place (the harness installs it first).
  let client = wrap(window.supabase);
  Object.defineProperty(window, 'supabase', { configurable: true, get: () => client, set: value => { client = wrap(value); } });
})();`;

const inDialog = `(() => { const d = document.querySelector('dialog.hc-dialog'); return !!d && d.open && d.contains(document.activeElement); })()`;
const title = `document.querySelector('dialog.hc-dialog[open] .hc-title')?.textContent`;
const UNSAFE = { '<': '\\u003C', '>': '\\u003E', '/': '\\u002F', '\u2028': '\\u2028', '\u2029': '\\u2029' };
const literal = text => JSON.stringify(String(text)).replace(/[<>/\u2028\u2029]/g, ch => UNSAFE[ch]);
const press = label => run(`(() => { const b = [...document.querySelectorAll('dialog.hc-dialog[open] button')].find(b => b.textContent === ${literal(label)}); if (!b) return false; b.click(); return true; })()`);

try {
  for (const [width, layout] of [[390, 'phone'], [1280, 'desktop']]) {
    // 1-2. Open the link; the code leaves the address bar; the claim is made once.
    await app.load(width, 844, { hash: '#claim=GOOD-CODE-2345', init });
    await wait(`${title} === 'Is this your project?'`, 'confirm dialog');
    check(await run(`location.hash === '' && !location.href.includes('GOOD') && !sessionStorage.getItem('hackathon-claim')`),
      `${layout}: the code left the address bar and was forgotten after use`);
    check(await run(`window.__hc.calls.filter(c => c.name === 'claim_hackathon_project').length === 1`), `${layout}: the code was sent once`);
    const confirmText = await run(`document.querySelector('dialog.hc-dialog[open]').innerText`);
    check(/Second Seating <img src=x/.test(confirmText) && /Also claimed by Ben <b>Team<\/b>/.test(confirmText) && !(await run(`!!document.querySelector('dialog.hc-dialog img, dialog.hc-dialog b') || !!window.__xss`)),
      `${layout}: the project and teammates are shown as text, never markup`);
    check(await run(inDialog), `${layout}: focus is in the dialog`);
    check(/Nothing is shown to anyone until you choose/.test(confirmText), `${layout}: says nothing is shown yet`);
    await run(axe + ';true');
    let violations = await run(`axe.run(document.querySelector('dialog.hc-dialog'), {runOnly: {type: 'tag', values: ['wcag2a','wcag2aa','wcag21aa','wcag22aa']}}).then(r => r.violations.map(v => v.id))`);
    check(!violations.length, `${layout}: axe finds nothing in the confirmation (${violations})`);

    // 3. Choices: all off; publish, name, messages, status, summary.
    await press('Yes, I worked on it');
    await wait(`${title} === 'Your choices'`, 'choices');
    check(await run(`(() => { const f = document.querySelector('.hc-form'); return !f.elements.publish.checked && !f.elements.show_name.checked && !f.elements.allow_messages.checked && f.querySelector('input[name=status]:checked').value === 'unknown'; })()`),
      `${layout}: every choice starts off`);
    fs.writeFileSync(`/tmp/hackathon-claim-${layout}.png`, Buffer.from((await app.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    violations = await run(`axe.run(document.querySelector('dialog.hc-dialog'), {runOnly: {type: 'tag', values: ['wcag2a','wcag2aa','wcag21aa','wcag22aa']}}).then(r => r.violations.map(v => v.id))`);
    check(!violations.length, `${layout}: axe finds nothing in the choices (${violations})`);
    await run(`(() => { const f = document.querySelector('.hc-form'); f.querySelector('textarea').value = 'Too short'; f.requestSubmit(); return true; })()`);
    check(await run(`document.querySelector('.hc-error').textContent.includes('20 to 600') && document.activeElement.tagName === 'TEXTAREA'`) && !(await run(`window.__hc.calls.some(c => c.name === 'set_hackathon_project_choices')`)),
      `${layout}: a too-short summary is caught before sending`);
    await run(`(() => { const f = document.querySelector('.hc-form'); f.elements.publish.click(); f.elements.show_name.click(); f.elements.allow_messages.click();
      f.querySelector('input[name=status][value=open_to_help]').click(); f.querySelector('textarea').value = '  We match restaurant surplus with pantries every night.  '; f.requestSubmit(); return true; })()`);
    await wait(`${title} === 'Saved'`, 'saved');
    const saved = await run(`JSON.stringify(window.__hc.calls.filter(c => c.name === 'set_hackathon_project_choices').at(-1).args)`);
    check(saved === JSON.stringify({ p_project: '44444444-4444-4444-8444-444444444444', p_publish: true, p_status: 'open_to_help', p_show_name: true, p_allow_messages: true,
      p_team_summary: 'We match restaurant surplus with pantries every night.' }), `${layout}: Save sends exactly the member's choices (${saved})`);
    check(/shown in Discover, with your name\. People can message you about it\./.test(await run(`document.querySelector('dialog.hc-dialog[open]').innerText`)), `${layout}: the result is said plainly`);
    await press('Done');
    check(await run(`!document.querySelector('dialog.hc-dialog').open`), `${layout}: Done closes the dialog`);

    // 4. You → Your hackathon projects.
    await run(`window.AppNav.go('you'); true`);
    await wait(`document.querySelector('#profile-modal .hc-you:not([hidden]) .hc-you-item')`, 'Your hackathon projects');
    const item = await run(`document.querySelector('#profile-modal .hc-you .hc-you-item').innerText`);
    check(/Second Seating/.test(item) && /Shown in Discover · Open to help/.test(item), `${layout}: You lists the project with its state (${item.replace(/\n/g, ' / ')})`);
    check(await run(`!!document.querySelector('#profile-modal .ch-your-work .hc-you')`), `${layout}: it sits in Your work`);
    await run(`document.querySelector('#profile-modal .hc-you .hc-you-item').click(); true`);
    await wait(`document.querySelector('dialog.hc-dialog[open] .hc-form')`, 'reopened choices');
    check(await run(`(() => { const f = document.querySelector('.hc-form'); return f.elements.publish.checked && f.elements.show_name.checked && f.elements.allow_messages.checked && f.querySelector('input[name=status]:checked').value === 'open_to_help' && f.querySelector('textarea').value.startsWith('We match'); })()`),
      `${layout}: reopened choices show what was saved`);
    await press('Withdraw my claim');
    await wait(`${title} === 'Withdraw your claim?'`, 'withdraw confirm');
    await press('Keep my claim');
    await wait(`document.querySelector('dialog.hc-dialog[open] .hc-form')`, 'kept');
    check(!(await run(`window.__hc.calls.some(c => c.name === 'withdraw_hackathon_project_claim')`)), `${layout}: Keep my claim changes nothing`);
    await press('Withdraw my claim');
    await press('Withdraw');
    await wait(`${title} === 'Claim withdrawn'`, 'withdrawn');
    await wait(`document.querySelector('#profile-modal .hc-you')?.hidden`, 'section hidden');
    check(true, `${layout}: withdrawing asks first, then removes the claim and the section`);
    await run(`document.querySelector('dialog.hc-dialog').close(); window.AppNav.go('home'); true`);

    // 2b. "No, not mine" withdraws.
    await run(`sessionStorage.setItem('hackathon-claim', JSON.stringify({ code: 'GOODCODE2345', at: Date.now() })); window.HackathonClaims.claimPending(); true`);
    await wait(`${title} === 'Is this your project?'`, 'second confirm');
    await press('No, not mine');
    await wait(`${title} === 'Claim removed'`, 'not mine');
    check(await run(`window.__hc.claims.length === 0`), `${layout}: "No, not mine" removes the claim`);
    await run(`document.querySelector('dialog.hc-dialog').close(); true`);

    // 5. Invalid, rate-limited, network failure (kept for a retry).
    await run(`sessionStorage.setItem('hackathon-claim', JSON.stringify({ code: 'WRONG-CODE', at: Date.now() })); window.HackathonClaims.claimPending(); true`);
    await wait(`${title} === 'This link doesn’t work'`, 'invalid');
    check(await run(`!sessionStorage.getItem('hackathon-claim')`), `${layout}: an invalid link says so and is forgotten`);
    await run(`document.querySelector('dialog.hc-dialog').close(); window.__hc.mode = 'rate'; sessionStorage.setItem('hackathon-claim', JSON.stringify({ code: 'GOODCODE2345', at: Date.now() })); window.HackathonClaims.claimPending(); true`);
    await wait(`${title} === 'Too many tries'`, 'rate limited');
    check(true, `${layout}: too many tries says to wait an hour`);
    await run(`document.querySelector('dialog.hc-dialog').close(); window.__hc.mode = 'network'; sessionStorage.setItem('hackathon-claim', JSON.stringify({ code: 'GOODCODE2345', at: Date.now() })); window.HackathonClaims.claimPending(); true`);
    await wait(`${title} === 'Your project link'`, 'network');
    check(await run(`!!sessionStorage.getItem('hackathon-claim')`), `${layout}: a network failure keeps the code`);
    await run(`window.__hc.mode = 'ok'; true`);
    await press('Try again');
    await wait(`${title} === 'Is this your project?'`, 'retry');
    check(await run(`!sessionStorage.getItem('hackathon-claim')`), `${layout}: Try again claims and forgets the code`);
    await press('No, not mine');
    await wait(`${title} === 'Claim removed'`, 'cleanup');
    await run(`document.querySelector('dialog.hc-dialog').close(); true`);

    // 2c. Signing out while the project is loading shows nothing afterwards.
    await run(`window.__hc.mode = 'hold'; sessionStorage.setItem('hackathon-claim', JSON.stringify({ code: 'GOODCODE2345', at: Date.now() })); window.HackathonClaims.claimPending(); true`);
    await wait(`typeof window.__hc.release === 'function'`, 'held projects request');
    await run(`(() => { window.__signedInAs = window.currentUserProfile; window.currentUserProfile = null; window.dispatchEvent(new Event('user-logged-out')); window.__hc.release(); return true; })()`);
    await app.sleep(500);
    check(await run(`!document.querySelector('dialog.hc-dialog')?.open && !document.querySelector('dialog.hc-dialog')?.textContent.includes('Second Seating')`),
      `${layout}: a response that arrives after signing out shows nothing`);
    await run(`window.currentUserProfile = window.__signedInAs; window.__hc.mode = 'ok'; window.__hc.release = null; window.__hc.claims = []; true`);

    // 1b. Signed out: the sign-in screen says what signing in is for; an old code is dropped.
    check(await run(`(() => { const old = window.currentUserProfile; window.currentUserProfile = null; const l = document.getElementById('login-section'); const was = l.style.display; l.style.display = '';
      sessionStorage.setItem('hackathon-claim', JSON.stringify({ code: 'GOODCODE2345', at: Date.now() })); window.HackathonClaims.claimPending();
      const note = document.getElementById('hc-login-note')?.textContent || ''; const buttons = !document.getElementById('ie-door-signin').hidden
        && document.getElementById('ie-door-signin-label').textContent === 'Sign in or join to claim your project.'; window.currentUserProfile = old; l.style.display = was;
      sessionStorage.setItem('hackathon-claim', JSON.stringify({ code: 'GOODCODE2345', at: Date.now() - 25 * 3600e3 })); window.HackathonClaims.claimPending();
      const dropped = !sessionStorage.getItem('hackathon-claim'); document.getElementById('hc-login-note')?.remove(); document.getElementById('ie-door-signin').hidden = true; document.getElementById('ie-door-member').hidden = false;
      return /claim your CharlestonHacks project/.test(note) && buttons && dropped; })()`),
      `${layout}: signed out, the sign-in screen explains and shows the sign-in buttons at once; a day-old code is dropped`);
    const ours = app.errors.filter(e => /hackathon-claim/.test(e));
    check(!ours.length, `${layout}: no page errors from the claim flow (${ours.join(' | ')})`);
  }
  console.log(`${passed}/${passed} hackathon claim checks passed`);
} finally { await app.close(); }
