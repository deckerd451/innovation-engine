#!/usr/bin/env node
// The Lantern Hour with other members, END TO END: several members in separate Chromium browsers on the
// real Clubhouse pages (charlestonhacks.github.io checkout, SITE_DIR, with multiplayer turned on for this
// machine only by ?coop=1), playing through the real functions of the DRAFT 20261217_clubhouse_coop.sql
// on a THROWAWAY LOCAL SUPABASE STACK. The pages' production API address is rerouted to the local stack.
//
//   API_URL, ANON_KEY, SERVICE_ROLE_KEY, DB_URL from `supabase status -o env` (CI)
//   PLAYWRIGHT_MODULE (optional): path to playwright's index.mjs
//
// Synthetic accounts only. Refuses any non-local API or database address. Room talk stays paused.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, existsSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const API = process.env.API_URL.replace(/\/$/, '');
const DB = process.env.DB_URL;
const ANON = process.env.ANON_KEY;
const SERVICE = process.env.SERVICE_ROLE_KEY;
const SITE = path.resolve(process.env.SITE_DIR || '../charlestonhacks.github.io');
const PROD = 'https://mqbsjlgnsirqsmfnreqd.supabase.co';
const PROD_KEY = 'sb_publishable_hKGoZiLtCe6BxgQjG23h2Q_hbGC-At3';
for (const u of [API, DB]) {
  const host = new URL(u.replace(/^postgres(ql)?:/, 'http:')).hostname;
  if (!['127.0.0.1', 'localhost', '::1', '[::1]', ''].includes(host)) throw new Error(`refusing non-local address ${host}`);
}
const { chromium, devices } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');

const report = { started: new Date().toISOString(), checks: [] };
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

