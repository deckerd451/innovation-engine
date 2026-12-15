#!/usr/bin/env node
// Clubhouse social, END TO END: several members in separate Chromium browsers
// on the real Clubhouse pages (charlestonhacks.github.io checkout, SITE_DIR),
// talking through the real functions on a THROWAWAY LOCAL SUPABASE STACK.
// The pages' production API address is rerouted to the local stack.
//
//   MODE=stack (CI): API_URL, ANON_KEY, SERVICE_ROLE_KEY, DB_URL from `supabase status -o env`
//   MODE=local (smoke): API_URL of local-api.mjs, DB_URL of a scratch Postgres,
//     SUPABASE_BUNDLE=path to a bundled supabase-js (no esm.sh in the sandbox)
//   PLAYWRIGHT_MODULE (optional): path to playwright's index.mjs
//
// Synthetic accounts only. Refuses any non-local API or database address.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, existsSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const MODE = process.env.MODE || 'stack';
const API = process.env.API_URL.replace(/\/$/, '');
const DB = process.env.DB_URL;
const ANON = process.env.ANON_KEY || 'local-anon';
const SERVICE = process.env.SERVICE_ROLE_KEY;
const SITE = path.resolve(process.env.SITE_DIR || '../charlestonhacks.github.io');
const PROD = 'https://mqbsjlgnsirqsmfnreqd.supabase.co';
const PROD_KEY = 'sb_publishable_hKGoZiLtCe6BxgQjG23h2Q_hbGC-At3';
for (const u of [API, DB]) {
  const host = new URL(u.replace(/^postgres(ql)?:/, 'http:')).hostname;
  if (!['127.0.0.1', 'localhost', '::1', '[::1]', ''].includes(host)) throw new Error(`refusing non-local address ${host}`);
}
const { chromium, devices } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');

