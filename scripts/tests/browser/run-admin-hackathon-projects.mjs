// Admin → Community → CharlestonHacks projects, in the real app (headless
// Chrome, fake backend whose rules mirror 20261208_hackathon_projects; the
// real functions are tested in run-db-tests.sh), at desktop and phone widths:
//   1. Reached from Community; the tab stays Community; a Back returns.
//   2. Summary counts and one card per project: published state, status,
//      context-only note, claim-link state, claimers and their choices.
//   3. Make claim link: the link (code in the fragment, never the query) is
//      shown once with Copy; refreshing the list does not show it again.
//   4. Replacing or revoking an active link, unpublishing, and removing a
//      claim each ask once more in place, and Cancel changes nothing.
//   5. A member's name is shown as text, never markup; a server refusal is
//      reported, not hidden; axe finds nothing; nothing overflows.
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

const fake = `(() => {
  const P1 = '11111111-1111-4111-8111-111111111111', P2 = '22222222-2222-4222-8222-222222222222', P3 = '33333333-3333-4333-8333-333333333333';
  const M1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', M2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const later = new Date(Date.now() + 30 * 864e5).toISOString();
  window.__hp = { calls: [], refuse: null, projects: [
    { id: P1, title: 'Second Seating', hackathon: 'HarborHack 2026 (CharlestonHacks)', source_url: 'https://harborhack-2026.devpost.com/submissions/1263971-second-seating',
      published: true, status: 'open_to_help', context_only: false, code_state: 'active', code_expires_at: later,
      claimers: [{ member_id: M1, name: 'Ana <img src=x onerror=window.__xss=1>', show_name: true, allow_messages: false, claimed_at: '2026-12-08T10:00:00Z' },
                 { member_id: M2, name: 'Ben Team', show_name: false, allow_messages: true, claimed_at: '2026-12-08T11:00:00Z' }] },
    { id: P2, title: 'DisasterMaps', hackathon: 'HarborHack 2026 (CharlestonHacks)', source_url: 'https://harborhack-2026.devpost.com/submissions/1258635-disastermaps',
      published: false, status: 'unknown', context_only: false, code_state: 'none', code_expires_at: null, claimers: [] },
    { id: P3, title: 'Innovation Engine', hackathon: 'Innovation Engine hackathon 2025 (CharlestonHacks)', source_url: 'https://innovation-engine.devpost.com/submissions/691078-innovation-engine',
      published: false, status: 'unknown', context_only: true, code_state: 'expired', code_expires_at: '2026-11-01T00:00:00Z', claimers: [] } ] };
  const find = id => window.__hp.projects.find(p => p.id === id);
  const original = window.supabase.rpc.bind(window.supabase);
  window.supabase.rpc = async (name, args) => {
    if (!/hackathon/.test(name)) return original(name, args);
    window.__hp.calls.push({ name, args });
    if (window.__hp.refuse === name) return { data: null, error: { code: '42501', message: 'Admins only.' } };
    const p = args && find(args.p_project);
    switch (name) {
      case 'admin_hackathon_projects': return { data: JSON.parse(JSON.stringify(window.__hp.projects)), error: null };
      case 'admin_create_hackathon_claim_code': {
        p.code_state = 'active'; p.code_expires_at = new Date(Date.now() + 90 * 864e5).toISOString();
        window.__hp.lastCode = 'ABCD-EFGH-JK' + String(window.__hp.calls.length).padStart(2, '2').slice(-2).replace(/[01]/g, '9');
        return { data: [{ code: window.__hp.lastCode, expires_at: p.code_expires_at }], error: null };
      }
      case 'admin_revoke_hackathon_claim_code': if (p.code_state === 'active') p.code_state = 'revoked'; return { data: null, error: null };
      case 'admin_unpublish_hackathon_project': p.published = false; return { data: null, error: null };
      case 'admin_remove_hackathon_claim':
        p.claimers = p.claimers.filter(c => c.member_id !== args.p_member);
        if (!p.claimers.length) p.published = false;
        return { data: null, error: null };
      default: return { data: null, error: { message: 'unknown ' + name } };
    }
  };
  return true;
})()`;

// A string as a JavaScript literal for page code, with the characters that
// could end the literal or a script escaped.
const UNSAFE = { '<': '\\u003C', '>': '\\u003E', '/': '\\u002F', '\u2028': '\\u2028', '\u2029': '\\u2029' };
const literal = text => JSON.stringify(String(text)).replace(/[<>/\u2028\u2029]/g, ch => UNSAFE[ch]);
const card = title => `[...document.querySelectorAll('.admin-hp-project')].find(li => li.querySelector('h3').textContent === ${literal(title)})`;
const press = async (title, label) => run(`(() => { const b = [...${card(title)}.querySelectorAll('button')].find(b => b.textContent === ${literal(label)}); if (!b) return false; b.click(); return true; })()`);
const calls = name => run(`window.__hp.calls.filter(c => c.name === ${literal(name)}).length`);
const made = `document.querySelector('.admin-hp > .admin-hp-made')`;