async function member(label, name) {
  const email = `coop-e2e-${label}-${randomUUID().slice(0, 8)}@example.test`;
  const password = randomUUID();
  const post = async (p, body, key) => { const r = await fetch(`${API}${p}`, { method: 'POST', headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };
  const u = await post('/auth/v1/admin/users', { email, password, email_confirm: true }, SERVICE);
  if (u.status >= 300) throw new Error(`create user ${u.status}`);
  const cid = psql(`INSERT INTO public.community (user_id, name, onboarding_completed, profile_completed) VALUES ('${u.json.id}', ${q(name)}, true, true) RETURNING id`);
  const t = await post('/auth/v1/token?grant_type=password', { email, password }, ANON);
  if (t.status !== 200) throw new Error(`sign in ${t.status}`);
  return { label, name, userId: u.json.id, cid, session: t.json };
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const site = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let f = path.join(SITE, p);
  if (f !== SITE && !f.startsWith(SITE + path.sep)) { res.writeHead(403); res.end(); return; }
  if (existsSync(f) && statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!existsSync(f)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
  res.end(readFileSync(f));
});
await new Promise((r) => site.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${site.address().port}`;

let browser;
async function open(m, { mobile = false, coop = true } = {}) {
  const ctx = await browser.newContext(mobile ? { ...devices['iPhone 13'] } : { viewport: { width: 1280, height: 860 } });
  await ctx.addInitScript(([session]) => {
    if (!localStorage.getItem('__e2e')) { localStorage.setItem('__e2e', '1'); if (session) localStorage.setItem('supabase.auth.token', session); }
  }, [JSON.stringify(m.session)]);
  await ctx.route(`${PROD}/**`, async (route) => {
    const req = route.request(); const u = new URL(req.url());
    const headers = { ...req.headers(), apikey: ANON };
    if (!headers.authorization || headers.authorization === `Bearer ${PROD_KEY}`) headers.authorization = `Bearer ${ANON}`;
    try { const resp = await route.fetch({ url: `${API}${u.pathname}${u.search}`, headers }); await route.fulfill({ response: resp, body: await resp.body() }); } catch { await route.abort(); }
  });
  await ctx.route(/charlestonhacks-events|workers\.dev|googletagmanager|google-analytics/, (route) => route.abort());
  const page = await ctx.newPage();
  page.__errors = []; page.on('pageerror', (e) => page.__errors.push(String(e)));
  page.__rpc = []; page.on('request', (r) => { const mm = r.url().match(/\/rpc\/(clubhouse_\w+)/); if (mm) page.__rpc.push(mm[1]); });
  page.on('dialog', (d) => d.accept());
  await page.goto(`${BASE}/clubhouse/${coop ? '?coop=1' : ''}`);
  return page;
}
const out = (page) => page.evaluate(() => document.querySelector('#out').innerText.replace(/\n?\(real member\)\n?/g, ''));
async function type(page, text) { await page.fill('#cmd', text); await page.press('#cmd', 'Enter'); await sleep(150); }
async function sees(page, text, ms = 15000) {
  try { await page.waitForFunction((t) => document.querySelector('#out').innerText.replace(/\n?\(real member\)\n?/g, '').includes(t), text, { timeout: ms }); return true; } catch { return false; }
}
async function never(page, text, ms = 9000) { await sleep(ms); return !(await out(page)).includes(text); }
async function start(page, gameName) {
  await type(page, gameName); await type(page, 'skip');
  await page.waitForFunction(() => /Signed in as/.test(document.querySelector('#who')?.textContent || '') && !document.querySelector('#presence').hidden, null, { timeout: 20000 });
  await type(page, 'n'); await type(page, 'w'); // porch → lobby → lounge
}
async function panel(page, fn) {
  const mobile = await page.evaluate(() => window.matchMedia('(max-width: 860px)').matches);
  if (mobile) { await page.click('#panelBtn'); await sleep(250); }
  await fn();
  if (mobile) await page.click('#panelBtn');
}
async function appear(page) {
  await panel(page, () => page.click('#presenceBtn'));
  await page.waitForFunction(() => document.querySelector('#presenceBtn').getAttribute('aria-pressed') === 'true', null, { timeout: 15000 });
  await sleep(800);
}
const press = (page, cmd) => page.locator(`#out button.k[data-c="${cmd}"]`).last().click();

async function main() {
  psqlFile('scripts/tests/clubhouse-social/e2e-fixtures.sql');
  psql('DELETE FROM private.clubhouse_coop_rounds; DELETE FROM private.clubhouse_social_blocks; DELETE FROM private.clubhouse_social_silences; DELETE FROM private.clubhouse_presence');
  psql('UPDATE private.clubhouse_social_switch SET enabled = false; UPDATE private.clubhouse_presence_switch SET enabled = true; UPDATE private.clubhouse_coop_switch SET enabled = false');
  check(psql('SELECT enabled::text FROM private.clubhouse_social_switch') === 'false', 'room talk stays paused throughout');

  const A = await member('ada', 'Ada Lovelace'); const B = await member('ben', 'Ben Franklin'); const C = await member('cy', 'Cy Twombly');
  browser = await chromium.launch();

  // Off by default: without ?coop=1 the page has no multiplayer and never calls it.
  const plain = await open(A, { coop: false });
  await start(plain, 'ada'); await appear(plain);
  await type(plain, 'lantern hour with others'); await sleep(2500);
  check(!plain.__rpc.some((f) => f.startsWith('clubhouse_coop')) && plain.__rpc.includes('clubhouse_social_sync'), 'off by default: the ordinary page syncs exactly as before and never calls multiplayer', plain.__rpc.join(','));
  check(!(await out(plain)).includes('light a lantern by the bookshelf'), 'off by default: no multiplayer commands');
  await panel(plain, () => plain.click('#presenceBtn')); await plain.context().close();

  // With the client on but the server switch off: refused politely; solo still works.
  const pa = await open(A); const pb = await open(B); const pc = await open(C, { mobile: true });
  await start(pa, 'ada'); await start(pb, 'ben'); await start(pc, 'cy');
  await appear(pa); await appear(pb); await appear(pc);
  check(pa.__rpc.includes('clubhouse_coop_sync'), 'with ?coop=1 the single sync goes through clubhouse_coop_sync');
  await type(pa, 'lantern hour with others');
  check(await sees(pa, 'switched off right now'), 'server switch off: told plainly, pointed to the solo Lantern Hour');
  psql('UPDATE private.clubhouse_coop_switch SET enabled = true, pilot_only = false');
  await sleep(11000); // the next ordinary sync

  // Invitation, NOT NOW, JOIN, START.
  await type(pa, 'lantern hour with others');
  check(await sees(pa, 'You light a lantern by the bookshelf'), 'Ada lights a lantern for others');
  check(await sees(pb, 'Ada Lovelace● has lit a lantern') && await sees(pc, 'Ada Lovelace● has lit a lantern'), 'Ben and Cy (iPhone) in the lounge are invited');
  check((await out(pb)).includes('optional'), 'the invitation says it is optional');
  await press(pc, 'not now lantern');
  check(await sees(pc, 'Nobody is told'), 'Cy says NOT NOW: nothing is sent');
  check(!pc.__rpc.some((f) => ['clubhouse_coop_accept', 'clubhouse_coop_leave'].includes(f)), 'declining calls nothing');
  await press(pb, 'join lantern');
  check(await sees(pb, 'You take a lantern from the hook'), 'Ben joins from the invitation');
  await type(pb, 'start');
  check(await sees(pa, 'The lanterns are lit') && await sees(pb, 'The lanterns are lit'), 'the lanterns are lit for both');
  check(await sees(pa, 'Ben Franklin● lights a lantern at') && await sees(pb, 'Ada Lovelace● lights a lantern at'), 'each sees the other arrive (verified names, marked ●)');
  const gaps = []; let last = 0;
  pa.on('request', (r) => { if (r.url().includes('clubhouse_coop_sync')) { const t = Date.now(); if (last) gaps.push(t - last); last = t; } });
  await sleep(10000);
  check(gaps.length >= 2 && gaps.every((g) => g < 4500), `in a round the refresh is ~3 s (${gaps.join(', ')} ms)`);

  // Play: fixed signals, shared actions, local looking.
  await type(pa, 'ooh');
  check(await sees(pb, 'Ada Lovelace●: “Ooh, look at this.”'), 'a signal reaches the other player');
  await type(pb, 'look');
  check(await sees(pb, 'Your lantern lights') && await never(pa, 'Your lantern lights the', 4000), 'LOOK is answered locally and shown to nobody else');
  await type(pa, 'say hello in here');
  check(await never(pb, 'hello in here', 5000), 'no free text reaches anyone (talk is paused, and the round has none)');
  await type(pa, 'ready'); await type(pb, 'ready');
  check(await sees(pa, 'THE BACK ROOM became') && await sees(pb, 'THE BACK ROOM became'), 'everyone READY: the room opens for both');
  check(psql(`SELECT status FROM private.clubhouse_coop_rounds ORDER BY created_at DESC LIMIT 1`) === 'done', 'and the server agrees the round is done');
  await type(pb, 'keep postcard');
  check(await sees(pb, 'from an evening with other members'), 'Ben keeps a postcard');
  const saved = await pb.evaluate(() => Object.entries(localStorage).filter(([k]) => !k.includes('supabase')).map(([, v]) => v).join('\n'));
  check(saved.includes('other members') && !saved.includes('Ada') && !saved.includes('Lovelace'), 'the saved postcard carries no names');
  await type(pa, 'quit'); await type(pb, 'quit');
  check(await sees(pa, 'step back out into the lounge'), 'QUIT returns to the Clubhouse');
  await type(pa, 'look');
  check(await sees(pa, 'Pine floorboards'), 'the ordinary Clubhouse carries on');

  // Leaving by hiding: Cy hosts, Ben joins, Ben presses Hide me: his seat leaves; Cy carries on.
  await type(pc, 'lantern hour with others');
  check(await sees(pc, 'You light a lantern by the bookshelf'), 'Cy (iPhone) lights a lantern');
  check(await sees(pb, 'Cy Twombly● has lit a lantern'), 'Ben is invited');
  check(await sees(pa, 'Cy Twombly● has lit a lantern'), 'Ada, in the same room, is invited too (control for the block check below)');
  await type(pb, 'join lantern'); await type(pc, 'start');
  check(await sees(pc, 'The lanterns are lit'), 'second round under way');
  await panel(pb, () => pb.click('#presenceBtn'));
  check(await sees(pc, 'Ben Franklin● hangs up their lantern and steps out'), 'Ben hides: his lantern leaves the shared room, and Cy carries on');
  check(psql(`SELECT left_reason FROM private.clubhouse_coop_seats s JOIN public.community c ON c.id = s.community_id WHERE c.name = 'Ben Franklin' ORDER BY joined_at DESC LIMIT 1`) === 'leave', 'the server recorded Ben\'s seat as left');

  // A block: the blocked member is never invited by the blocker's lantern.
  await type(pc, 'quit'); await sleep(1500);
  psql(`DELETE FROM private.clubhouse_coop_rounds; INSERT INTO private.clubhouse_social_blocks (blocker, blocked) VALUES ('${C.cid}', '${A.cid}')`);
  const before = (await out(pa)).split('Cy Twombly● has lit a lantern').length;
  await type(pc, 'lantern hour with others');
  check(await sees(pc, 'You light a lantern by the bookshelf'), 'Cy lights another lantern');
  await sleep(12000);
  check((await out(pa)).split('Cy Twombly● has lit a lantern').length === before, 'Ada (blocked by Cy) is not invited');
  await type(pa, 'join lantern');
  check(await sees(pa, 'Nobody here is looking for company'), 'and cannot join it');

  // A background tab: the browser's away call with the 20261222 away hold, together. Runs only when the Clubhouse
  // under test has the away client and the database has the away function (otherwise says so and skips).
  const awayClient = readFileSync(path.join(SITE, 'clubhouse/coop.js'), 'utf8').includes("'clubhouse_coop_away'");
  const awayServer = psql(`SELECT (to_regprocedure('public.clubhouse_coop_away(uuid, uuid)') IS NOT NULL)::text`) === 'true';
  console.log(`NOTE background-tab checks: client ${awayClient ? 'has' : 'lacks'} the away call, database ${awayServer ? 'has' : 'lacks'} the away hold`);
  if (awayClient && awayServer) {
    const count = async (page, t) => (await out(page)).split(t).length - 1;
    const seesNew = async (page, t, ms = 15000) => { const n = await count(page, t); const end = Date.now() + ms; while (Date.now() < end) { if (await count(page, t) > n) return true; await sleep(300); } return false; };
    const visibility = (page, hidden) => page.evaluate((h) => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
    const lapseBen = () => psql(`UPDATE private.clubhouse_presence SET expires_at = now() - interval '1 second' WHERE community_id = '${B.cid}'`);
    const benSeat = (col) => psql(`SELECT coalesce(${col}::text, '') FROM private.clubhouse_coop_seats WHERE community_id = '${B.cid}' ORDER BY joined_at DESC LIMIT 1`);
    psql('DELETE FROM private.clubhouse_social_blocks');
    await type(pc, 'quit'); await sleep(1500); psql('DELETE FROM private.clubhouse_coop_rounds');
    await appear(pb); await sleep(11000);
    const invited = seesNew(pb, 'Cy Twombly● has lit a lantern', 25000);
    await type(pc, 'lantern hour with others');
    const seen = await invited; // Ben's next sync (about 10 s at rest) brings the invitation
    const took = seesNew(pb, 'You take a lantern from the hook');
    await type(pb, 'join lantern');
    const joined = await took;
    const lit = seesNew(pc, 'The lanterns are lit');
    await sleep(1500); await type(pc, 'start');
    check(seen && joined && await lit, 'background: a new round, Cy hosting, Ben seated', `invited ${seen} joined ${joined}`);
    const stepped = seesNew(pc, 'Ben Franklin● has stepped away for a moment');
    const hiddenAt = Date.now();
    await visibility(pb, true); await sleep(1500);
    const calls = pb.__rpc.length;
    check(pb.__rpc.filter((f) => f === 'clubhouse_coop_away').length === 1, 'background: Ben\'s tab calls clubhouse_coop_away once');
    lapseBen();
    check(await stepped, 'background: Cy sees that Ben stepped away');
    await sleep(Math.max(0, 21000 - (Date.now() - hiddenAt)));
    check(pb.__rpc.length === calls, 'background: nothing more is sent while hidden (no polling)', pb.__rpc.slice(calls).join(','));
    check(benSeat('left_at') === '' && benSeat('away_since') !== '', 'background: the server holds Ben\'s seat past his lapsed lease');
    const back = seesNew(pc, 'Ben Franklin● is back.');
    await visibility(pb, false);
    check(await sees(pb, 'Welcome back. Your lantern stayed lit'), 'background: back in time, Ben is welcomed back with his lantern');
    check(await back, 'background: and Cy sees Ben is back');
    // Away too long: stepped out as away, told gently to both.
    const burns = seesNew(pc, "Ben Franklin●'s lantern burns low and goes out while they're away");
    const hidden2 = Date.now();
    await visibility(pb, true); await sleep(1500); lapseBen();
    psql(`UPDATE private.clubhouse_coop_seats SET away_since = now() - interval '7 minutes' WHERE community_id = '${B.cid}' AND left_at IS NULL`);
    psql('SELECT private.clubhouse_coop_cleanup()');
    check(await burns, 'background: not back within the hold, Cy is told Ben\'s lantern went out');
    check(benSeat('left_reason') === 'away' && benSeat('name') === '', 'background: the server recorded away and forgot the name');
    await sleep(Math.max(0, 21000 - (Date.now() - hidden2)));
    await visibility(pb, false);
    check(await sees(pb, 'Your lantern went out while this tab was in the background'), 'background: Ben is told why when he returns');
    // Put things back as the next part expects: Ben hidden, Cy's lantern lit and waiting.
    await type(pc, 'quit'); await sleep(1500); psql('DELETE FROM private.clubhouse_coop_rounds');
    await panel(pb, () => pb.click('#presenceBtn')); await sleep(1500);
    const relit = seesNew(pc, 'You light a lantern by the bookshelf');
    await type(pc, 'lantern hour with others');
    check(await relit, 'background: (reset) Cy lights a lantern again');
  }

  // Signing out steps out of a round.
  psql('DELETE FROM private.clubhouse_social_blocks');
  await appear(pb); await sleep(11000);
  await type(pb, 'join lantern');
  check(await sees(pb, 'You take a lantern'), 'Ben joins Cy');
  await panel(pb, () => pb.click('#signoutBtn'));
  await sleep(3000);
  check(psql(`SELECT count(*) FROM private.clubhouse_coop_seats s JOIN public.community c ON c.id = s.community_id WHERE c.name = 'Ben Franklin' AND s.left_at IS NULL`) === '0', 'signing out leaves the round first');

  for (const [n, p] of [['Ada', pa], ['Ben', pb], ['Cy', pc]]) check(!p.__errors.length, `${n}: no page errors`, p.__errors.join(' | '));
  if (failures) for (const [n, p] of [['Ada', pa], ['Ben', pb], ['Cy', pc]]) console.log(`DIAG ${n}: rpc ${p.__rpc.slice(-12).join(',')}\n${(await out(p)).slice(-700)}`);
  psql('UPDATE private.clubhouse_coop_switch SET enabled = false');
  await browser.close(); site.close();
  report.finished = new Date().toISOString(); report.failures = failures;
  if (process.env.REPORT) writeFileSync(process.env.REPORT, JSON.stringify(report, null, 2));
  console.log(`\n${report.checks.length - failures}/${report.checks.length} checks passed`);
  process.exit(failures ? 1 : 0);
}
main().catch(async (e) => { console.error(e); try { for (const p of browser ? browser.contexts().flatMap((c) => c.pages()) : []) console.log('DIAG', (p.__rpc || []).slice(-12).join(','), '\n', (await out(p)).slice(-700)); } catch { /* */ } try { await browser?.close(); } catch { /* */ } site.close(); process.exit(1); });