const report = { started: new Date().toISOString(), mode: MODE, checks: [] };
let failures = 0;
function check(cond, label, detail = '') {
  report.checks.push({ label, ok: !!cond, detail: String(detail).slice(0, 300) });
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${label}${detail && !cond ? ` :: ${String(detail).slice(0, 300)}` : ''}`);
  if (!cond) failures += 1;
}
const psql = (sql) => execFileSync('psql', [DB, '-X', '-At', '-q', '-v', 'ON_ERROR_STOP=1', '-c', sql], { encoding: 'utf8' }).trim();
const psqlFile = (rel) => execFileSync('psql', [DB, '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-f', path.join(ROOT, rel)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------------------------------------------------------------- members */
async function member(label, name, { admin = false } = {}) {
  if (MODE === 'local') {
    const userId = psql('INSERT INTO auth.users DEFAULT VALUES RETURNING id');
    const sid = psql(`INSERT INTO auth.sessions (user_id) VALUES ('${userId}') RETURNING id`);
    const cid = psql(`INSERT INTO public.community (user_id, name, onboarding_completed, profile_completed, user_role) VALUES ('${userId}', ${q(name)}, true, true, ${admin ? "'Admin'" : 'NULL'}) RETURNING id`);
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const exp = Math.floor(Date.now() / 1000) + 86400;
    const token = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: userId, session_id: sid, role: 'authenticated', aud: 'authenticated', exp })}.local`;
    return { label, name, userId, cid, session: { access_token: token, refresh_token: 'local', token_type: 'bearer', expires_in: 86400, expires_at: exp, user: { id: userId, aud: 'authenticated', role: 'authenticated', email: `${label}@example.test` } } };
  }
  const email = `e2e-${label}-${randomUUID().slice(0, 8)}@example.test`;
  const password = randomUUID();
  const post = async (p, body, key) => { const r = await fetch(`${API}${p}`, { method: 'POST', headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };
  const u = await post('/auth/v1/admin/users', { email, password, email_confirm: true }, SERVICE);
  if (u.status >= 300) throw new Error(`create user ${u.status}`);
  const cid = psql(`INSERT INTO public.community (user_id, name, onboarding_completed, profile_completed, user_role) VALUES ('${u.json.id}', ${q(name)}, true, true, ${admin ? "'Admin'" : 'NULL'}) RETURNING id`);
  const t = await post('/auth/v1/token?grant_type=password', { email, password }, ANON);
  if (t.status !== 200) throw new Error(`sign in ${t.status}`);
  return { label, name, userId: u.json.id, cid, session: t.json };
}

/* ---------------------------------------------------------------- the site */
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webp': 'image/webp' };
const site = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let f = path.join(SITE, p);
  if (f !== SITE && !f.startsWith(SITE + path.sep)) { res.writeHead(403); res.end(); return; }
  if (existsSync(f) && statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!existsSync(f)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
  res.end(readFileSync(f));
});
await new Promise((r) => site.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${site.address().port}`;
const BUNDLE = process.env.SUPABASE_BUNDLE ? readFileSync(process.env.SUPABASE_BUNDLE) : null;

let browser;
const contexts = [];
async function open(m, { mobile = false, path: p = '/clubhouse/' } = {}) {
  const ctx = await browser.newContext(mobile ? { ...devices['iPhone 13'] } : { viewport: { width: 1280, height: 860 } });
  contexts.push(ctx);
  await ctx.addInitScript(([session]) => {
    if (!localStorage.getItem('__e2e')) { localStorage.setItem('__e2e', '1'); if (session) localStorage.setItem('supabase.auth.token', session); }
  }, [m ? JSON.stringify(m.session) : null]);
  await ctx.route(`${PROD}/**`, async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const headers = { ...req.headers(), apikey: ANON };
    if (!headers.authorization || headers.authorization === `Bearer ${PROD_KEY}`) headers.authorization = `Bearer ${ANON}`;
    try {
      const resp = await route.fetch({ url: `${API}${u.pathname}${u.search}`, headers });
      const body = await resp.body();
      ctx.__bytes = (ctx.__bytes || 0) + body.length;
      await route.fulfill({ response: resp, body });
    } catch { await route.abort(); }
  });
  await ctx.route('https://esm.sh/**', (route) => (BUNDLE && route.request().url().includes('@supabase/supabase-js')
    ? route.fulfill({ status: 200, contentType: 'text/javascript', body: BUNDLE }) : BUNDLE ? route.abort() : route.continue()));
  await ctx.route(/charlestonhacks-events|workers\.dev|googletagmanager|google-analytics/, (route) => route.abort());
  const page = await ctx.newPage();
  page.__errors = [];
  page.on('pageerror', (e) => page.__errors.push(String(e)));
  page.__console = [];
  page.on('console', (msg) => { page.__console.push(`${msg.type()}: ${msg.text()}`.slice(0, 300)); if (page.__console.length > 60) page.__console.shift(); });
  page.on('response', (r) => { if (r.status() >= 400 && new URL(r.url()).origin === PROD) page.__console.push(`http ${r.status()} ${new URL(r.url()).pathname}`); });
  page.on('dialog', (d) => d.accept());
  page.__member = m;
  await page.goto(BASE + p);
  return page;
}
const out = (page) => page.evaluate(() => document.querySelector('#out').innerText.replace(/\n?\(real member\)\n?/g, ''));
async function type(page, text) { await page.fill('#cmd', text); await page.press('#cmd', 'Enter'); await sleep(120); }
async function sees(page, text, ms = 14000) {
  try { await page.waitForFunction((t) => document.querySelector('#out').innerText.replace(/\n?\(real member\)\n?/g, '').includes(t), text, { timeout: ms }); return true; } catch { return false; }
}
async function never(page, text, ms = 12000) { await sleep(ms); return !(await out(page)).includes(text); }
async function start(page, gameName) {
  await type(page, gameName); await type(page, 'skip');
  try {
    await page.waitForFunction(() => /Signed in as/.test(document.querySelector('#who')?.textContent || '') && !document.querySelector('#presence').hidden, null, { timeout: 20000 });
  } catch (e) {
    const diag = await page.evaluate(() => ({ who: document.querySelector('#who')?.textContent, presenceHidden: document.querySelector('#presence')?.hidden,
      presenceText: document.querySelector('#presenceText')?.textContent, stored: (localStorage.getItem('supabase.auth.token') || '').slice(0, 60),
      keys: Object.keys(localStorage), tail: document.querySelector('#out').innerText.slice(-400) }));
    console.log('DIAG', JSON.stringify(diag), '\nERRORS', JSON.stringify(page.__errors), '\nCONSOLE', JSON.stringify(page.__console.slice(-25)));
    throw e;
  }
}
async function appear(page) {
  const mobile = await page.evaluate(() => window.matchMedia('(max-width: 860px)').matches);
  if (mobile) { await page.click('#panelBtn'); await sleep(250); }
  await page.click('#presenceBtn');
  if (mobile) { await page.click('#panelBtn'); }
  await page.waitForFunction(() => document.querySelector('#presenceBtn').getAttribute('aria-pressed') === 'true', null, { timeout: 15000 });
  await sleep(800);
}
async function menu(page, needle, action) {
  const line = page.locator('#out p.real-say', { hasText: needle }).last();
  await line.locator('.msg-more').click();
  await line.locator('.msg-menu button', { hasText: action }).click();
  return line;
}

/* ---------------------------------------------------------------- run */
async function main() {
  psqlFile('scripts/tests/clubhouse-social/e2e-fixtures.sql');
  psql('DELETE FROM private.clubhouse_social_messages; DELETE FROM private.clubhouse_social_reports; DELETE FROM private.clubhouse_social_blocks; DELETE FROM private.clubhouse_social_silences; DELETE FROM private.clubhouse_presence');
  psql('UPDATE private.clubhouse_social_switch SET enabled = false, reports_enabled = false; DELETE FROM private.clubhouse_social_moderators; UPDATE private.clubhouse_presence_switch SET enabled = true');

  const A = await member('ada', 'Ada Lovelace');
  const B = await member('ben', 'Ben Franklin');
  const C = await member('cy', 'Cy Twombly');
  const A2 = await member('alan', 'Alan Turing');
  const M = await member('mod', 'Mo Derator', { admin: true });
  psql(`INSERT INTO private.clubhouse_social_moderators (community_id) VALUES ('${M.cid}')`);
  psqlFile('supabase/sql/ops/clubhouse_social_reports_on.sql');
  psqlFile('supabase/sql/ops/clubhouse_social_resume.sql');

  browser = await chromium.launch();
  const pa = await open(A); const pb = await open(B); const pc = await open(C, { mobile: true });
  await start(pa, 'ada'); await start(pb, 'ben'); await start(pc, 'cy');
  check(await pa.locator('#chips .chip-real').count() === 0, 'before appearing: no talk controls');
  await appear(pa); await appear(pb); await appear(pc);
  check(await sees(pc, 'Real members here: Ada Lovelace● and Ben Franklin●.'), 'appearing last, Cy is told who is really here');
  check(await sees(pa, 'You can talk with the real members here') && (await out(pa)).split('You can talk with the real members here').length === 2, 'how talking works is explained once');
  check(await pa.locator('#chips .chip-real').count() === 2 && await pc.locator('#chips .chip-real').count() === 2, 'WAVE and SAY… controls on desktop and iPhone');

  // Talk.
  await type(pa, 'say Hello from the porch!');
  check(await sees(pa, 'You say, “Hello from the porch!”'), 'Ada sees her own line once the server confirms it');
  check(await sees(pb, 'Ada Lovelace● says, “Hello from the porch!”') && await sees(pc, 'Ada Lovelace● says, “Hello from the porch!”'), 'Ben and Cy (iPhone) receive it in the same room');
  await pc.tap('#chips button[data-say]'); await pc.keyboard.type('hi from my phone'); await pc.keyboard.press('Enter');
  check(await sees(pa, 'Cy Twombly● says, “hi from my phone”'), 'iPhone SAY… reaches Ada');
  await type(pb, 'wave to ada');
  check(await sees(pa, 'Ben Franklin● waves to you.') && await sees(pc, 'Ben Franklin● waves to Ada Lovelace●.'), 'WAVE TO: Ada sees "to you", Cy sees it too');
  const syncs = [];
  pa.on('request', (r) => { if (r.url().includes('clubhouse_social_sync')) syncs.push(Date.now()); });
  await sleep(9500);
  const gaps = syncs.slice(1).map((t, i) => t - syncs[i]);
  check(gaps.length >= 2 && gaps.every((g) => g < 4500), `during the conversation Ada's refresh is ~3 s (${gaps.join(', ')} ms)`);

  // Same room only, and nothing from before you arrive.
  await type(pc, 'n');
  await sleep(1500);
  await type(pa, 'say porch only');
  check(await sees(pb, 'porch only') && await never(pc, 'porch only', 7000), 'Cy, now in the lobby, does not receive porch talk');
  await type(pc, 's');
  check(await never(pc, 'porch only', 7000), 'walking back does not show what was said while away');

  // Mute (this tab only).
  await type(pb, 'mute ada');
  await type(pa, 'say can you hear me');
  check(await sees(pc, 'can you hear me') && await never(pb, 'can you hear me', 6000), 'Ben muted Ada: Cy hears her, Ben does not');
  await type(pb, 'unmute ada');

  // Block (both ways) from the ⋯ menu, on the iPhone.
  await menu(pc, 'can you hear me', 'Block');
  check(await sees(pc, 'Blocked Ada Lovelace'), 'Cy blocks Ada from her message');
  await type(pa, 'say after the block');
  check(await sees(pb, 'after the block') && await never(pc, 'after the block', 6000), 'blocked: Cy no longer receives Ada');
  await type(pc, 'say cy talking');
  check(await sees(pb, 'cy talking') && await never(pa, 'cy talking', 6000), 'blocked: Ada no longer receives Cy');
  await type(pa, 'wave to cy');
  check(await sees(pa, 'Nobody by that name is here.'), 'Ada cannot wave to Cy (same answer as absent)');

  // Report.
  await type(pa, 'say this is a nasty line');
  check(await sees(pb, 'this is a nasty line'), 'Ben receives the line');
  const rl = await menu(pb, 'this is a nasty line', 'Report');
  check((await rl.locator('.msg-menu').innerText()).includes('deleted within 90 days'), 'the report step says what happens to the copy');
  await rl.locator('.msg-menu button', { hasText: 'Harassment' }).click();
  await rl.locator('.msg-menu button', { hasText: /^Report$/ }).click();
  check(await sees(pb, 'was reported to the CharlestonHacks moderators'), 'Ben\'s report is accepted');

  // Moderation panel.
  const pbm = await open(B, { path: '/clubhouse/moderate/' });
  await sleep(2500);
  check((await pbm.locator('#state').innerText()).includes('isn\'t one') && await pbm.locator('#panel').isHidden(), 'Ben (not a moderator) gets nothing on the panel');
  const pm = await open(M, { path: '/clubhouse/moderate/' });
  await pm.waitForSelector('#open article', { timeout: 15000 }).catch(() => {});
  const card = pm.locator('#open article').first();
  const ct = await card.innerText().catch(() => '');
  check(ct.includes('this is a nasty line') && ct.includes('Harassment') && ct.includes('Ben Franklin') && ct.includes('still on screens'), 'the moderator sees the pending report and its content', ct);
  await card.locator('input').fill('e2e');
  await card.locator('button', { hasText: 'Remove + silence 1 day' }).click();
  await pm.waitForSelector('#open >> text=Nothing to review.', { timeout: 10000 }).catch(() => {});
  check((await pm.locator('#notice').innerText()).includes('silenced 1 day') && (await pm.locator('#silences').innerText()).includes('Ada Lovelace'), 'remove + silence: listed as silenced');
  let gone = false;
  for (let i = 0; i < 12 && !gone; i++) { await sleep(1000); gone = !(await out(pb)).includes('this is a nasty line'); }
  check(gone, 'the removed message disappears from Ben\'s screen');
  await type(pa, 'say am I silenced');
  check(await sees(pa, 'A moderator has paused your messages'), 'Ada is told she is silenced');
  await pm.locator('#silences button', { hasText: 'Lift now' }).click();
  await sleep(1200);
  await type(pa, 'say back again');
  check(await sees(pb, 'back again'), 'after the silence is lifted Ada can talk');

  // Account switching on Ada's browser: sign out, sign in as Alan.
  await pa.click('#signoutBtn');
  await pa.waitForFunction(() => !document.querySelector('#out .has-real'), null, { timeout: 10000 }).catch(() => {});
  const leftover = await pa.evaluate(() => document.querySelector('#out').innerText);
  check(!/Ben Franklin●|Cy Twombly●|back again|Hello from the porch/.test(leftover.replace(/\n?\(real member\)\n?/g, '')), 'signing out clears every member line and your own talk');
  // Wait until sign-out has finished (it clears the stored session asynchronously) before signing in as Alan.
  await pa.waitForFunction(() => !localStorage.getItem('supabase.auth.token') && /not signed in|Visiting/i.test(document.querySelector('#who')?.textContent || ''), null, { timeout: 15000 });
  await pa.evaluate((s) => localStorage.setItem('supabase.auth.token', s), JSON.stringify(A2.session));
  await pa.reload();
  await start(pa, 'alan');
  await appear(pa);
  check(!(await out(pa)).includes('back again') && !(await out(pa)).includes('nasty'), 'Alan on the same browser sees none of Ada\'s conversation');
  await type(pb, 'say welcome alan');
  check(await sees(pa, 'Ben Franklin● says, “welcome alan”'), 'Alan hears what is said after he arrives');
  await type(pa, 'blocks');
  check(await sees(pa, 'You haven\'t blocked anyone.'), 'Alan does not inherit anyone\'s blocks');

  // Hiding clears; the pause switch stops talk but not presence.
  await pb.click('#presenceBtn'); await sleep(800);
  check(await pb.locator('#out .has-real').count() === 0, 'hiding clears Ben\'s window');
  await appear(pb);
  psqlFile('supabase/sql/ops/clubhouse_social_pause.sql');
  let chipsGone = false;
  for (let i = 0; i < 15 && !chipsGone; i++) { await sleep(1000); chipsGone = (await pb.locator('#chips .chip-real').count()) === 0; }
  check(chipsGone, 'pause: talk controls disappear within one refresh');
  await type(pb, 'say paused?');
  check(!(await sees(pa, 'paused?', 6000)) && (await pb.locator('#presenceHere li').count()) >= 1, 'pause: nothing is sent, presence still lists who is here');
  psqlFile('supabase/sql/ops/clubhouse_social_resume.sql');

  // Never in saved adventures.
  const saved = await pb.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('ch:clubhouse')).map((k) => localStorage.getItem(k)).join('|'));
  check(saved.length > 0 && !/Hello from the porch|nasty|welcome alan|Ada Lovelace|Cy Twombly/.test(saved), 'no conversation in saved adventures');
  const errs = [pa, pb, pc, pm].flatMap((p) => p.__errors);
  check(!errs.length, `no page errors ${errs.slice(0, 2)}`);

  for (const c of contexts) await c.close();
  await browser.close(); site.close();
  psql('UPDATE private.clubhouse_social_switch SET enabled = false, reports_enabled = false');
  writeFileSync(process.env.REPORT || 'clubhouse-social-e2e.json', JSON.stringify(report, null, 2));
  console.log(`\n${failures} failure(s), ${report.checks.length} checks`);
  process.exit(failures ? 1 : 0);
}
main().catch(async (e) => { console.error(e); try { await browser?.close(); } catch { /* */ } process.exit(1); });
