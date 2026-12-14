#!/usr/bin/env node
// Clubhouse presence: integration checks and load measurements against a
// THROWAWAY LOCAL SUPABASE STACK (supabase start), through the real Auth
// (GoTrue), Data API (PostgREST behind Kong) and pg_cron. Run by
// .github/workflows/clubhouse-presence-integration.yml. Synthetic accounts
// only; it refuses any address that is not this machine.
//
//   API_URL, ANON_KEY, SERVICE_ROLE_KEY, DB_URL   from `supabase status -o env`
//   LOAD_SIZES=10,25,50,100   visitors per load step (0 or empty to skip)
//   LOAD_SECONDS=120          length of each load step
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
const LOAD_SIZES = (process.env.LOAD_SIZES ?? '10,25,50,100').split(',').map(Number).filter((n) => n > 0);
const LOAD_SECONDS = Number(process.env.LOAD_SECONDS || 120);
const REPORT = process.env.REPORT || 'clubhouse-presence-report.json';
const ROOMS = ['porch', 'lobby', 'lounge', 'workshop', 'sandbox', 'roof', 'cellar'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const report = { started: new Date().toISOString(), checks: [], timings: {}, load: [] };

function psql(sql) {
  return execFileSync('psql', [DB, '-X', '-At', '-q', '-v', 'ON_ERROR_STOP=1', '-c', sql], { encoding: 'utf8' }).trim();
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
const names = (r) => (r.json && Array.isArray(r.json.people) ? r.json.people.map((p) => p.name).sort() : []);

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
  psqlFile('supabase/sql/migrations/20261215_clubhouse_presence_registry.sql');
  psqlFile('supabase/sql/migrations/20261215b_clubhouse_presence_cleanup_job.sql');
  psqlFile('supabase/sql/migrations/20261215b_clubhouse_presence_cleanup_job.sql');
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
  check(names(b1).join() === [A.name, B.name].sort().join(), 'B opts in and sees A', b1.text);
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
  check(names(tab2).filter((n) => n === A.name).length === 1, 'two tabs, listed once');
  check(tab2.json.people.find((p) => p.you).room === 'workshop', 'newest tab\'s room is shown');

  // 6. Revocation is immediate: disable A, B's very next sync no longer lists A.
  psql(`UPDATE public.community SET is_disabled = true WHERE id = '${A.cid}'`);
  const t0 = Date.now();
  const b2 = await sync(B.token, sB, 'roof');
  report.timings.revocationMs = Date.now() - t0;
  check(!names(b2).includes(A.name), 'disabled member disappears on the next sync', b2.text);
  const aRevoked = await sync(A.token, sA, 'lounge');
  check(aRevoked.status === 403 || aRevoked.status === 401, 'disabled member\'s own sync is refused (no token refresh needed)', aRevoked.status);
  const aLeave = await rpc(A.token, 'clubhouse_presence_leave', { p_session: null });
  check(aLeave.status < 300 && psql(`SELECT count(*) FROM private.clubhouse_presence WHERE community_id = '${A.cid}'`) === '0', 'disabled member can still leave');
  psql(`UPDATE public.community SET is_disabled = false WHERE id = '${A.cid}'`);
  psql(`UPDATE public.community SET is_hidden = true WHERE id = '${B.cid}'`);
  const bHidden = await sync(B.token, sB, 'roof');
  check(bHidden.json?.reason === 'profile_hidden' && psql(`SELECT count(*) FROM private.clubhouse_presence WHERE community_id = '${B.cid}'`) === '0', 'hiding the profile removes presence');
  psql(`UPDATE public.community SET is_hidden = false WHERE id = '${B.cid}'`);

  // 7. Sign-out. Access tokens are stateless JWTs: Auth's logout revokes the
  //    refresh token, but the access token stays valid until it expires. The
  //    client therefore calls leave before signing out; this records what a
  //    kept token can still do (only act as its own member).
  const out = await http('POST', `${API}/auth/v1/logout`, { headers: auth(C.token) });
  const cAfter = await sync(C.token, randomUUID(), 'porch');
  report.timings.signedOutTokenStatus = cAfter.status;
  check(out.status < 300, 'Auth logout succeeds', out.status);
  // Recorded, not asserted: either outcome is safe because the token can only act as C.
  if (cAfter.status === 200) {
    check(cAfter.json.people.filter((p) => p.you).every((p) => p.name === C.name), 'after logout the old access token still works until it expires, as its own member only');
  } else {
    check(cAfter.status >= 400, 'after logout the old access token is refused', cAfter.status);
  }
  await rpc(C.token, 'clubhouse_presence_leave', { p_session: null });
  const refresh = await http('POST', `${API}/auth/v1/token?grant_type=refresh_token`, { headers: { apikey: ANON }, body: { refresh_token: C.refresh } });
  check(refresh.status >= 400, 'after logout the session cannot be refreshed', refresh.status);

  // 8. Lease expiry in real time, then the real cleanup job.
  psql('TRUNCATE private.clubhouse_presence');
  const sLease = randomUUID();
  await sync(A.token, sLease, 'lobby');
  const tLease = Date.now();
  let goneAfter = null;
  while (Date.now() - tLease < 130_000) {
    await sleep(5_000);
    const r = await sync(B.token, sB, 'roof');
    if (!names(r).includes(A.name)) { goneAfter = (Date.now() - tLease) / 1000; break; }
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

  // 9. Cleanup-job failure: presence stays correct and bounded.
  psql(`SELECT cron.alter_job((SELECT jobid FROM cron.job WHERE jobname = 'clubhouse-presence-cleanup'), command := 'SELECT private.clubhouse_presence_cleanup_missing()')`);
  psql(`INSERT INTO private.clubhouse_presence VALUES ('${randomUUID()}', '${C.cid}', 'roof', now() - interval '3 minutes', now() - interval '90 seconds')`);
  let failedRun = false; const fStart = Date.now();
  while (Date.now() - fStart < 75_000 && !failedRun) {
    await sleep(5_000);
    failedRun = psql(`SELECT count(*) FROM cron.job_run_details d JOIN cron.job j USING (jobid) WHERE j.jobname = 'clubhouse-presence-cleanup' AND status = 'failed'`) !== '0';
  }
  check(failedRun, 'a failing job shows as failed in the monitoring query');
  check(psql('SELECT count(*) FROM private.clubhouse_presence WHERE expires_at <= now()') !== '0', 'with the job failing, expired rows remain in the table');
  const duringFailure = await sync(B.token, randomUUID(), 'roof');
  check(duringFailure.status === 200 && !names(duringFailure).includes(C.name), 'with the job failing, expired members are never listed');
  check(psql('SELECT count(*) FROM private.clubhouse_presence WHERE expires_at <= now()') === '0', 'with the job failing, the next sync removes expired rows');
  psql(`SELECT cron.alter_job((SELECT jobid FROM cron.job WHERE jobname = 'clubhouse-presence-cleanup'), active := false)`);
  psqlFile('supabase/sql/migrations/20261215b_clubhouse_presence_cleanup_job.sql');
  check(psql(`SELECT count(*) FROM cron.job WHERE jobname = 'clubhouse-presence-cleanup' AND active AND command LIKE '%clubhouse_presence_cleanup()%'`) === '1', 'reapplying 20261215b restores a broken or paused job');

  // 10. Nothing reached Realtime.
  check(psql(`SELECT coalesce(sum(n_tup_ins), -1) FROM pg_stat_all_tables WHERE schemaname = 'realtime' AND relname LIKE 'messages%'`) === realtimeBefore, 'no Realtime messages written');
  check(psql(`SELECT coalesce(string_agg(pubname || ':' || schemaname || '.' || tablename, ',' ORDER BY 1), '') FROM pg_publication_tables`) === pubBefore, 'publications unchanged');

  // 11. Load: N visitors, each syncing every 10 s, a few room changes.
  psql('TRUNCATE private.clubhouse_presence');
  const pool = [];
  for (const n of LOAD_SIZES) {
    while (pool.length < n) pool.push(await member(`load${pool.length + 1}`));
    report.load.push(await load(pool.slice(0, n)));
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

async function load(visitors) {
  const n = visitors.length;
  const stmtBefore = stmtStats();
  const dbBefore = dbStats();
  const samples = [];
  const end = Date.now() + LOAD_SECONDS * 1000;
  await Promise.all(visitors.map(async (v, i) => {
    const session = randomUUID();
    let room = ROOMS[i % ROOMS.length]; let tag = null;
    await sleep(Math.floor((i / n) * 10_000)); // spread starts across one interval
    while (Date.now() < end) {
      if (Math.random() < 0.03) room = ROOMS[Math.floor(Math.random() * ROOMS.length)];
      const r = await sync(v.token, session, room, tag);
      samples.push({ ms: r.ms, body: r.bodyBytes, gz: r.text ? gzipSync(r.text).length : 0, headers: r.headerBytes, status: r.status, unchanged: !!r.json?.unchanged });
      if (r.status === 200) tag = r.json.tag;
      await sleep(10_000);
    }
  }));
  const stmt = stmtStats(); const db = dbStats();
  const seconds = LOAD_SECONDS;
  const sum = (k) => samples.reduce((a, s) => a + s[k], 0);
  const perHour = (x) => Math.round((x * 3600) / seconds);
  const row = {
    visitors: n,
    seconds,
    requests: samples.length,
    errors: samples.filter((s) => s.status !== 200).length,
    requestsPerHour: perHour(samples.length),
    unchangedShare: +(samples.filter((s) => s.unchanged).length / Math.max(1, samples.length)).toFixed(3),
    latencyMsP50: +pct(samples.map((s) => s.ms), 0.5).toFixed(1),
    latencyMsP95: +pct(samples.map((s) => s.ms), 0.95).toFixed(1),
    bodyBytesMean: Math.round(sum('body') / Math.max(1, samples.length)),
    bodyBytesMax: Math.max(0, ...samples.map((s) => s.body)),
    fullListBytes: Math.max(0, ...samples.filter((s) => !s.unchanged).map((s) => s.body)),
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
  console.log('load', JSON.stringify(row));
  check(row.errors === 0, `load ${n}: no errors`, row.errors);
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
  if (report.load.length) {
    const keys = Object.keys(report.load[0]);
    lines.push('', '### Load (each visitor syncs every 10 s)', '', `| ${keys.join(' | ')} |`, `| ${keys.map(() => '---').join(' | ')} |`);
    for (const r of report.load) lines.push(`| ${keys.map((k) => r[k]).join(' | ')} |`);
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