try {
  for (const [width, layout] of [[1280, 'desktop'], [390, 'phone']]) {
    await app.load(width, 844);
    await run(fake);
    await run(`window.openAdminPanel(); true`);
    await run(`document.querySelector('#admin-panel [data-tab=community]').click(); true`);
    await wait(`[...document.querySelectorAll('.admin-hub-action')].some(b => b.textContent.includes('CharlestonHacks projects'))`, 'Community action', 15000);
    await run(`[...document.querySelectorAll('.admin-hub-action')].find(b => b.textContent.includes('CharlestonHacks projects')).click(); true`);
    await wait(`document.querySelectorAll('.admin-hp-project').length === 3`, 'projects');
    check(await run(`document.querySelector('#admin-panel [data-tab=community]').getAttribute('aria-pressed') === 'true'`), `${layout}: reached from Community, which stays selected`);

    const summary = await run(`[...document.querySelectorAll('.admin-hp-summary strong')].map(s => s.textContent).join()`);
    check(summary === '3,1,1,1', `${layout}: summary counts projects, published, claimed and active links (${summary})`);
    const first = await run(`${card('Second Seating')}.innerText`);
    check(/Published/.test(first) && /Open to help/.test(first) && /Claim link active until/.test(first) && /Claimed by 2/.test(first)
      && /name shown · messages off/.test(first) && /name hidden · messages on/.test(first), `${layout}: a card shows state, status, link and each claimer's own choices`);
    check(await run(`!window.__xss && !${card('Second Seating')}.querySelector('img') && ${card('Second Seating')}.textContent.includes('<img src=x')`), `${layout}: a member's name is text, never markup`);
    check(/Context only/.test(await run(`${card('Innovation Engine')}.innerText`)) && /expired on/.test(await run(`${card('Innovation Engine')}.innerText`)),
      `${layout}: the context-only project and its expired link are labelled`);
    check(await run(`${card('Second Seating')}.querySelector('a').href.startsWith('https://harborhack-2026.devpost.com/') && ${card('Second Seating')}.querySelector('a').rel.includes('noopener')`),
      `${layout}: the Devpost link opens safely`);

    // Make a link for a project that has none: shown once, code in the fragment.
    await press('DisasterMaps', 'Make claim link');
    await wait(`${made}.querySelector('.admin-hp-url')`, 'new link');
    const url = await run(`${made}.querySelector('.admin-hp-url').value`);
    const code = await run('window.__hp.lastCode');
    check(new URL(url).hash === `#claim=${code}` && !new URL(url).search, `${layout}: the claim link carries the code in the fragment only (${url})`);
    check(await run(`document.activeElement === ${made}.querySelector('.admin-hp-url') && /shown only once/.test(${made}.innerText) && /DisasterMaps/.test(${made}.innerText)`),
      `${layout}: the new link names its project, is focused and says it is shown only once`);
    check(await run(`[...${made}.querySelectorAll('button')].map(b => b.textContent).join() === 'Copy link,Done, I copied it'`), `${layout}: Copy link is offered`);
    await wait(`[...document.querySelectorAll('.admin-hp-summary strong')].map(s => s.textContent).join() === '3,1,1,2'`, 'summary');
    check(await run(`!!${made}.querySelector('.admin-hp-url')`), `${layout}: active links count updates and the new link stays`);
    await run(`[...${made}.querySelectorAll('button')].find(b => b.textContent === 'Done, I copied it').click(); true`);
    check(await run(`!${made}.children.length && document.activeElement.closest('.admin-hp-project')`), `${layout}: Done closes the link and keeps focus in the list`);

    // A failed refresh right after making a link never loses the link.
    await run(`window.__hp.refuse = 'admin_hackathon_projects'; true`);
    await press('Innovation Engine', 'Make a new link');
    await wait(`/could not load/.test(document.querySelector('.admin-hp .admin-hub-status').textContent)`, 'refresh failure');
    check(await run(`${made}.querySelector('.admin-hp-url')?.value.includes('#claim=')`), `${layout}: a failed refresh keeps the new link on screen`);
    await run(`window.__hp.refuse = null; [...${made}.querySelectorAll('button')].find(b => b.textContent === 'Done, I copied it').click(); document.querySelector('[data-tab=community]') && true`);
    await run(`document.querySelector('.admin-hp-back').click(); true`);
    await wait(`[...document.querySelectorAll('.admin-hub-action')].some(b => b.textContent.includes('CharlestonHacks projects'))`, 'Community again');
    await run(`[...document.querySelectorAll('.admin-hub-action')].find(b => b.textContent.includes('CharlestonHacks projects')).click(); true`);
    await wait(`document.querySelectorAll('.admin-hp-project').length === 3`, 'projects again');

    // Replacing an active link asks first; Cancel changes nothing.
    const before = await calls('admin_create_hackathon_claim_code');
    await press('Second Seating', 'Make a new link');
    check(await run(`!!${card('Second Seating')}.querySelector('.admin-hp-confirm') && document.activeElement.textContent.startsWith('Confirm: the current link stops working')`),
      `${layout}: replacing an active link asks once more, focused`);
    await press('Second Seating', 'Cancel');
    check((await calls('admin_create_hackathon_claim_code')) === before && await run(`document.activeElement.textContent === 'Make a new link'`), `${layout}: Cancel makes no new link and returns focus`);

    // Revoke.
    await press('Second Seating', 'Revoke link');
    await press('Second Seating', 'Confirm: revoke this link');
    await wait(`/Claim link revoked/.test(${card('Second Seating')}.innerText)`, 'revoked');
    check(await run(`/revoked/.test(document.querySelector('.admin-hp .admin-hub-status').textContent)`), `${layout}: revoking is confirmed and announced`);
    check(!(await run(`document.querySelector('.admin-hp-url')`)), `${layout}: after a refresh no earlier link is shown again`);

    // Remove one claim; then unpublish.
    await press('Second Seating', 'Remove claim');
    check(await run(`document.activeElement.textContent.includes('remove Ana <img src=x onerror=window.__xss=1>’s claim')`), `${layout}: removing a claim names whose`);
    await run(`document.activeElement.click(); true`);
    await wait(`/Claimed by 1/.test(${card('Second Seating')}.innerText)`, 'one claim left');
    const removed = await run(`JSON.stringify(window.__hp.calls.filter(c => c.name === 'admin_remove_hackathon_claim').at(-1).args)`);
    check(removed === JSON.stringify({ p_project: '11111111-1111-4111-8111-111111111111', p_member: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }), `${layout}: the right claim is removed`);
    await press('Second Seating', 'Unpublish');
    await press('Second Seating', 'Confirm: hide it from Discover');
    await wait(`/Not published/.test(${card('Second Seating')}.innerText)`, 'unpublished');
    check(await run(`![...${card('Second Seating')}.querySelectorAll('button')].some(b => b.textContent === 'Unpublish') && ![...document.querySelectorAll('.admin-hp button')].some(b => /^Publish/.test(b.textContent))`),
      `${layout}: unpublished; there is no Publish for admins`);

    // A refusal is reported.
    await run(`window.__hp.refuse = 'admin_create_hackathon_claim_code'; true`);
    await press('Innovation Engine', 'Make a new link');
    await press('Innovation Engine', 'Confirm: the current link stops working');
    await wait(`/could not be made: Admins only/.test(document.querySelector('.admin-hp .admin-hub-status').textContent)`, 'refusal');
    check(true, `${layout}: a server refusal is reported`);
    await run(`window.__hp.refuse = null; true`);

    check(await run(`(() => { const c = document.querySelector('#admin-tab-content'); return c.scrollWidth <= c.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1; })()`), `${layout}: nothing overflows`);
    check(await run(`[...document.querySelectorAll('.admin-hp button')].every(b => b.getBoundingClientRect().height >= 44)`), `${layout}: buttons are at least 44px tall`);
    await run(axe + ';true');
    const violations = await run(`axe.run(document.querySelector('.admin-hp'), {runOnly: {type: 'tag', values: ['wcag2a','wcag2aa','wcag21aa','wcag22aa']}}).then(r => r.violations.map(v => v.id))`);
    check(!violations.length, `${layout}: axe finds nothing (${violations})`);
    const shot = await app.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(`/tmp/admin-hackathon-${layout}.png`, Buffer.from(shot.data, 'base64'));

    await run(`document.querySelector('.admin-hp-back').click(); true`);
    await wait(`[...document.querySelectorAll('.admin-hub-action')].some(b => b.textContent.includes('CharlestonHacks projects'))`, 'back to Community');
    check(true, `${layout}: Back returns to Community`);
  }
  console.log(`${passed}/${passed} admin CharlestonHacks project checks passed`);
} finally { await app.close(); }
