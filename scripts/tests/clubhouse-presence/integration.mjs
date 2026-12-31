#!/usr/bin/env node
// Clubhouse presence: integration checks and load measurements against a
// THROWAWAY LOCAL SUPABASE STACK (supabase start), through the real Auth
// (GoTrue), Data API (PostgREST behind Kong) and pg_cron. Run by
// .github/workflows/clubhouse-presence-integration.yml. Synthetic accounts
// only; it refuses any address that is not this machine.
//
//   API_URL, ANON_KEY, SERVICE_ROLE_KEY, DB_URL   from `supabase status -o env`
//   LOAD_SCENARIOS=all        comma list of scenario ids (see SCENARIOS), or none
//   LOAD_SECONDS=120          length of each load scenario
//   ADAPTIVE_SECONDS=300      length of each adaptive-refresh study run
//   REPORT=path.json          where to write measurements
//
// No dependencies beyond Node 22+ and psql on PATH.
import { execFileSync } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { writeFileSync, appendFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const env = (k) => { const v = process.env[k]; if (!v) throw new Error(`${k} is required`); return v; };
const API = env('API_URL').replace(/\/$/, '');
const ANON = env('ANON_KEY');
const SERVICE = env('SERVICE_ROLE_KEY');
const DB = env('DB_URL');
for (const u of [API, DB]) {
  const host = new URL(u.replace(/^postgres(ql)?:/, 'http:')).hostname;
  if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host)) throw new Error(`refusing non-local address ${host}`);
}
const LOAD_SECONDS = Number(process.env.LOAD_SECONDS || 120);
const ADAPTIVE_SECONDS = Number(process.env.ADAPTIVE_SECONDS || 300);
// Load scenarios. "spread": everyone starts in a different room and ~3% of
// syncs move to a random room. "same": everyone in the lobby, ~3% of syncs
// step out to the lounge and back (the worst case: every change resends
// every name). Over capacity: the first 50 are visible, the rest are refused
// and, like the browser, keep playing without polling.
const SCENARIOS = [
  { id: 'spread-10', n: 10, rooms: 'spread', churn: 0.03 },
  { id: 'spread-25', n: 25, rooms: 'spread', churn: 0.03 },
  { id: 'spread-50', n: 50, rooms: 'spread', churn: 0.03 },
  { id: 'same-room-50', n: 50, rooms: 'same', churn: 0.03 },
  { id: 'over-capacity-100', n: 100, rooms: 'spread', churn: 0.03 },
];
// Adaptive refresh study: 14 visitors over 7 rooms (a quiet evening), ~1%
// room changes, and probe members arriving in an occupied room every 15 s and
// staying 40 s. Measures how late the people already in the room notice.
// The browser keeps a fixed 10 s refresh; this only informs a later decision.
const POLICIES = {
  fixed: () => 10_000,
  'quiet-backoff': (v) => (v.unchangedStreak >= 6 ? 30_000 : v.unchangedStreak >= 3 ? 20_000 : 10_000),
  'alone-slower': (v) => (v.people.length <= 1 ? 30_000 : 10_000),
  combined: (v) => Math.max(POLICIES['quiet-backoff'](v), POLICIES['alone-slower'](v)),
};
const SELECTED = (process.env.LOAD_SCENARIOS || 'all').split(',').map((x) => x.trim()).filter(Boolean);
const wants = (id) => SELECTED.includes('all') || SELECTED.includes(id);
const REPORT = process.env.REPORT || 'clubhouse-presence-report.json';
const ROOMS = ['porch', 'lobby', 'lounge', 'workshop', 'sandbox', 'roof', 'cellar'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const report = { started: new Date().toISOString(), checks: [], timings: {}, load: [], adaptive: [] };

function psql(sql) {
  return execFileSync('psql', [DB, '-X', '-At', '-q', '-v', 'ON_ERROR_STOP=1', '-c', sql], { encoding: 'utf8' }).trim();
}
function psqlRows(rel) {
  return execFileSync('psql', [DB, '-X', '-At', '-F', '|', '-v', 'ON_ERROR_STOP=1', '-f', path.join(ROOT, rel)], { encoding: 'utf8' })
    .trim().split('\n').filter(Boolean).map((l) => l.split('|'));
}
function psqlFile(rel) {
  execFileSync('psql', [DB, '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-f', path.join(ROOT, rel)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}
let failures = 0;
function check(cond, label, detail = '') {
  report.checks.push({ label, ok: !!cond, detail: String(detail).slice(0, 300) });
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${label}${detail && !cond ? ` :: ${detail}` : ''}`);
  if (!cond) failures += 1;
}

async function http(method, url, { headers = {}, body } = {}) {
  const t0 = performance.now();
  const res = await fetch(url, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  const ms = performance.now() - t0;
  let headerBytes = `HTTP/1.1 ${res.status} ${res.statusText}\r\n`.length + 2;
  res.headers.forEach((v, k) => { headerBytes += k.length + v.length + 4; });
  let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
  return { status: res.status, json, text, ms, bodyBytes: Buffer.byteLength(text), headerBytes };
}
const auth = (token) => ({ apikey: ANON, authorization: `Bearer ${token || ANON}` });
const rpc = (token, fn, args) => http('POST', `${API}/rest/v1/rpc/${fn}`, { headers: auth(token), body: args });
const sync = (token, session, room, known = null) => rpc(token, 'clubhouse_presence_sync', { p_session: session, p_room: room, p_known: known });
const names = (r) => (r.json && Array.isArray(r.json.people) ? [...r.json.people].sort() : []);
const counts = (r) => (r.json && r.json.counts) || {};

async function member(label, { completed = true } = {}) {
  const email = `presence-${label}-${randomUUID().slice(0, 8)}@example.test`;
  const password = randomUUID();
  const u = await http('POST', `${API}/auth/v1/admin/users`, { headers: { apikey: SERVICE, authorization: `Bearer ${SERVICE}` }, body: { email, password, email_confirm: true } });
  if (u.status >= 300) throw new Error(`create user ${u.status} ${u.text}`);
  const userId = u.json.id;
  const cid = psql(`INSERT INTO public.community (user_id, name, onboarding_completed, profile_completed) VALUES ('${userId}', 'Synthetic ${label}', ${completed}, ${completed}) RETURNING id`);
  const t = await http('POST', `${API}/auth/v1/token?grant_type=password`, { headers: { apikey: ANON }, body: { email, password } });
  if (t.status !== 200) throw new Error(`sign in ${t.status} ${t.text}`);
  return { label, userId, cid, email, password, token: t.json.access_token, refresh: t.json.refresh_token, name: `Synthetic ${label}` };
}

function b64url(o) { return Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url'); }
function forge(payload, secret) {
  const h = b64url({ alg: 'HS256', typ: 'JWT' }); const p = b64url(payload);
  return `${h}.${p}.${createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url')}`;
}
function claims(token) { return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()); }

async function main() {
  // ---- Set up: production's dependencies, then both migrations exactly as committed.
  psqlFile('scripts/tests/clubhouse-presence/stack-fixtures.sql');
  check(psql(`SELECT md5(pg_get_functiondef('private.current_active_community_id()'::regprocedure))`) === 'aba6fb8c4befb1e5c36b772f3e210cbd', 'stack helper is production\'s, byte for byte');
  report.postgres = psql('SHOW server_version');
  const realtimeBefore = psql(`SELECT coalesce(sum(n_tup_ins), -1) FROM pg_stat_all_tables WHERE schemaname = 'realtime' AND relname LIKE 'messages%'`);
  const pubBefore = psql(`SELECT coalesce(string_agg(pubname || ':' || schemaname || '.' || tablename, ',' ORDER BY 1), '') FROM pg_publication_tables`);
  const pre = psqlRows('supabase/sql/diagnostics/clubhouse_presence_precheck.sql');
  check(pre.length === 10 && pre.every((r) => r[1] === 't'), 'operator pre-check passes on the stack (all 10 rows)', JSON.stringify(pre.filter((r) => r[1] !== 't')));
  psqlFile('supabase/sql/migrations/20261215_clubhouse_presence_registry.sql');
  psqlFile('supabase/sql/migrations/20261215b_clubhouse_presence_cleanup_job.sql');
  psqlFile('supabase/sql/migrations/20261215b_clubhouse_presence_cleanup_job.sql');
  const ver = psqlRows('supabase/sql/diagnostics/clubhouse_presence_verify.sql');
  check(ver.length === 9 && ver.every((r) => r[1] === 't'), 'operator verification passes on the stack (all 9 rows)', JSON.stringify(ver.filter((r) => r[1] !== 't')));
  check(psql(`SELECT count(*) FROM cron.job WHERE jobname = 'clubhouse-presence-cleanup' AND active`) === '1', 'migrations apply (cleanup job applies twice, one job)');

  const A = await member('ada'); const B = await member('ben'); const C = await member('cy');
  const sA = randomUUID(); const sB = randomUUID();

  // 1. Visitors and forged tokens get nothing.
  const visitor = await sync(null, sA, 'lounge');
  check(visitor.status >= 400 && !names(visitor).length, 'signed-out visitor is refused', visitor.status);
  const secret = randomUUID();
  const now = Math.floor(Date.now() / 1000);
  const forged = forge({ ...claims(A.token), sub: A.userId, exp: now + 600 }, `${secret}-wrong`);
  const fr = await sync(forged, sA, 'lounge');
  check(fr.status === 401, 'token signed with the wrong key is rejected', `${fr.status} ${fr.text}`);
  const none = `${b64url({ alg: 'none', typ: 'JWT' })}.${b64url({ ...claims(A.token), sub: A.userId })}.`;
  const nr = await sync(none, sA, 'lounge');
  check(nr.status === 401, 'unsigned token is rejected', `${nr.status}`);
  const [h, , sig] = B.token.split('.');
  const swapped = `${h}.${b64url({ ...claims(B.token), sub: A.userId })}.${sig}`;
  const sw = await sync(swapped, sA, 'lounge');
  check(sw.status === 401, 'B\'s token edited to claim A\'s identity is rejected', `${sw.status}`);
  check(psql('SELECT count(*) FROM private.clubhouse_presence') === '0', 'no row from any refused request');

  // 2. Opt-in, verified names, invisible members see nothing.
  const a1 = await sync(A.token, sA, 'lounge');
  check(a1.status === 200 && names(a1).join() === A.name, 'opt-in: A appears under the verified profile name', a1.text);
  const direct = await http('GET', `${API}/rest/v1/clubhouse_presence?select=*`, { headers: auth(B.token) });
  check(direct.status >= 400, 'table is not reachable through the Data API', direct.status);
  const leaveOnly = await rpc(B.token, 'clubhouse_presence_leave', { p_session: null });
  check(leaveOnly.status < 300 && !leaveOnly.text.includes(A.name), 'invisible member learns nothing from leave');
  const listFn = await rpc(B.token, 'clubhouse_presence_list', {});
  check(listFn.status >= 400, 'no list endpoint for invisible members', listFn.status);
  const b1 = await sync(B.token, sB, 'roof');
  check(names(b1).join() === B.name && counts(b1).lounge === 1 && counts(b1).roof === 1, 'B on the roof sees A only as a lounge count', b1.text);
  check(!b1.text.includes(A.name), 'A\'s name is nowhere in B\'s response');
  const bIn = await sync(B.token, sB, 'lounge', b1.json.tag);
  check(names(bIn).join() === [A.name, B.name].sort().join() && bIn.json.people[0] === B.name, 'B walks into the lounge and sees A by name, himself first', bIn.text);
  const aSees = await sync(A.token, sA, 'lounge');
  check(names(aSees).includes(B.name), 'A sees B arrive');
  const extra = await rpc(B.token, 'clubhouse_presence_sync', { p_session: sB, p_room: 'roof', p_name: 'Mallory' });
  check(extra.status >= 400, 'a client-supplied name is not accepted', extra.status);

  // 3. Impersonation by session id; account switching on one browser.
  const imp = await sync(B.token, sA, 'cellar');
  check(imp.status === 400 && psql(`SELECT room FROM private.clubhouse_presence WHERE session_id = '${sA}'`) === 'lounge', 'B cannot take over A\'s session id', imp.status);

  // 4. Tags: unchanged responses are small.
  const a3 = await sync(A.token, sA, 'lounge', (await sync(A.token, sA, 'lounge')).json.tag);
  check(a3.json?.unchanged === true && a3.bodyBytes < 120, 'unchanged response omits the list', `${a3.bodyBytes} bytes`);
  report.timings.unchangedBodyBytes = a3.bodyBytes;

  // 5. Multiple tabs.
  const sA2 = randomUUID();
  const tab2 = await sync(A.token, sA2, 'workshop');
  check(tab2.json.room === 'workshop' && tab2.json.people[0] === A.name && Object.values(counts(tab2)).reduce((a, b) => a + b, 0) === 2, 'second tab: A shown once, in the room entered last');
  const tab1 = await sync(A.token, sA, 'lounge');
  check(tab1.json.room === 'workshop' && !names(tab1).includes(B.name), 'the older lounge tab gets only the workshop\'s names (where A is shown)', tab1.text);

  // 6. Revocation is immediate: disable A, B's very next sync no longer lists A.
  psql(`UPDATE public.community SET is_disabled = true WHERE id = '${A.cid}'`);
  const t0 = Date.now();
  const b2 = await sync(B.token, sB, 'workshop');
  report.timings.revocationMs = Date.now() - t0;
  check(!names(b2).includes(A.name) && counts(b2).workshop === 1 && !counts(b2).lounge, 'disabled member disappears on the next sync, from names and counts', b2.text);
  const aRevoked = await sync(A.token, sA, 'lounge');
  check(aRevoked.status === 403 || aRevoked.status === 401, 'disabled member\'s own sync is refused (no token refresh needed)', aRevoked.status);
  const aLeave = await rpc(A.token, 'clubhouse_presence_leave', { p_session: null });
  check(aLeave.status < 300 && psql(`SELECT count(*) FROM private.clubhouse_presence WHERE community_id = '${A.cid}'`) === '0', 'disabled member can still leave');
  psql(`UPDATE public.community SET is_disabled = false WHERE id = '${A.cid}'`);
  psql(`UPDATE public.community SET is_hidden = true WHERE id = '${B.cid}'`);
  const bHidden = await sync(B.token, sB, 'roof');
  check(bHidden.json?.reason === 'profile_hidden' && psql(`SELECT count(*) FROM private.clubhouse_presence WHERE community_id = '${B.cid}'`) === '0', 'hiding the profile removes presence');
  psql(`UPDATE public.community SET is_hidden = false WHERE id = '${B.cid}'`);

  // 7. Sign-out. The access token is a JWT that stays valid until it expires,
  //    but presence also requires the token's Auth session to still exist, so
  //    a token kept after logout stops working for presence at once.
  check(typeof claims(C.token).session_id === 'string', 'Auth puts a session_id claim in access tokens');
  const cBefore = await sync(C.token, randomUUID(), 'porch');
  check(cBefore.status === 200 && cBefore.json.people[0] === C.name, 'C is visible before signing out');
  const out = await http('POST', `${API}/auth/v1/logout`, { headers: auth(C.token) });
  check(out.status < 300, 'Auth logout succeeds', out.status);
  const t1 = Date.now();
  const cAfter = await sync(C.token, randomUUID(), 'porch');
  report.timings.signedOutTokenStatus = cAfter.status;
  report.timings.signedOutRefusalMs = Date.now() - t1;
  check(cAfter.status === 401 || cAfter.status === 403, 'after logout the kept access token is refused at once', `${cAfter.status} ${cAfter.text}`);
  const cLeave = await rpc(C.token, 'clubhouse_presence_leave', { p_session: null });
  check(cLeave.status < 300 && psql(`SELECT count(*) FROM private.clubhouse_presence WHERE community_id = '${C.cid}'`) === '0', 'the signed-out tab can still clean up after itself');
  const refresh = await http('POST', `${API}/auth/v1/token?grant_type=refresh_token`, { headers: { apikey: ANON }, body: { refresh_token: C.refresh } });
  check(refresh.status >= 400, 'after logout the session cannot be refreshed', refresh.status);
  const bRefresh = await http('POST', `${API}/auth/v1/token?grant_type=refresh_token`, { headers: { apikey: ANON }, body: { refresh_token: B.refresh } });
  const bNew = bRefresh.json?.access_token;
  check(bRefresh.status === 200 && claims(bNew).session_id === claims(B.token).session_id, 'a token refresh keeps the same session');
  const bAfterRefresh = await sync(bNew, sB, 'roof');
  check(bAfterRefresh.status === 200 && bAfterRefresh.json.ok, 'presence keeps working across token refresh');
  B.token = bNew;

  // 7b. Operator pause and resume, independent of everything else.
  psql(`UPDATE private.clubhouse_presence_switch SET enabled = false, changed_at = now(), note = 'integration test'`);
  psql('DELETE FROM private.clubhouse_presence');
  const paused = await sync(B.token, sB, 'roof');
  check(paused.status === 200 && paused.json?.reason === 'paused' && !('people' in paused.json) && !('counts' in paused.json), 'paused: members are told so and see nothing', paused.text);
  check(psql('SELECT count(*) FROM private.clubhouse_presence') === '0', 'paused: nothing is kept');
  psql(`UPDATE private.clubhouse_presence_switch SET enabled = true, changed_at = now(), note = NULL`);
  const resumed = await sync(B.token, sB, 'roof');
  check(resumed.json?.ok === true, 'resume works without any deploy');
  const switchDirect = await http('GET', `${API}/rest/v1/clubhouse_presence_switch?select=*`, { headers: auth(B.token) });
  check(switchDirect.status >= 400, 'the switch is not reachable through the Data API', switchDirect.status);

  // 8. Lease expiry in real time, then the real cleanup job.
  psql('TRUNCATE private.clubhouse_presence');
  const sLease = randomUUID();
  await sync(A.token, sLease, 'lobby');
  const tLease = Date.now();
  let goneAfter = null;
  while (Date.now() - tLease < 130_000) {
    await sleep(5_000);
    const r = await sync(B.token, sB, 'roof');
    if (!counts(r).lobby) { goneAfter = (Date.now() - tLease) / 1000; break; }
  }
  report.timings.leaseLapseSeconds = goneAfter;
  check(goneAfter !== null && goneAfter >= 85 && goneAfter <= 100, 'A stops appearing ~90 s after its last sync', goneAfter);

  psql('TRUNCATE private.clubhouse_presence');
  await sync(A.token, randomUUID(), 'lobby');
  psql(`UPDATE private.clubhouse_presence SET seen_at = now() - interval '2 minutes', expires_at = now() - interval '30 seconds'`);
  const cronStart = Date.now();
  let cleared = null;
  while (Date.now() - cronStart < 75_000) {
    await sleep(3_000);
    if (psql('SELECT count(*) FROM private.clubhouse_presence') === '0') { cleared = (Date.now() - cronStart) / 1000; break; }
  }
  report.timings.cronClearSeconds = cleared;
  check(cleared !== null, 'the scheduled job removes expired rows with no client traffic (pg_cron)', cleared);
  const runs = psql(`SELECT coalesce(string_agg(status || ':' || n, ','), '') FROM (SELECT status, count(*) n FROM cron.job_run_details d JOIN cron.job j USING (jobid) WHERE j.jobname = 'clubhouse-presence-cleanup' GROUP BY status) x`);
  check(/succeeded:\d+/.test(runs) && !/failed/.test(runs), 'job runs succeed and are visible to the monitoring query', runs);
  const mon = Object.fromEntries(psqlRows('supabase/sql/diagnostics/clubhouse_presence_monitor.sql'));
  report.monitor = mon;
  check(/succeeded: \d+/.test(mon['cleanup job runs, last hour (status: count)'] || '') && /calls/.test(mon['sync calls since stats reset (pg_stat_statements)'] || ''), 'operator monitor reports job runs and sync calls', JSON.stringify(mon));

  // 9. Cleanup-job failure: presence stays correct and bounded.
  psql(`SELECT cron.alter_job((SELECT jobid FROM cron.job WHERE jobname = 'clubhouse-presence-cleanup'), command := 'SELECT private.clubhouse_presence_cleanup_missing()')`);
  psql(`INSERT INTO private.clubhouse_presence (session_id, community_id, room, entered_at, seen_at, expires_at) VALUES ('${randomUUID()}', '${C.cid}', 'roof', now() - interval '3 minutes', now() - interval '3 minutes', now() - interval '90 seconds')`);
  let failedRun = false; const fStart = Date.now();
  while (Date.now() - fStart < 75_000 && !failedRun) {
    await sleep(5_000);
    failedRun = psql(`SELECT count(*) FROM cron.job_run_details d JOIN cron.job j USING (jobid) WHERE j.jobname = 'clubhouse-presence-cleanup' AND status = 'failed'`) !== '0';
  }
  check(failedRun, 'a failing job shows as failed in the monitoring query');
  check(psql('SELECT count(*) FROM private.clubhouse_presence WHERE expires_at <= now()') !== '0', 'with the job failing, expired rows remain in the table');
  const duringFailure = await sync(B.token, randomUUID(), 'roof');
  check(duringFailure.status === 200 && !names(duringFailure).includes(C.name) && counts(duringFailure).roof === 1, 'with the job failing, expired members are never named or counted', duringFailure.text);
  check(psql('SELECT count(*) FROM private.clubhouse_presence WHERE expires_at <= now()') === '0', 'with the job failing, the next sync removes expired rows');
  psql(`SELECT cron.alter_job((SELECT jobid FROM cron.job WHERE jobname = 'clubhouse-presence-cleanup'), active := false)`);
  psqlFile('supabase/sql/migrations/20261215b_clubhouse_presence_cleanup_job.sql');
  check(psql(`SELECT count(*) FROM cron.job WHERE jobname = 'clubhouse-presence-cleanup' AND active AND command LIKE '%clubhouse_presence_cleanup()%'`) === '1', 'reapplying 20261215b restores a broken or paused job');

  // 10. Nothing reached Realtime.
  check(psql(`SELECT coalesce(sum(n_tup_ins), -1) FROM pg_stat_all_tables WHERE schemaname = 'realtime' AND relname LIKE 'messages%'`) === realtimeBefore, 'no Realtime messages written');
  check(psql(`SELECT coalesce(string_agg(pubname || ':' || schemaname || '.' || tablename, ',' ORDER BY 1), '') FROM pg_publication_tables`) === pubBefore, 'publications unchanged');

  // 11. Load scenarios, then the adaptive-refresh study.
  psql('TRUNCATE private.clubhouse_presence');
  const pool = [];
  const need = async (n) => { while (pool.length < n) pool.push(await member(`load${pool.length + 1}`)); return pool.slice(0, n); };
  for (const sc of SCENARIOS.filter((x) => wants(x.id))) {
    try { report.load.push(await load(sc, await need(sc.n))); } catch (e) { check(false, `${sc.id} ran`, e.stack || e); }
    psql('TRUNCATE private.clubhouse_presence');
  }
  const probes = [];
  for (const policy of Object.keys(POLICIES).filter((p) => wants(`adaptive-${p}`) || wants('adaptive'))) {
    const viewers = await need(14);
    while (probes.length < 6) probes.push(await member(`probe${probes.length + 1}`));
    try { report.adaptive.push(await load({ id: `adaptive-${policy}`, n: 14, rooms: 'spread', churn: 0.01, policy, seconds: ADAPTIVE_SECONDS, probes }, viewers)); } catch (e) { check(false, `adaptive-${policy} ran`, e.stack || e); }
    psql('TRUNCATE private.clubhouse_presence');
  }

  // 12. Rollback on the real stack, then reapply.
  psqlFile('supabase/sql/rollback/20261215b_clubhouse_presence_cleanup_job_rollback.sql');
  psqlFile('supabase/sql/rollback/20261215_clubhouse_presence_registry_rollback.sql');
  check(psql(`SELECT (SELECT count(*) FROM cron.job WHERE jobname = 'clubhouse-presence-cleanup') + (SELECT count(*) FROM pg_proc WHERE proname LIKE 'clubhouse_presence%') + (SELECT count(*) FROM pg_class WHERE relname LIKE 'clubhouse_presence%')`) === '0', 'rollbacks remove the job, functions and table');
  let gone = null;
  for (let i = 0; i < 10 && gone?.status !== 404; i += 1) { await sleep(1_000); gone = await sync(A.token, sA, 'lobby'); }
  check(gone?.status === 404, 'after rollback the endpoint is gone', gone?.status);
  psqlFile('supabase/sql/migrations/20261215_clubhouse_presence_registry.sql');
  psqlFile('supabase/sql/migrations/20261215b_clubhouse_presence_cleanup_job.sql');
  // PostgREST reloads its schema cache on DDL; give it a moment.
  let back = null;
  for (let i = 0; i < 10 && back?.status !== 200; i += 1) { await sleep(1_000); back = await sync(A.token, randomUUID(), 'lobby'); }
  check(back?.status === 200, 'reapply works', back?.status);
}

function pct(a, p) { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0; }

async function load(sc, visitors) {
  const n = visitors.length;
  const seconds = sc.seconds || LOAD_SECONDS;
  const interval = POLICIES[sc.policy || 'fixed'];
  const stmtBefore = stmtStats();
  const dbBefore = dbStats();
  const samples = [];
  const refused = new Set();
  const t0 = Date.now();
  const end = t0 + seconds * 1000;
  const state = visitors.map(() => ({ shown: null, people: [], unchangedStreak: 0 }));
  const events = [];
  const onView = (i, r) => {
    const v = state[i];
    if (r.json?.unchanged) { v.unchangedStreak += 1; } else if (r.json?.ok) {
      v.unchangedStreak = 0; v.shown = r.json.room; v.people = r.json.people;
    }
    const now = Date.now();
    for (const ev of events) {
      if (!ev.eligible.has(i)) continue;
      if (!ev.seen.has(i) && v.people.includes(ev.name)) ev.seen.set(i, now - ev.arriveAt);
      if (ev.leaveAt && ev.seen.has(i) && !ev.gone.has(i) && !v.people.includes(ev.name)) ev.gone.set(i, now - ev.leaveAt);
    }
  };
  const visitorsDone = Promise.all(visitors.map(async (v, i) => {
    const session = randomUUID();
    let room = sc.rooms === 'same' ? 'lobby' : ROOMS[i % ROOMS.length]; let tag = null;
    await sleep(Math.floor((i / n) * 10_000)); // spread starts across one interval
    while (Date.now() < end) {
      if (Math.random() < sc.churn) {
        room = sc.rooms === 'same' ? (room === 'lobby' ? 'lounge' : 'lobby') : ROOMS[Math.floor(Math.random() * ROOMS.length)];
        state[i].unchangedStreak = 0;
      }
      const r = await sync(v.token, session, room, tag);
      samples.push({ ms: r.ms, body: r.bodyBytes, gz: r.text ? gzipSync(r.text).length : 0, headers: r.headerBytes, status: r.status, unchanged: !!r.json?.unchanged, full: r.json?.reason === 'clubhouse_full' });
      if (r.json?.reason === 'clubhouse_full') { refused.add(i); return; } // keeps playing, invisibly, without polling
      if (r.status === 200) { tag = r.json.tag; onView(i, r); }
      await sleep(interval(state[i]));
    }
  }));
  // Probe arrivals (adaptive study only): every 15 s a probe member joins an
  // occupied room, stays 40 s (syncing every 10 s) and leaves.
  const visits = [];
  const visit = async (p) => {
    const occupied = state.map((v, i) => [v.shown, i]).filter(([r]) => r);
    if (!occupied.length) return;
    const room = occupied[Math.floor(Math.random() * occupied.length)][0];
    const ev = { name: p.name, room, arriveAt: 0, leaveAt: 0, eligible: new Set(occupied.filter(([r]) => r === room).map(([, i]) => i)), seen: new Map(), gone: new Map() };
    const session = randomUUID();
    const first = await sync(p.token, session, room);
    if (!first.json?.ok) return;
    ev.arriveAt = Date.now(); events.push(ev);
    let tag = first.json.tag;
    const stay = Date.now() + 40_000;
    while (Date.now() < stay) { await sleep(10_000); const r = await sync(p.token, session, room, tag); tag = r.json?.tag || tag; }
    await rpc(p.token, 'clubhouse_presence_leave', { p_session: session });
    ev.leaveAt = Date.now();
  };
  const probesDone = (async () => {
    if (!sc.probes) return;
    await sleep(30_000);
    let k = 0;
    while (Date.now() < end - 70_000) { visits.push(visit(sc.probes[k % sc.probes.length])); k += 1; await sleep(15_000); }
    await Promise.all(visits);
  })();
  await Promise.all([visitorsDone, probesDone]);
  const stmt = stmtStats(); const db = dbStats();
  const ok = samples.filter((x) => !x.full);
  const sum = (k, a = samples) => a.reduce((t, x) => t + x[k], 0);
  const perHour = (x) => Math.round((x * 3600) / seconds);
  const row = {
    scenario: sc.id,
    visitors: n,
    visible: n - refused.size,
    refusedAtCapacity: refused.size,
    seconds,
    requests: samples.length,
    errors: samples.filter((x) => x.status !== 200).length,
    requestsPerHour: perHour(samples.length),
    requestsPerVisibleVisitorHour: Math.round(perHour(ok.length) / Math.max(1, n - refused.size)),
    unchangedShare: +(ok.filter((x) => x.unchanged).length / Math.max(1, ok.length)).toFixed(3),
    latencyMsP50: +pct(samples.map((x) => x.ms), 0.5).toFixed(1),
    latencyMsP95: +pct(samples.map((x) => x.ms), 0.95).toFixed(1),
    bodyBytesMean: Math.round(sum('body') / Math.max(1, samples.length)),
    fullResponseBytesMax: Math.max(0, ...ok.filter((x) => !x.unchanged).map((x) => x.body)),
    headerBytesMean: Math.round(sum('headers') / Math.max(1, samples.length)),
    egressMBPerHourUncompressed: +(perHour(sum('body') + sum('headers')) / 1e6).toFixed(2),
    egressMBPerHourGzipBodies: +(perHour(sum('gz') + sum('headers')) / 1e6).toFixed(2),
    dbCalls: stmt.calls - stmtBefore.calls,
    dbMsMeanPerSync: +((stmt.ms - stmtBefore.ms) / Math.max(1, stmt.calls - stmtBefore.calls)).toFixed(3),
    dbMsPerSecondOfWallClock: +((stmt.ms - stmtBefore.ms) / seconds).toFixed(2),
    dbCommitsPerSecond: +((db.commits - dbBefore.commits) / seconds).toFixed(1),
    dbTupleWritesPerSecond: +((db.writes - dbBefore.writes) / seconds).toFixed(1),
    tableBytes: Number(psql(`SELECT pg_total_relation_size('private.clubhouse_presence')`)),
  };
  if (sc.probes) {
    const arrive = events.flatMap((e) => [...e.seen.values()]).map((x) => x / 1000);
    const depart = events.flatMap((e) => [...e.gone.values()]).map((x) => x / 1000);
    const pairs = events.reduce((t, e) => t + e.eligible.size, 0);
    Object.assign(row, {
      policy: sc.policy,
      probeVisits: events.length,
      viewerPairs: pairs,
      arrivalsNoticed: arrive.length,
      arrivalSecondsP50: +pct(arrive, 0.5).toFixed(1),
      arrivalSecondsP95: +pct(arrive, 0.95).toFixed(1),
      arrivalSecondsMax: +Math.max(0, ...arrive).toFixed(1),
      departureSecondsP50: +pct(depart, 0.5).toFixed(1),
      departureSecondsP95: +pct(depart, 0.95).toFixed(1),
    });
  }
  console.log('load', JSON.stringify(row));
  check(row.errors === 0, `${sc.id}: no HTTP errors`, row.errors);
  if (sc.n > 50) check(row.visible === 50 && row.refusedAtCapacity === sc.n - 50 && samples.filter((x) => x.full).length === sc.n - 50, `${sc.id}: exactly 50 visible; each refused visitor made one request and stopped`, `${row.visible}/${row.refusedAtCapacity}`);
  if (sc.rooms === 'same' && !sc.probes) check(row.fullResponseBytesMax < 2000, `${sc.id}: worst-case response under 2 kB`, row.fullResponseBytesMax);
  return row;
}
function stmtStats() {
  let r;
  try { r = psql(`SELECT coalesce(sum(calls), 0) || ' ' || coalesce(sum(total_exec_time), 0) FROM extensions.pg_stat_statements WHERE query ILIKE '%clubhouse_presence_sync%'`).split(' ');
  } catch { r = ['NaN', 'NaN']; }
  return { calls: Number(r[0]), ms: Number(r[1]) };
}
function dbStats() {
  const r = psql(`SELECT xact_commit || ' ' || (tup_inserted + tup_updated + tup_deleted) FROM pg_stat_database WHERE datname = current_database()`).split(' ');
  return { commits: Number(r[0]), writes: Number(r[1]) };
}

function summary() {
  const lines = ['## Clubhouse presence integration', '', `Postgres ${report.postgres}. ${report.checks.filter((c) => c.ok).length}/${report.checks.length} checks passed.`, ''];
  for (const c of report.checks) lines.push(`- ${c.ok ? '✅' : '❌'} ${c.label}${c.ok ? '' : ` (${c.detail})`}`);
  lines.push('', '### Timings', '', '```json', JSON.stringify(report.timings, null, 2), '```');
  for (const [title, rows] of [['Load (each visible visitor syncs every 10 s)', report.load], ['Adaptive refresh study', report.adaptive]]) {
    if (!rows.length) continue;
    const keys = Object.keys(rows[0]);
    lines.push('', `### ${title}`, '', `| ${keys.join(' | ')} |`, `| ${keys.map(() => '---').join(' | ')} |`);
    for (const r of rows) lines.push(`| ${keys.map((k) => r[k]).join(' | ')} |`);
  }
  return lines.join('\n');
}

main()
  .catch((e) => { failures += 1; console.error(e); report.error = String(e.stack || e); })
  .finally(() => {
    report.finished = new Date().toISOString();
    writeFileSync(REPORT, JSON.stringify(report, null, 2));
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary()}\n`);
    console.log(summary());
    process.exit(failures ? 1 : 0);
  });
