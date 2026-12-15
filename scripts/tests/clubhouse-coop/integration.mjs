#!/usr/bin/env node
// Clubhouse Phase 4 (The Lantern Hour, multiplayer): integration checks for the DRAFT
// supabase/sql/migrations/20261217_clubhouse_coop.sql. Never applied to a project.
//
// Drivers (same checks):
//   * stack (CI): a THROWAWAY LOCAL SUPABASE STACK through the real Auth and Data API.
//   * psql (local smoke): DRIVER=psql DB_URL=... against a scratch Postgres with the
//     stand-ins in ../fixtures/clubhouse-presence-bootstrap.sql (members already loaded).
// Also replays every round's action log through the Clubhouse's own rules
// (SITE_DIR/clubhouse/lantern.js) in two independent "browsers" and checks they agree.
// Synthetic accounts only; refuses any address that is not this machine.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const DRIVER = process.env.DRIVER || 'stack';
const DB = process.env.DB_URL;
if (!DB) throw new Error('DB_URL is required');
const API = DRIVER === 'stack' ? process.env.API_URL.replace(/\/$/, '') : null;
const ANON = process.env.ANON_KEY; const SERVICE = process.env.SERVICE_ROLE_KEY;
for (const u of [API, DB].filter(Boolean)) {
  const host = new URL(u.replace(/^postgres(ql)?:/, 'http:')).hostname;
  if (!['127.0.0.1', 'localhost', '::1', '[::1]', ''].includes(host)) throw new Error(`refusing non-local address ${host}`);
}
const RULES = 1;
const report = { started: new Date().toISOString(), driver: DRIVER, checks: [] };
let failures = 0;
function check(cond, label, detail = '') {
  report.checks.push({ label, ok: !!cond, detail: String(detail).slice(0, 300) });
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${label}${detail && !cond ? ` :: ${String(detail).slice(0, 300)}` : ''}`);
  if (!cond) failures += 1;
}
const psql = (sql) => execFileSync('psql', [DB, '-X', '-At', '-q', '-v', 'ON_ERROR_STOP=1', '-c', sql], { encoding: 'utf8' }).trim();
const psqlFile = (rel) => execFileSync('psql', [DB, '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-f', path.join(ROOT, rel)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

/* ---------------------------------------------------------------- drivers */
async function http(method, url, { headers = {}, body } = {}) {
  const res = await fetch(url, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text(); let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
  return { status: res.status, json, text };
}
async function member(label, extra = {}) {
  const name = extra.name || `Synthetic ${label}`;
  const flags = { hidden: !!extra.hidden };
  if (DRIVER === 'psql') {
    const userId = randomUUID();
    psql(`INSERT INTO auth.sessions (id, user_id) VALUES ('${userId}', '${userId}')`);
    const cid = psql(`INSERT INTO public.community (user_id, name, onboarding_completed, profile_completed, is_hidden) VALUES ('${userId}', ${q(name)}, true, true, ${flags.hidden}) RETURNING id`);
    return { label, name, userId, cid, sid: userId };
  }
  const email = `coop-${label}-${randomUUID().slice(0, 8)}@example.test`; const password = randomUUID();
  const u = await http('POST', `${API}/auth/v1/admin/users`, { headers: { apikey: SERVICE, authorization: `Bearer ${SERVICE}` }, body: { email, password, email_confirm: true } });
  if (u.status >= 300) throw new Error(`create user ${u.status} ${u.text}`);
  const userId = u.json.id;
  const cid = psql(`INSERT INTO public.community (user_id, name, onboarding_completed, profile_completed, is_hidden) VALUES ('${userId}', ${q(name)}, true, true, ${flags.hidden}) RETURNING id`);
  const t = await http('POST', `${API}/auth/v1/token?grant_type=password`, { headers: { apikey: ANON }, body: { email, password } });
  if (t.status !== 200) throw new Error(`sign in ${t.status} ${t.text}`);
  return { label, name, userId, cid, token: t.json.access_token };
}
async function rpc(m, fn, args = {}) {
  if (DRIVER === 'stack') return http('POST', `${API}/rest/v1/rpc/${fn}`, { headers: { apikey: ANON, authorization: `Bearer ${m ? m.token : ANON}` }, body: args });
  const lit = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : typeof v === 'object' ? `${q(JSON.stringify(v))}::jsonb` : q(v));
  const cast = { p_rules: '::smallint' };
  const call = `SELECT public.${fn}(${Object.entries(args).map(([k, v]) => `${k} => ${lit(v)}${v !== null && cast[k] ? cast[k] : ''}`).join(', ')})`;
  const claims = m ? JSON.stringify({ sub: m.userId, session_id: m.sid, role: 'authenticated' }) : '';
  const sql = `SELECT set_config('request.jwt.claims', ${q(claims)}, false); SET ROLE ${m ? 'authenticated' : 'anon'}; ${call};`;
  try {
    const out = execFileSync('psql', [DB, '-X', '-At', '-q', '-v', 'ON_ERROR_STOP=1', '-c', sql], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim().split('\n').pop();
    let json = null; try { json = JSON.parse(out); } catch { /* scalar */ }
    return { status: 200, json, text: out };
  } catch (e) {
    const msg = String(e.stderr || e.message);
    return { status: /permission denied|42501|member profile|Sign in/.test(msg) ? 403 : /22023|Invalid/.test(msg) ? 400 : 500, json: null, text: msg };
  }
}
const sync = (m, s, room, round = null, seq = null, roster = null) => rpc(m, 'clubhouse_coop_sync', { p_session: s, p_room: room, p_known: null, p_after: null, p_round: round, p_seq: seq, p_roster: roster });
const invite = (m, s, room, rules = RULES) => rpc(m, 'clubhouse_coop_invite', { p_session: s, p_room: room, p_rules: rules });
const accept = (m, s, round, rules = RULES) => rpc(m, 'clubhouse_coop_accept', { p_session: s, p_round: round, p_rules: rules });
const start = (m, s, round) => rpc(m, 'clubhouse_coop_start', { p_session: s, p_round: round });
const act = (m, s, round, verb, arg = {}, client = randomUUID(), seq = null) => rpc(m, 'clubhouse_coop_act', { p_session: s, p_round: round, p_client: client, p_verb: verb, p_arg: arg, p_seq: seq });
const leave = (m, round) => rpc(m, 'clubhouse_coop_leave', { p_round: round });
const coop = (r) => (r.json && r.json.coop) || {};
const visible = (m, s, room) => rpc(m, 'clubhouse_presence_sync', { p_session: s, p_room: room, p_known: null });
const reset = () => psql('DELETE FROM private.clubhouse_coop_rounds; DELETE FROM private.clubhouse_social_blocks; DELETE FROM private.clubhouse_social_silences');

// Deterministic seat corners from the round seed (the same function the Clubhouse uses).
function mulberry32(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

async function main() {
  const SITE = process.env.SITE_DIR || path.resolve(ROOT, '../charlestonhacks.github.io');
  const L = await import(pathToFileURL(path.join(SITE, 'clubhouse/lantern.js')).href);
  if (DRIVER === 'stack') {
    psqlFile('scripts/tests/clubhouse-presence/stack-fixtures.sql');
    psqlFile('scripts/tests/clubhouse-social/stack-fixtures.sql');
    psqlFile('supabase/sql/migrations/20261215_clubhouse_presence_registry.sql');
    psqlFile('supabase/sql/migrations/20261215b_clubhouse_presence_cleanup_job.sql');
    psqlFile('supabase/sql/migrations/20261216_clubhouse_social.sql');
    psqlFile('supabase/sql/migrations/20261217_clubhouse_coop.sql');
    psqlFile('supabase/sql/migrations/20261217_clubhouse_coop.sql');
  }
  check(psql(`SELECT count(*) FROM cron.job WHERE jobname = 'clubhouse-coop-cleanup'`) === '1', 'migration applies (twice), one cleanup job');
  check(psql(`SELECT enabled::text FROM private.clubhouse_coop_switch`) === 'false', 'multiplayer starts switched OFF');
  check(psql(`SELECT enabled::text FROM private.clubhouse_social_switch`) === 'false', 'room talk stays paused (social switch off) throughout');
  check(psql(`SELECT count(*) FROM information_schema.role_table_grants WHERE table_schema = 'private' AND table_name LIKE 'clubhouse_coop%' AND grantee IN ('anon', 'authenticated')`) === '0', 'no table privileges for visitors or members');
  reset();

  const A = await member('ada', { name: 'Ada Lovelace' }); const B = await member('ben', { name: 'Ben Franklin' });
  const C = await member('cy', { name: 'Cy Twombly' }); const D = await member('di', { name: 'Di Prima' });
  const E = await member('ed', { name: 'Ed Fifth' }); const H = await member('hid', { name: 'Hidden Person', hidden: true });
  const [sA, sB, sC, sD, sE, sH, sA2] = Array.from({ length: 7 }, () => randomUUID());
  for (const [m, s] of [[A, sA], [B, sB], [C, sC], [D, sD], [E, sE], [H, sH]]) await visible(m, s, 'lounge');

  // 0. Switch off: nothing happens; presence answer unchanged.
  const off = await sync(A, sA, 'lounge');
  check(off.status === 200 && off.json.ok === true && coop(off).on === false && coop(off).reason === 'paused', 'switch off: presence unchanged, multiplayer off', off.text);
  check((await invite(A, sA, 'lounge')).json.reason === 'paused', 'switch off: invitations refused');
  psql('UPDATE private.clubhouse_coop_switch SET enabled = true');

  // 1. Visitors and the Data API.
  const vis = await rpc(null, 'clubhouse_coop_invite', { p_session: sA, p_room: 'lounge', p_rules: RULES });
  check(vis.status >= 400, 'visitor cannot invite', vis.status);
  if (DRIVER === 'stack') {
    for (const t of ['clubhouse_coop_rounds', 'clubhouse_coop_seats', 'clubhouse_coop_actions']) {
      const r = await http('GET', `${API}/rest/v1/${t}?select=*`, { headers: { apikey: ANON, authorization: `Bearer ${A.token}`, 'accept-profile': 'private' } });
      check(r.status >= 400 || (Array.isArray(r.json) && !r.json.length), `member cannot read ${t} directly`, `${r.status} ${r.text.slice(0, 80)}`);
    }
  }
  check((await invite(H, sH, 'lounge')).json.reason === 'profile_hidden', 'hidden member cannot invite');
  check((await invite(A, sA, 'workshop')).json.reason === 'not_here', 'cannot invite a room you are not visible in');
  check((await invite(A, randomUUID(), 'lounge')).json.reason === 'not_here', 'cannot invite from a tab that is not visible (forged session)');

  // 2. Invitation and acceptance.
  const inv = await invite(A, sA, 'lounge');
  check(inv.json.ok && inv.json.seat === 0, 'Ada lights a lantern (invitation, seat 0)', inv.text);
  const R = inv.json.round;
  const seen = coop(await sync(B, sB, 'lounge'));
  check(seen.invite && seen.invite.round === R && seen.invite.host === 'Ada Lovelace' && seen.invite.lanterns === 1, 'Ben (same room) sees one invitation, with the host name only', JSON.stringify(seen));
  await visible(C, sC, 'workshop');
  check(!coop(await sync(C, sC, 'workshop')).invite, 'nobody outside the room is told');
  check((await invite(B, sB, 'lounge')).json.reason === 'round_here', 'one live round per room');
  check((await start(A, sA, R)).json.reason === 'need_two', 'cannot start alone');
  check((await accept(B, sB, R, 2)).json.reason === 'refresh', 'a different rules version must refresh first');
  const acc = await accept(B, sB, R);
  check(acc.json.ok && acc.json.seat === 1, 'Ben accepts (seat 1)', acc.text);
  check((await accept(B, sB, R)).json.seat === 1, 'accepting twice is idempotent (same seat)');
  check((await accept(B, randomUUID(), R)).json.reason === 'not_here', 'another, invisible tab cannot take over the seat');
  check((await act(A, sA, R, 'power', { what: 'fog' })).json.reason === 'forming', 'no actions before the lanterns are lit');
  check((await start(B, sB, R)).json.ok, 'anyone seated can light the lanterns once two are present');
  await visible(C, sC, 'lounge');
  check(coop(await sync(C, sC, 'lounge')).invite.status === 'open', 'others in the room can still join while seats are free');
  check((await accept(C, sC, R)).json.seat === 2, 'Cy joins mid-round (seat 2)');
  check((await accept(D, sD, R)).json.seat === 3, 'Di joins (seat 3)');
  check((await accept(E, sE, R)).json.reason === 'full', 'a fifth person is refused: groups of 2 to 4');
  check(!coop(await sync(E, sE, 'lounge')).invite, 'a full round is no longer offered');

  // 3. Actions: validation, forgery, duplicates, conflicts.
  for (const [arg, verb, why] of [[{ what: 'free text here' }, 'show', 'unknown thing'], [{ what: 'fog', note: 'x' }, 'power', 'extra field'], [{}, 'give', 'missing target'], [{ corner: 'roof' }, 'move', 'unknown corner'], [{}, 'leave', 'leave through act'], [{}, 'dance', 'unknown verb'], [{ what: 'x'.repeat(300) }, 'show', 'oversized']]) {
    const r = await act(A, sA, R, verb, arg);
    check(r.status === 400, `rejected: ${why}`, `${r.status} ${r.text.slice(0, 80)}`);
  }
  check((await act(E, sE, R, 'signal', { what: 'ha' })).json.reason === 'not_seated', 'forged: someone not seated cannot act');
  check((await act(A, sA2, R, 'signal', { what: 'ha' })).json.reason === 'not_seated', 'forged: the right member from another tab cannot act on the seat');
  const cid = randomUUID();
  const d1 = await act(A, sA, R, 'signal', { what: 'ooh' }, cid);
  const d2 = await act(A, sA, R, 'signal', { what: 'ooh' }, cid);
  check(d1.json.ok && d2.json.ok && d1.json.seq === d2.json.seq, 'duplicate: a retried action is recorded once (same seq)', `${d1.json.seq} ${d2.json.seq}`);
  // Conflict: two people move their lantern to the same dark corner at the same moment.
  const st = L.freshRoom([0, 1, 2, 3].map((i) => ({ id: `s${i}`, name: `S${i}` })), mulberry32(Number(psql(`SELECT seed FROM private.clubhouse_coop_rounds WHERE id = '${R}'`))));
  const corners = st.seats.map((p) => p.corner);
  check(new Set(corners).size === 4, 'seed deals the four corners', corners.join(','));
  // free a corner by having Di leave, then Ada and Ben race for it
  await leave(D, R);
  const dark = corners[3];
  const [m1, m2] = await Promise.all([act(A, sA, R, 'move', { corner: dark }), act(B, sB, R, 'move', { corner: dark })]);
  check(m1.json.ok && m2.json.ok && m1.json.seq !== m2.json.seq, 'conflict: simultaneous moves get one total order', `${m1.json.seq} ${m2.json.seq}`);
  // Rate limit.
  const burst = await Promise.all(Array.from({ length: 8 }, () => act(C, sC, R, 'signal', { what: 'ha' })));
  check(burst.some((r) => r.json && r.json.reason === 'slow_down') && burst.filter((r) => r.json && r.json.ok).length <= 4, 'rate limit: at most 4 actions a second per seat', burst.map((r) => r.json && (r.json.reason || r.json.seq)).join(','));

  // 4. Efficient sync: only what's new.
  const full = coop(await sync(A, sA, 'lounge', R, 0, null)).round;
  check(full.roster && full.roster.length === 4 && Array.isArray(full.actions) && full.actions.length >= 4, 'joining: roster plus the log so far', JSON.stringify(full).slice(0, 200));
  const quiet = await sync(A, sA, 'lounge', R, full.seq, full.roster_ver);
  const qr = coop(quiet).round;
  check(!qr.actions && !qr.roster && !qr.more && qr.seq === full.seq, 'nothing new: no actions, no roster and no "more" are sent', JSON.stringify(qr));
  report.bytes = { full: Buffer.byteLength(JSON.stringify(full)), quietRound: Buffer.byteLength(JSON.stringify(qr)) };
  await act(B, sB, R, 'signal', { what: 'your call' });
  const delta = coop(await sync(A, sA, 'lounge', R, full.seq, full.roster_ver)).round;
  check(delta.actions && delta.actions.length === 1 && delta.actions[0][2] === 'signal', 'something new: just that action', JSON.stringify(delta));
  check(!JSON.stringify(full).includes(B.cid) && !JSON.stringify(full).includes(B.userId), 'no member ids in the round answer (names and seats only)');

  // 5. Replay: two browsers, same log, same room.
  const log = []; let after = 0;
  for (;;) { const v = coop(await sync(A, sA, 'lounge', R, after, null)).round; if (!v.actions) break; log.push(...v.actions); after = v.seq; if (!v.more) break; }
  const replay = () => { const s = L.freshRoom([0, 1, 2, 3].map((i) => ({ id: `s${i}`, name: `S${i}` })), mulberry32(Number(psql(`SELECT seed FROM private.clubhouse_coop_rounds WHERE id = '${R}'`)))); for (const [, seat, verb, arg] of log) (verb === 'leave' ? L.leave(s, `s${seat}`) : L.act(s, `s${seat}`, verb, arg)); return s; };
  const x1 = replay(); const x2 = replay();
  check(JSON.stringify(x1) === JSON.stringify(x2), 'replay: two browsers reach the identical room from the same log');
  check(x1.seats.filter((p) => p.corner === dark && p.present).length === 1, 'replay: exactly one lantern won the contested corner');

  // 6. Graceful departures.
  // (a) Lease lapse (closed tab, lost connection, idle).
  psql(`UPDATE private.clubhouse_presence SET expires_at = now() - interval '1 second' WHERE session_id = '${sC}'`);
  const afterIdle = coop(await sync(A, sA, 'lounge', R, after, null)).round;
  check(afterIdle.roster.find((p) => p.seat === 2).here === false && afterIdle.actions.some((a) => a[1] === 2 && a[2] === 'leave'), 'a lapsed lease: the seat leaves, logged as a leave (no reason shown)', JSON.stringify(afterIdle).slice(0, 200));
  check(!JSON.stringify(afterIdle).includes('idle'), 'the reason for leaving is not shown to others');
  // (b) Visibility change: hidden profile.
  await visible(C, sC, 'lounge'); await accept(C, sC, R);
  psql(`UPDATE public.community SET is_hidden = true WHERE id = '${C.cid}'`);
  const hid = coop(await sync(A, sA, 'lounge', R, null, null)).round;
  check(hid.roster.filter((p) => p.here).length === 2, 'hiding your profile mid-round: you leave the round', JSON.stringify(hid.roster));
  psql(`UPDATE public.community SET is_hidden = false WHERE id = '${C.cid}'`);
  // (c) Silence: no multiplayer, mid-round or later.
  psql(`INSERT INTO private.clubhouse_social_silences (community_id, until) VALUES ('${B.cid}', now() + interval '1 day')`);
  check((await act(B, sB, R, 'signal', { what: 'ha' })).json.reason === 'silenced', 'silenced mid-round: actions refused and the seat leaves');
  await visible(B, sB, 'lobby');
  check((await invite(B, sB, 'lobby')).json.reason === 'silenced', 'silenced: no invitations');
  await visible(B, sB, 'lounge');
  check(coop(await sync(B, sB, 'lounge')).reason === 'silenced', 'silenced: told multiplayer is unavailable; solo play is client-side and unaffected');
  psql(`DELETE FROM private.clubhouse_social_silences`);
  // (d) Block mid-round: the blocker leaves.
  await visible(E, sE, 'lounge'); await accept(E, sE, R);
  psql(`INSERT INTO private.clubhouse_social_blocks (blocker, blocked) VALUES ('${E.cid}', '${A.cid}')`);
  const blk = coop(await sync(A, sA, 'lounge', R, null, null)).round;
  check(!blk.roster.find((p) => p.name === 'Ed Fifth' && p.here), 'block mid-round: the blocker leaves; nobody is told why', JSON.stringify(blk.roster));
  check((await accept(E, sE, R)).json.reason === 'unavailable', 'blocked pair: joining is refused generically');
  check(!coop(await sync(E, sE, 'lounge')).invite, 'blocked pair: the invitation is not shown');
  psql(`DELETE FROM private.clubhouse_social_blocks`);
  // (e) The last person leaves: the round ends; cleanup deletes it 10 minutes later.
  await leave(A, R); await leave(A, R);
  check(psql(`SELECT status FROM private.clubhouse_coop_rounds WHERE id = '${R}'`) === 'ended', 'everyone gone: the round ends (leave is safe to repeat)');
  psql(`UPDATE private.clubhouse_coop_rounds SET ended_at = now() - interval '11 minutes' WHERE id = '${R}'`);
  psql('SELECT private.clubhouse_coop_cleanup()');
  check(psql(`SELECT count(*) FROM private.clubhouse_coop_actions WHERE round_id = '${R}'`) === '0' && psql(`SELECT count(*) FROM private.clubhouse_coop_rounds WHERE id = '${R}'`) === '0', 'retention: rounds, seats and actions deleted 10 minutes after the end');

  // 7. Forming invitations lapse; one invitation per member per 10 minutes.
  reset();
  for (const [m, s] of [[A, sA], [B, sB]]) await visible(m, s, 'lobby');
  const i2 = await invite(A, sA, 'lobby');
  check(i2.json.ok, 'a new invitation in another room', i2.text);
  await leave(A, i2.json.round);
  check((await invite(A, sA, 'lobby')).json.reason === 'too_soon', 'no repeat invitations within 10 minutes (no nagging)');
  const i3 = await invite(B, sB, 'lobby');
  psql(`UPDATE private.clubhouse_coop_rounds SET created_at = now() - interval '11 minutes' WHERE id = '${i3.json.round}'`);
  psql('SELECT private.clubhouse_coop_cleanup()');
  check(psql(`SELECT status FROM private.clubhouse_coop_rounds WHERE id = '${i3.json.round}'`) === 'ended', 'an invitation nobody accepts lapses quietly after 10 minutes');

  // 8. Pause mid-round ends rounds gently.
  reset();
  for (const [m, s] of [[A, sA], [B, sB]]) await visible(m, s, 'roof');
  const r4 = (await invite(A, sA, 'roof')).json.round; await accept(B, sB, r4); await start(A, sA, r4);
  psql('UPDATE private.clubhouse_coop_switch SET enabled = false');
  const ps = coop(await sync(A, sA, 'roof', r4, null, null));
  check(ps.on === false && ps.round.roster.every((p) => !p.here), 'switched off mid-round: everyone is stepped out, the round ends', JSON.stringify(ps));
  check(psql(`SELECT count(*) FROM private.clubhouse_coop_seats WHERE round_id = '${r4}' AND left_reason = 'paused'`) === '2', 'switch-off departures recorded as paused');

  report.finished = new Date().toISOString(); report.failures = failures;
  if (process.env.REPORT) writeFileSync(process.env.REPORT, JSON.stringify(report, null, 2));
  console.log(`\n${report.checks.length - failures}/${report.checks.length} checks passed`);
  process.exit(failures ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
