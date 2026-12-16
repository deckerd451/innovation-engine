#!/usr/bin/env node
// Clubhouse Phase 4 (The Lantern Hour, multiplayer): integration and ADVERSARIAL checks for the DRAFT
// supabase/sql/migrations/20261217_clubhouse_coop.sql. Never applied to a project.
//
// Drivers (same checks):
//   * stack (CI): a THROWAWAY LOCAL SUPABASE STACK through the real Auth and Data API.
//   * psql (local smoke): DRIVER=psql DB_URL=... against a scratch Postgres with the stand-ins in
//     ../fixtures/clubhouse-presence-bootstrap.sql.
// Replays every round's log through the Clubhouse's own rules (SITE_DIR/clubhouse/lantern.js) and checks
// that the server's completion matches what every browser concludes. Synthetic accounts only; refuses
// any address that is not this machine.
import { execFileSync } from 'node:child_process';
import { randomUUID, randomInt } from 'node:crypto';
import path from 'node:path';
import { writeFileSync, readFileSync } from 'node:fs';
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
  if (DRIVER === 'psql') {
    const userId = randomUUID();
    psql(`INSERT INTO auth.sessions (id, user_id) VALUES ('${userId}', '${userId}')`);
    const cid = psql(`INSERT INTO public.community (user_id, name, onboarding_completed, profile_completed, is_hidden) VALUES ('${userId}', ${q(name)}, true, true, ${!!extra.hidden}) RETURNING id`);
    return { label, name, userId, cid, sid: userId };
  }
  const email = `coop-${label}-${randomUUID().slice(0, 8)}@example.test`; const password = randomUUID();
  const u = await http('POST', `${API}/auth/v1/admin/users`, { headers: { apikey: SERVICE, authorization: `Bearer ${SERVICE}` }, body: { email, password, email_confirm: true } });
  if (u.status >= 300) throw new Error(`create user ${u.status} ${u.text}`);
  const userId = u.json.id;
  const cid = psql(`INSERT INTO public.community (user_id, name, onboarding_completed, profile_completed, is_hidden) VALUES ('${userId}', ${q(name)}, true, true, ${!!extra.hidden}) RETURNING id`);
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
let RULES = 2;
const sync = (m, s, room, round = null, seq = null, roster = null) => rpc(m, 'clubhouse_coop_sync', { p_session: s, p_room: room, p_known: null, p_after: null, p_round: round, p_seq: seq, p_roster: roster });
const invite = (m, s, room, rules = RULES) => rpc(m, 'clubhouse_coop_invite', { p_session: s, p_room: room, p_rules: rules });
const accept = (m, s, round, rules = RULES) => rpc(m, 'clubhouse_coop_accept', { p_session: s, p_round: round, p_rules: rules });
const start = (m, s, round) => rpc(m, 'clubhouse_coop_start', { p_session: s, p_round: round });
const act = (m, s, round, verb, arg = {}, client = randomUUID(), seq = null) => rpc(m, 'clubhouse_coop_act', { p_session: s, p_round: round, p_client: client, p_verb: verb, p_arg: arg, p_seq: seq });
const leave = (m, s, round) => rpc(m, 'clubhouse_coop_leave', { p_session: s, p_round: round });
const away = (m, s, round) => rpc(m, 'clubhouse_coop_away', { p_session: s, p_round: round });
const coop = (r) => (r.json && r.json.coop) || {};
const visible = (m, s, room) => rpc(m, 'clubhouse_presence_sync', { p_session: s, p_room: room, p_known: null });
const reset = () => psql('DELETE FROM private.clubhouse_coop_rounds; DELETE FROM private.clubhouse_social_blocks; DELETE FROM private.clubhouse_social_silences');
const status = (R) => psql(`SELECT status FROM private.clubhouse_coop_rounds WHERE id = '${R}'`);
const unthrottle = (R) => psql(`UPDATE private.clubhouse_coop_actions SET created_at = created_at - interval '5 seconds' WHERE round_id = '${R}'`);
// A view that reveals nothing: no status, roster, seed, seat, actions or anything but the id and 'not_member'.
const sealed = (v) => !!v && v.state === 'not_member' && Object.keys(v).sort().join(',') === 'id,state';

async function main() {
  const SITE = process.env.SITE_DIR || path.resolve(ROOT, '../charlestonhacks.github.io');
  const ver = readFileSync(path.join(SITE, 'clubhouse/index.html'), 'utf8').match(/app\.js\?v=([0-9a-z]+)/);
  const L = await import(pathToFileURL(path.join(SITE, 'clubhouse/lantern.js')).href + (ver ? `?v=${ver[1]}` : ''));
  RULES = L.RULES_VERSION;
  // Everything a seated browser would have: the whole log from the start, paging until done.
  async function fullLog(m, s, room, R) {
    const log = []; let after = 0; let view = null;
    for (;;) {
      view = coop(await sync(m, s, room, R, after, null)).round;
      if (!view || !view.actions) return { log, view };
      log.push(...view.actions); after = view.seq;
      if (!view.more) return { log, view };
    }
  }
  const replayOf = (seed, log) => L.replay({ seed, log }).state;
  const seedOf = (R) => Number(psql(`SELECT seed FROM private.clubhouse_coop_rounds WHERE id = '${R}'`));

  if (DRIVER === 'stack') {
    psqlFile('scripts/tests/clubhouse-presence/stack-fixtures.sql');
    psqlFile('scripts/tests/clubhouse-social/stack-fixtures.sql');
    psqlFile('supabase/sql/migrations/20261215_clubhouse_presence_registry.sql');
    psqlFile('supabase/sql/migrations/20261215b_clubhouse_presence_cleanup_job.sql');
    psqlFile('supabase/sql/migrations/20261216_clubhouse_social.sql');
    psqlFile('supabase/sql/migrations/20261217_clubhouse_coop.sql');
    psqlFile('supabase/sql/migrations/20261217_clubhouse_coop.sql');
    psqlFile('supabase/sql/migrations/20261222_clubhouse_coop_away.sql');
    psqlFile('supabase/sql/migrations/20261222_clubhouse_coop_away.sql');
  }
  check(psql(`SELECT count(*) FROM cron.job WHERE jobname = 'clubhouse-coop-cleanup'`) === '1', 'migration applies (twice), one cleanup job');
  check(psql(`SELECT enabled::text || '/' || pilot_only::text FROM private.clubhouse_coop_switch`) === 'false/true', 'multiplayer starts switched OFF, and limited to a pilot list (empty) once on');
  check(psql(`SELECT enabled::text FROM private.clubhouse_social_switch`) === 'false', 'room talk stays paused (social switch off) throughout');
  check(psql(`SELECT count(*) FROM information_schema.role_table_grants WHERE table_schema = 'private' AND table_name LIKE 'clubhouse_coop%' AND grantee IN ('anon', 'authenticated')`) === '0', 'no table privileges for visitors or members');
  check(psql(`SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'private' AND p.proname LIKE 'clubhouse_coop%' AND has_function_privilege('authenticated', p.oid, 'EXECUTE')`) === '0', 'members cannot call any private helper');
  reset();

  const A = await member('ada', { name: 'Ada Lovelace' }); const B = await member('ben', { name: 'Ben Franklin' });
  const C = await member('cy', { name: 'Cy Twombly' }); const D = await member('di', { name: 'Di Prima' });
  const E = await member('ed', { name: 'Ed Fifth' }); const H = await member('hid', { name: 'Hidden Person', hidden: true });
  const O = await member('out', { name: 'Olive Outsider' });
  const [sA, sB, sC, sD, sE, sH, sO, sA2, sB2] = Array.from({ length: 9 }, () => randomUUID());
  for (const [m, s] of [[A, sA], [B, sB], [C, sC], [D, sD], [E, sE], [H, sH], [O, sO]]) await visible(m, s, 'lounge');
  await visible(A, sA2, 'lounge'); await visible(B, sB2, 'lounge');   // second tabs of Ada and Ben, also visible in the lounge

  // ---------------------------------------------------------------- 0. switch and visitors
  const off = await sync(A, sA, 'lounge');
  check(off.status === 200 && off.json.ok === true && coop(off).on === false && coop(off).reason === 'paused', 'switch off: presence unchanged, multiplayer off', off.text);
  check((await invite(A, sA, 'lounge')).json.reason === 'paused', 'switch off: invitations refused');
  psql('UPDATE private.clubhouse_coop_switch SET enabled = true, pilot_only = false');
  check((await rpc(null, 'clubhouse_coop_invite', { p_session: sA, p_room: 'lounge', p_rules: RULES })).status >= 400, 'visitor cannot invite');
  if (DRIVER === 'stack') {
    for (const t of ['clubhouse_coop_rounds', 'clubhouse_coop_seats', 'clubhouse_coop_actions']) {
      const r = await http('GET', `${API}/rest/v1/${t}?select=*`, { headers: { apikey: ANON, authorization: `Bearer ${A.token}`, 'accept-profile': 'private' } });
      check(r.status >= 400 || (Array.isArray(r.json) && !r.json.length), `member cannot read ${t} directly`, `${r.status} ${r.text.slice(0, 80)}`);
    }
  }
  check((await invite(H, sH, 'lounge')).json.reason === 'profile_hidden', 'hidden member cannot invite');
  check((await invite(A, sA, 'workshop')).json.reason === 'not_here', 'cannot invite a room you are not visible in');
  check((await invite(A, randomUUID(), 'lounge')).json.reason === 'not_here', 'cannot invite from a tab that is not visible (forged session)');

  // ---------------------------------------------------------------- 1. invitation and acceptance
  const R = (await invite(A, sA, 'lounge')).json.round;
  check(!!R, 'Ada lights a lantern (invitation, seat 0)');
  const seen = coop(await sync(B, sB, 'lounge'));
  check(seen.invite && seen.invite.round === R && seen.invite.host === 'Ada Lovelace' && seen.invite.lanterns === 1 && Object.keys(seen.invite).sort().join(',') === 'host,lanterns,round,status', 'Ben (same room) sees one invitation: host name only', JSON.stringify(seen));
  await visible(C, sC, 'workshop');
  check(!coop(await sync(C, sC, 'workshop')).invite, 'nobody outside the room is told');
  check((await invite(B, sB, 'lounge')).json.reason === 'round_here', 'one live round per room');
  check((await start(A, sA, R)).json.reason === 'need_two', 'cannot start alone');
  check((await accept(B, sB, R, RULES + 1)).json.reason === 'refresh', 'a different rules version must refresh first');
  check((await accept(B, sB, R)).json.seat === 1, 'Ben accepts (seat 1)');
  check((await accept(B, sB, R)).json.seat === 1, 'accepting twice from the same tab is idempotent');
  check((await accept(B, sB2, R)).json.reason === 'already_in_round', 'the same member from another tab cannot take a second seat');
  check((await act(A, sA, R, 'signal', { what: 'ha' })).json.reason === 'forming', 'no actions before the lanterns are lit');
  check((await start(B, sB2, R)).json.reason === 'not_member', 'start from the wrong tab is refused');
  check((await start(B, sB, R)).json.ok, 'a seated participant lights the lanterns once two are present');
  await visible(C, sC, 'lounge');
  check(coop(await sync(C, sC, 'lounge')).invite.status === 'open', 'others in the room can still join while seats are free');
  check((await accept(C, sC, R)).json.seat === 2, 'Cy joins mid-round (seat 2)');
  check((await accept(D, sD, R)).json.seat === 3, 'Di joins (seat 3)');
  check((await accept(E, sE, R)).json.reason === 'full', 'a fifth person is refused: groups of 2 to 4');
  check(!coop(await sync(E, sE, 'lounge')).invite, 'a full round is no longer offered');
  {
    const { log } = await fullLog(A, sA, 'lounge', R);
    const joins = log.filter((a) => a[2] === 'join').map((a) => `${a[1]}:${a[3].name}`);
    check(joins.join(',') === '0:Ada Lovelace,1:Ben Franklin,2:Cy Twombly,3:Di Prima', 'arrivals are logged by the server with verified names (seats at start, then joins)', joins.join(','));
  }

  // ---------------------------------------------------------------- 2. round-specific authorization of the view
  for (const [who, m, s, room] of [['an eligible outsider in the same room', O, sO, 'lounge'], ['an outsider in another room', E, sE, 'lounge'], ['the same member from another tab', A, sA2, 'lounge']]) {
    const v = coop(await sync(m, s, room, R, 0, null)).round;
    check(sealed(v), `knowing the round id grants nothing: ${who} gets no status, roster, seed or actions`, JSON.stringify(v));
  }
  const vis = await rpc(null, 'clubhouse_coop_sync', { p_session: sA, p_room: 'lounge', p_known: null, p_after: null, p_round: R, p_seq: 0, p_roster: null });
  check(vis.status >= 400 && !vis.text.includes('Ada'), 'a visitor with the round id gets nothing');
  const before = psql(`SELECT next_seq || '/' || roster_ver FROM private.clubhouse_coop_rounds WHERE id = '${R}'`);
  await sync(O, sO, 'lounge', R, 0, null);
  check(psql(`SELECT next_seq || '/' || roster_ver FROM private.clubhouse_coop_rounds WHERE id = '${R}'`) === before, 'an outsider asking about a round changes nothing in it');
  for (const [who, fn] of [['act', () => act(O, sO, R, 'signal', { what: 'ha' })], ['start', () => start(O, sO, R)], ['leave', () => leave(O, sO, R)]]) {
    const r = await fn();
    check(r.json && (r.json.reason === 'not_member' || (who === 'leave' && r.json.ok)) && !JSON.stringify(r.json).includes('Ada'), `an outsider's ${who} with the round id is refused or a no-op, revealing nothing`, r.text);
  }
  check(psql(`SELECT count(*) FROM private.clubhouse_coop_seats WHERE round_id = '${R}' AND left_at IS NULL`) === '4', 'and the round still has its four lanterns');

  // ---------------------------------------------------------------- 3. validation, forgery, duplicates, conflicts
  for (const [arg, verb, why] of [[{ what: 'free text here' }, 'show', 'unknown thing'], [{ what: 'fog', note: 'x' }, 'power', 'extra field'], [{}, 'give', 'missing target'], [{ corner: 'roof' }, 'move', 'unknown corner'], [{}, 'leave', 'leave through act'], [{}, 'join', 'join through act'], [{}, 'conclude', 'conclude through act'], [{}, 'dance', 'unknown verb'], [{ what: 'x'.repeat(300) }, 'show', 'oversized']]) {
    const r = await act(A, sA, R, verb, arg);
    check(r.status === 400, `rejected: ${why}`, `${r.status} ${r.text.slice(0, 80)}`);
  }
  check((await act(A, sA2, R, 'signal', { what: 'ha' })).json.reason === 'not_member', 'forged: the right member from another tab cannot act on the seat');
  const cid = randomUUID();
  const d1 = await act(A, sA, R, 'signal', { what: 'ooh' }, cid);
  const d2 = await act(A, sA, R, 'signal', { what: 'ooh' }, cid);
  check(d1.json.ok && d2.json.ok && d1.json.seq === d2.json.seq, 'duplicate: a genuine retry is recorded once (same seq)', `${d1.json.seq} ${d2.json.seq}`);
  check((await act(B, sB, R, 'signal', { what: 'ooh' }, cid)).json.reason === 'client_id_conflict', 'duplicate id from another participant: refused');
  check((await act(A, sA, R, 'signal', { what: 'ha' }, cid)).json.reason === 'client_id_conflict', 'duplicate id with different content: refused');
  check(psql(`SELECT count(*) FROM private.clubhouse_coop_actions WHERE round_id = '${R}' AND client_id = '${cid}'`) === '1', 'the log holds the original action only');
  // Conflict: two people race for the same corner, freed by Di leaving.
  await leave(D, sD, R);
  const corners = replayOf(seedOf(R), (await fullLog(A, sA, 'lounge', R)).log).seats;
  const dark = corners.find((p) => p.id === 's3').corner;
  const [m1, m2] = await Promise.all([act(A, sA, R, 'move', { corner: dark }), act(B, sB, R, 'move', { corner: dark })]);
  check(m1.json.ok && m2.json.ok && m1.json.seq !== m2.json.seq, 'conflict: simultaneous moves get one total order', `${m1.json.seq} ${m2.json.seq}`);
  check(replayOf(seedOf(R), (await fullLog(A, sA, 'lounge', R)).log).seats.filter((p) => p.present && p.corner === dark).length === 1, 'conflict: exactly one lantern holds the contested corner in every replay');
  const burst = await Promise.all(Array.from({ length: 8 }, () => act(C, sC, R, 'signal', { what: 'ha' })));
  check(burst.some((r) => r.json && r.json.reason === 'slow_down') && burst.filter((r) => r.json && r.json.ok).length <= 4, 'rate limit: at most 4 actions a second per seat');
  unthrottle(R);

  // ---------------------------------------------------------------- 4. efficient sync
  const full = coop(await sync(A, sA, 'lounge', R, 0, null)).round;
  check(full.state === 'member' && full.roster && full.roster.length === 3 && Array.isArray(full.actions), 'a participant: roster plus the log so far', JSON.stringify(full).slice(0, 200));
  const quiet = coop(await sync(A, sA, 'lounge', R, full.seq, full.roster_ver)).round;
  check(!quiet.actions && !quiet.roster && !quiet.more && quiet.seq === full.seq, 'nothing new: no actions, roster or "more"', JSON.stringify(quiet));
  await act(B, sB, R, 'signal', { what: 'your call' });
  const delta = coop(await sync(A, sA, 'lounge', R, full.seq, full.roster_ver)).round;
  check(delta.actions && delta.actions.length === 1 && delta.actions[0][2] === 'signal', 'something new: just that action');
  check(!JSON.stringify(full).includes(B.cid) && !JSON.stringify(full).includes(B.userId), 'no member ids in the round answer (names and seats only)');

  // ---------------------------------------------------------------- 5. eligibility on every operation; revoked participants see nothing
  // (a) Lease lapse: reconciled before an action; the lapsed seat leaves; its next read is sealed.
  psql(`UPDATE private.clubhouse_presence SET expires_at = now() - interval '1 second' WHERE session_id = '${sC}'`);
  const lapsed = await act(C, sC, R, 'signal', { what: 'ha' });
  check(lapsed.json && lapsed.json.ok === false, 'a lapsed tab cannot act (eligibility reconciled before accepting the action)', lapsed.text);
  check(psql(`SELECT left_reason FROM private.clubhouse_coop_seats WHERE round_id = '${R}' AND seat = 2`) === 'idle', 'the lapsed seat left (logged as a leave; the reason is not shown to others)');
  await visible(C, sC, 'lounge');
  check(sealed(coop(await sync(C, sC, 'lounge', R, 0, null)).round), 'a former participant receives no further round history');
  // (b) Revoked membership: a disabled account (no active profile) is refused everywhere and its seat leaves.
  check((await accept(C, sC, R)).json.seat === 2, 'Cy rejoins: the freed seat is reused');
  psql(`UPDATE public.community SET is_disabled = true WHERE id = '${C.cid}'`);
  const rev = await sync(C, sC, 'lounge', R, 0, null);
  check(rev.status >= 400 || sealed(coop(rev).round), 'revoked membership: the round history stops at once', rev.text.slice(0, 120));
  await sync(A, sA, 'lounge', R, null, null);
  check(psql(`SELECT left_reason FROM private.clubhouse_coop_seats WHERE round_id = '${R}' AND seat = 2`) === 'hidden', 'revoked membership: the seat is stepped out on the next participant sync');
  psql(`UPDATE public.community SET is_disabled = false WHERE id = '${C.cid}'`);
  // (c) Hidden profile.
  check((await accept(C, sC, R)).json.seat === 2, 'Cy rejoins again');
  psql(`UPDATE public.community SET is_hidden = true WHERE id = '${C.cid}'`);
  check((await act(C, sC, R, 'signal', { what: 'ha' })).json.ok === false, 'hiding your profile: actions refused');
  check(sealed(coop(await sync(C, sC, 'lounge', R, 0, null)).round), 'hiding your profile: no more round history');
  psql(`UPDATE public.community SET is_hidden = false WHERE id = '${C.cid}'`);
  await visible(C, sC, 'lounge');
  // (d) Wrong room: moving to another room steps you out (lease is room-bound).
  check((await accept(C, sC, R)).json.seat === 2, 'Cy rejoins once more');
  await visible(C, sC, 'lobby');
  check((await act(C, sC, R, 'signal', { what: 'ha' })).json.ok === false && psql(`SELECT left_at IS NOT NULL FROM private.clubhouse_coop_seats WHERE round_id = '${R}' AND seat = 2`) === 't', 'leaving the room: the next action is refused and the seat leaves');
  await visible(C, sC, 'lounge');
  // (e) Silence: no multiplayer, mid-round or later; solo is client-side and unaffected.
  check((await accept(C, sC, R)).json.seat === 2, 'Cy rejoins');
  psql(`INSERT INTO private.clubhouse_social_silences (community_id, until) VALUES ('${C.cid}', now() + interval '1 day')`);
  check((await act(C, sC, R, 'signal', { what: 'ha' })).json.reason === 'silenced', 'silenced mid-round: actions refused and the seat leaves');
  check(sealed(coop(await sync(C, sC, 'lounge', R, 0, null)).round) && coop(await sync(C, sC, 'lounge')).reason === 'silenced', 'silenced: no round history, told multiplayer is unavailable');
  check((await accept(C, sC, R)).json.reason === 'silenced' && (await invite(C, sC, 'lounge')).json.reason === 'silenced', 'silenced: cannot accept or invite');
  psql(`DELETE FROM private.clubhouse_social_silences`);
  // (f) Block: the blocker leaves; the blocked pair cannot join each other; reconciled before accept.
  check((await accept(C, sC, R)).json.seat === 2, 'Cy rejoins after the silence ends');
  psql(`INSERT INTO private.clubhouse_social_blocks (blocker, blocked) VALUES ('${C.cid}', '${A.cid}')`);
  const blk = await act(A, sA, R, 'signal', { what: 'ha' });
  check(blk.json.ok && psql(`SELECT left_reason FROM private.clubhouse_coop_seats WHERE round_id = '${R}' AND seat = 2`) === 'blocked', 'a block mid-round: reconciled before the next action; the blocker leaves', blk.text);
  check(sealed(coop(await sync(C, sC, 'lounge', R, 0, null)).round), 'the blocker receives nothing further');
  check((await accept(C, sC, R)).json.reason === 'unavailable' && !coop(await sync(C, sC, 'lounge')).invite, 'blocked pair: joining refused generically; no invitation shown');
  psql(`DELETE FROM private.clubhouse_social_blocks`);
  // (g) Start reconciles too: a forming round whose other member lapsed cannot start.
  reset();
  for (const [m, s] of [[A, sA], [B, sB]]) await visible(m, s, 'roof');
  const Rs = (await invite(A, sA, 'roof')).json.round; await accept(B, sB, Rs);
  psql(`UPDATE private.clubhouse_presence SET expires_at = now() - interval '1 second' WHERE session_id = '${sB}'`);
  check((await start(A, sA, Rs)).json.reason === 'need_two', 'start reconciles first: a lapsed member does not count toward two');
  await visible(B, sB, 'roof');
  check((await accept(B, sB, Rs)).json.ok && (await start(A, sA, Rs)).json.ok, 'once they are back, the round can start');

  // ---------------------------------------------------------------- 6. tab isolation in leave
  await visible(A, sA2, 'roof');
  check((await leave(A, sA2, Rs)).json.ok && psql(`SELECT count(*) FROM private.clubhouse_coop_seats WHERE round_id = '${Rs}' AND left_at IS NULL`) === '2', 'leave from another tab of the same member does nothing');
  check((await leave(A, sA, Rs)).json.ok && psql(`SELECT left_reason FROM private.clubhouse_coop_seats WHERE round_id = '${Rs}' AND seat = 0`) === 'leave', 'leave from the seat\'s own tab works');
  check((await leave(A, sA, Rs)).json.ok, 'and is safe to repeat');

  // ---------------------------------------------------------------- 7. explicit completion
  reset();
  for (const [m, s] of [[A, sA], [B, sB], [C, sC]]) await visible(m, s, 'lobby');
  const Rc = (await invite(A, sA, 'lobby')).json.round; await accept(B, sB, Rc); await accept(C, sC, Rc); await start(A, sA, Rc);
  await act(A, sA, Rc, 'ready'); await act(B, sB, Rc, 'ready');
  await act(C, sC, Rc, 'power', { what: 'fog' });   // a plan action clears everyone's READY (even if it does nothing)
  await act(C, sC, Rc, 'ready');
  check(status(Rc) === 'open', 'a plan action clears READY: not complete yet');
  await act(A, sA, Rc, 'ready');
  const last = await act(B, sB, Rc, 'ready');
  check(status(Rc) === 'done' && last.json.round.status === 'done', 'everyone READY: the server marks the round done', last.text.slice(0, 160));
  check((await act(A, sA, Rc, 'signal', { what: 'ha' })).json.reason === 'done', 'a done round accepts no more actions');
  const fin = await fullLog(C, sC, 'lobby', Rc);
  const finState = replayOf(seedOf(Rc), fin.log);
  check(fin.view && fin.view.status === 'done' && finState.done && finState.result, 'participants can still read the ending; their replay reaches the same completion', JSON.stringify(fin.view).slice(0, 120));
  check((await invite(A, sA, 'lobby')).json.reason === 'too_soon' && psql(`SELECT count(*) FROM private.clubhouse_coop_seats WHERE community_id = '${A.cid}' AND left_at IS NULL`) === '0', 'starting something new releases a finished round\'s seat');
  // A departure can complete the round: everyone remaining is ready.
  reset();
  for (const [m, s] of [[A, sA], [B, sB], [C, sC]]) await visible(m, s, 'porch');
  const Rl = (await invite(A, sA, 'porch')).json.round; await accept(B, sB, Rl); await accept(C, sC, Rl); await start(A, sA, Rl);
  await act(A, sA, Rl, 'ready'); await act(B, sB, Rl, 'ready');
  await leave(C, sC, Rl);
  check(status(Rl) === 'done' && replayOf(seedOf(Rl), (await fullLog(A, sA, 'porch', Rl)).log).done, 'someone leaves and everyone left is ready: the room opens, on the server and in every replay');
  // A rejoined seat does not inherit the previous occupant's READY.
  reset();
  for (const [m, s] of [[A, sA], [B, sB], [C, sC], [D, sD]]) await visible(m, s, 'sandbox');
  const Rj = (await invite(A, sA, 'sandbox')).json.round; await accept(B, sB, Rj); await accept(C, sC, Rj); await start(A, sA, Rj);
  await act(C, sC, Rj, 'ready'); await leave(C, sC, Rj); await accept(D, sD, Rj);
  await act(A, sA, Rj, 'ready'); await act(B, sB, Rj, 'ready');
  check(status(Rj) === 'open' && !replayOf(seedOf(Rj), (await fullLog(A, sA, 'sandbox', Rj)).log).done, 'a new occupant of a freed seat is not ready until they say so (server and replay agree)');
  await act(D, sD, Rj, 'ready');
  check(status(Rj) === 'done', 'then they say READY and the room opens');

  // Property: random play; after every action the server's "done" equals the browsers' replay.
  let agree = true; let steps = 0; let rounds = 0;
  const verbs = [['ready', {}], ['ready', {}], ['ready', {}], ['unready', {}], ['signal', { what: 'ooh' }], ['show', { what: 'fog' }], ['power', { what: 'fog' }], ['unplug', { what: 'fog' }], ['use', { what: 'telescope' }], ['move', { corner: 'stage' }], ['take', { what: 'knife' }]];
  for (let k = 0; k < 6; k += 1) {
    reset();
    const room = ['porch', 'lobby', 'lounge', 'workshop', 'sandbox', 'roof'][k];
    const ppl = [[A, sA], [B, sB], [C, sC]].slice(0, 2 + (k % 2));
    for (const [m, s] of ppl) await visible(m, s, room);
    const Rp = (await invite(ppl[0][0], ppl[0][1], room)).json.round;
    if (!Rp) { agree = false; console.log('NOTE could not invite (too_soon?)'); continue; }
    for (const [m, s] of ppl.slice(1)) await accept(m, s, Rp);
    await start(ppl[0][0], ppl[0][1], Rp); rounds += 1;
    for (let i = 0; i < 25 && status(Rp) === 'open'; i += 1) {
      const [m, s] = ppl[randomInt(ppl.length)];
      const [v, a] = verbs[randomInt(verbs.length)];
      await act(m, s, Rp, v, a); steps += 1; unthrottle(Rp);
      const rep = replayOf(seedOf(Rp), (await fullLog(ppl[0][0], ppl[0][1], room, Rp)).log);
      if ((status(Rp) === 'done') !== !!rep.done) { agree = false; console.log(`NOTE mismatch at step ${i}: server ${status(Rp)}, replay done=${rep.done}`); }
    }
  }
  check(agree, `completion property: the server and every replay agree after each of ${steps} random actions in ${rounds} rounds`);

  // ---------------------------------------------------------------- 8. bounded lifetime and the action cap
  reset();
  for (const [m, s] of [[A, sA], [B, sB]]) await visible(m, s, 'cellar');
  const Rcap = (await invite(A, sA, 'cellar')).json.round; await accept(B, sB, Rcap); await start(A, sA, Rcap);
  psql(`INSERT INTO private.clubhouse_coop_actions (round_id, seq, seat, verb, arg, created_at) SELECT '${Rcap}', g, g % 2, 'signal', '{"what":"ha"}', now() - interval '1 minute' FROM generate_series(3, 397) g; UPDATE private.clubhouse_coop_rounds SET next_seq = 397 WHERE id = '${Rcap}'`);
  check((await act(A, sA, Rcap, 'signal', { what: 'ooh' })).json.ok && status(Rcap) === 'open', 'below the cap: still open');
  const capped = await act(B, sB, Rcap, 'signal', { what: 'ooh' });
  const capLog = (await fullLog(A, sA, 'cellar', Rcap)).log;
  check(capped.json.ok && status(Rcap) === 'done' && capLog.at(-1)[2] === 'conclude' && capLog.at(-1)[1] === -1 && capLog.length === 400, 'at the action cap the round concludes gracefully (server "conclude", done)', `${status(Rcap)} ${capLog.length} ${JSON.stringify(capLog.at(-1))}`);
  const capRun = L.replay({ seed: seedOf(Rcap), log: capLog });
  check(capRun.state.done && JSON.stringify(capRun).includes('burning low'), 'the replay shows a gentle ending, not an error');
  check((await act(A, sA, Rcap, 'signal', { what: 'ha' })).json.reason === 'done', 'nothing after the cap');
  for (const [label, sql] of [['60 minutes after starting', `started_at = now() - interval '61 minutes'`], ['20 minutes without an action', `last_action_at = now() - interval '21 minutes'`]]) {
    reset();
    for (const [m, s] of [[A, sA], [B, sB]]) await visible(m, s, 'workshop');
    psql(`UPDATE private.clubhouse_coop_rounds SET created_at = created_at - interval '1 hour'`);
    const Rt = (await invite(B, sB, 'workshop')).json.round; await accept(A, sA, Rt); await start(B, sB, Rt);
    psql(`UPDATE private.clubhouse_coop_rounds SET ${sql} WHERE id = '${Rt}'`);
    const v = coop(await sync(B, sB, 'workshop', Rt, null, null)).round;
    const tl = (await fullLog(B, sB, 'workshop', Rt)).log;
    check(v && v.status === 'done' && tl.at(-1)[2] === 'conclude' && replayOf(seedOf(Rt), tl).done, `bounded lifetime: ${label}, the round concludes gracefully`, JSON.stringify(v).slice(0, 120));
    psql(`DELETE FROM private.clubhouse_coop_rounds WHERE id = '${Rt}'`);
  }
  // Retention: done rounds readable for 10 minutes, then deleted with everything in them.
  reset();
  for (const [m, s] of [[A, sA], [B, sB]]) await visible(m, s, 'porch');
  psql(`INSERT INTO private.clubhouse_coop_rounds (room, rules, seed, host, status, ended_at, created_at) VALUES ('porch', ${RULES}, 7, '${A.cid}', 'done', now() - interval '11 minutes', now() - interval '1 hour')`);
  psql('SELECT private.clubhouse_coop_cleanup()');
  check(psql('SELECT count(*) FROM private.clubhouse_coop_rounds') === '0' && psql('SELECT count(*) FROM private.clubhouse_coop_actions') === '0' && psql('SELECT count(*) FROM private.clubhouse_coop_seats') === '0', 'retention: rounds, seats and actions deleted 10 minutes after the end');

  // ---------------------------------------------------------------- 9. forming lapse, no nagging, pause
  reset();
  for (const [m, s] of [[A, sA], [B, sB]]) await visible(m, s, 'lobby');
  psql(`DELETE FROM private.clubhouse_coop_rounds`);
  const i2 = await invite(A, sA, 'lobby'); await leave(A, sA, i2.json.round);
  check((await invite(A, sA, 'lobby')).json.reason === 'too_soon', 'no repeat invitations within 10 minutes (no nagging)');
  const i3 = await invite(B, sB, 'lobby');
  psql(`UPDATE private.clubhouse_coop_rounds SET created_at = now() - interval '11 minutes' WHERE id = '${i3.json.round}'`);
  psql('SELECT private.clubhouse_coop_cleanup()');
  check(status(i3.json.round) === 'ended', 'an invitation nobody accepts lapses quietly after 10 minutes');
  reset();
  psql(`UPDATE private.clubhouse_coop_rounds SET created_at = now() - interval '1 hour'`);
  for (const [m, s] of [[A, sA], [B, sB]]) await visible(m, s, 'roof');
  const r4 = (await invite(C, sC, 'roof')).json.round || null;
  await visible(C, sC, 'roof');
  const r4b = r4 || (await invite(C, sC, 'roof')).json.round;
  await accept(A, sA, r4b); await start(C, sC, r4b);
  psql('UPDATE private.clubhouse_coop_switch SET enabled = false');
  const ps = coop(await sync(A, sA, 'roof', r4b, null, null));
  check(ps.on === false && sealed(ps.round) && status(r4b) === 'ended', 'switched off mid-round: everyone is stepped out, the round ends, nothing more is shown', JSON.stringify(ps));
  check(psql(`SELECT count(*) FROM private.clubhouse_coop_seats WHERE round_id = '${r4b}' AND left_reason = 'paused'`) === '2', 'switch-off departures recorded as paused');

  // ---------------------------------------------------------------- 10. final review (15 Dec 2026, 20:11)
  psql('UPDATE private.clubhouse_coop_switch SET enabled = true, pilot_only = false');
  const allText = async (m, s, room, R) => JSON.stringify((await fullLog(m, s, room, R)).log);
  async function doneRound(room, ppl) {
    reset();
    for (const [m, s] of ppl) await visible(m, s, room);
    const id = (await invite(ppl[0][0], ppl[0][1], room)).json.round;
    for (const [m, s] of ppl.slice(1)) await accept(m, s, id);
    await start(ppl[0][0], ppl[0][1], id);
    for (const [m, s] of ppl) await act(m, s, id, 'ready');
    return id;
  }
  // (a) A finished round is readable only by participants who are still eligible from the same tab and room.
  {
    const Rd = await doneRound('lobby', [[A, sA], [B, sB]]);
    check(status(Rd) === 'done' && coop(await sync(B, sB, 'lobby', Rd, 0, null)).round.state === 'member', 'review: a finished round is readable by its participants');
    await visible(B, sB, 'lounge');
    check(sealed(coop(await sync(B, sB, 'lounge', Rd, 0, null)).round), 'review: after moving to another room, a finished round is no longer readable');
    const Rd2 = await doneRound('lobby', [[A, sA], [B, sB]]);
    psql(`UPDATE private.clubhouse_presence SET expires_at = now() - interval '1 second' WHERE session_id = '${sB}'`);
    psql('SELECT private.clubhouse_coop_cleanup()');
    check(sealed(coop(await sync(B, sB, 'lobby', Rd2, 0, null)).round), 'review: after the presence lease expires, a finished round is no longer readable (even from the same tab)');
    check(coop(await sync(A, sA, 'lobby', Rd2, 0, null)).round.state === 'member', 'review: the other participant can still read it');
  }
  // (b) Invitations disappear as soon as the person behind them may no longer be shown.
  for (const [label, revoke, restore] of [
    ['the host is silenced', () => psql(`INSERT INTO private.clubhouse_social_silences (community_id, until) VALUES ('${A.cid}', now() + interval '1 day')`), () => psql('DELETE FROM private.clubhouse_social_silences')],
    ['the host hides their profile', () => psql(`UPDATE public.community SET is_hidden = true WHERE id = '${A.cid}'`), () => psql(`UPDATE public.community SET is_hidden = false WHERE id = '${A.cid}'`)],
    ['the host\'s presence lease expires', () => psql(`UPDATE private.clubhouse_presence SET expires_at = now() - interval '1 second' WHERE session_id = '${sA}'`), () => {}],
    ['the host moves to another room', async () => { await visible(A, sA, 'workshop'); }, () => {}],
    ['the invitation is over 10 minutes old', () => psql(`UPDATE private.clubhouse_coop_rounds SET created_at = now() - interval '11 minutes'`), () => {}],
  ]) {
    reset();
    for (const [m, s] of [[A, sA], [B, sB]]) await visible(m, s, 'porch');
    const Ri = (await invite(A, sA, 'porch')).json.round;
    check(coop(await sync(B, sB, 'porch')).invite?.round === Ri, `review: invitation shown (before: ${label})`);
    await revoke();
    const inv = coop(await sync(B, sB, 'porch')).invite;
    check(!inv && !JSON.stringify(inv || {}).includes('Ada'), `review: stale invitation withdrawn at once when ${label}`, JSON.stringify(inv));
    await restore();
  }
  {
    reset();
    for (const [m, s] of [[A, sA], [B, sB], [C, sC]]) await visible(m, s, 'porch');
    const Rh = (await invite(A, sA, 'porch')).json.round; await accept(B, sB, Rh); await leave(A, sA, Rh);
    const inv = coop(await sync(C, sC, 'porch')).invite;
    check(inv && inv.host === 'Ben Franklin' && inv.lanterns === 1, 'review: when the host leaves, the invitation names someone still there', JSON.stringify(inv));
  }
  // (c) Seat reuse: a client id belongs to the member who sent it, not to the seat number.
  {
    reset();
    for (const [m, s] of [[A, sA], [B, sB], [C, sC], [D, sD], [E, sE]]) await visible(m, s, 'roof');
    const Rr = (await invite(A, sA, 'roof')).json.round; await accept(B, sB, Rr); await accept(D, sD, Rr); await accept(E, sE, Rr); await start(A, sA, Rr);
    await leave(D, sD, Rr); await leave(E, sE, Rr); // seats 2 and 3 have been used too, so the next arrival reuses a number
    const x = randomUUID();
    const first = await act(B, sB, Rr, 'signal', { what: 'ooh' }, x);
    await leave(B, sB, Rr);
    const seat = (await accept(C, sC, Rr)).json.seat;
    const reuse = await act(C, sC, Rr, 'signal', { what: 'ooh' }, x);
    check(first.json.ok && seat === 1 && reuse.json.reason === 'client_id_conflict', 'review: a reused seat cannot claim the previous occupant\'s action id', `${seat} ${reuse.text}`);
    unthrottle(Rr);
    const mine = await act(C, sC, Rr, 'signal', { what: 'ha' });
    check(mine.json.ok && psql(`SELECT seat || ':' || (community_id = '${C.cid}')::text FROM private.clubhouse_coop_actions WHERE round_id = '${Rr}' AND seq = ${mine.json.seq}`) === '1:true', 'review: each action records the member who sent it');
    // (d) Departed participants' names are not kept in the history others (and later arrivals) can read.
    const hist = await allText(C, sC, 'roof', Rr);
    check(!/Ben Franklin|Di Prima|Ed Fifth/.test(hist) && hist.includes('Cy Twombly') && hist.includes('Ada Lovelace'), 'review: a later arrival does not learn the names of people who already left', hist.slice(0, 300));
    check(psql(`SELECT count(*) FROM private.clubhouse_coop_seats WHERE round_id = '${Rr}' AND (name LIKE '%Ben%' OR name LIKE '%Prima%' OR name LIKE '%Fifth%')`) === '0', 'review: the server keeps no name for a departed seat');
    const rep = L.replay({ seed: seedOf(Rr), log: (await fullLog(A, sA, 'roof', Rr)).log });
    check(rep.state.seats.find((p) => p.id === 's1').name === 'Cy Twombly' && rep.lines.some((l) => /^Someone hangs up/.test(l.text)), 'review: replays still work: the departed seat reads as "Someone"', rep.lines.map((l) => l.text).filter((t) => /hangs up|lights a lantern/.test(t)).join(' | '));
    await leave(A, sA, Rr);
    check(!(await allText(C, sC, 'roof', Rr)).includes('Ada Lovelace'), 'review: the same holds for every departure, the host\'s included');
  }
  // (e) A revoked sign-in session gets nothing, for open and finished rounds alike.
  {
    const F = await member('fay', { name: 'Fay Revoked' }); const sF = randomUUID(); await visible(F, sF, 'cellar'); await visible(A, sA, 'cellar');
    reset();
    const Rv = (await invite(A, sA, 'cellar')).json.round; await accept(F, sF, Rv); await start(A, sA, Rv);
    psql(`DELETE FROM auth.sessions WHERE user_id = '${F.userId}'`);
    const r1 = await sync(F, sF, 'cellar', Rv, 0, null);
    const r2 = await act(F, sF, Rv, 'signal', { what: 'ha' });
    check(r1.status >= 400 && !r1.text.includes('Ada') && r2.status >= 400, 'review: a revoked session can read and do nothing', `${r1.status} ${r2.status}`);
    psql(`UPDATE private.clubhouse_presence SET expires_at = now() - interval '1 second' WHERE community_id = '${F.cid}'`);
    psql('SELECT private.clubhouse_coop_cleanup()');
    check(psql(`SELECT left_at IS NOT NULL FROM private.clubhouse_coop_seats WHERE round_id = '${Rv}' AND community_id = '${F.cid}'`) === 't', 'review: and its seat is released once its lease lapses');
  }
  psql('UPDATE private.clubhouse_coop_switch SET enabled = false');

  // ---------------------------------------------------------------- 11. the supervised pilot gate
  {
    reset();
    psql(`UPDATE private.clubhouse_coop_switch SET enabled = true, pilot_only = true; DELETE FROM private.clubhouse_coop_pilot`);
    for (const [m, s] of [[A, sA], [B, sB], [C, sC]]) await visible(m, s, 'lounge');
    check((await invite(A, sA, 'lounge')).json.reason === 'paused', 'pilot: on, with an empty pilot list, admits nobody');
    psql(`INSERT INTO private.clubhouse_coop_pilot (community_id) VALUES ('${A.cid}'), ('${B.cid}')`);
    const Rp = (await invite(A, sA, 'lounge')).json.round;
    check(!!Rp && coop(await sync(B, sB, 'lounge')).invite?.round === Rp, 'pilot: a pilot member can invite, and the other pilot member sees it');
    const cv = coop(await sync(C, sC, 'lounge'));
    check(cv.on === false && cv.reason === 'paused' && !cv.invite, 'pilot: anyone else in the room is told multiplayer is off and sees no invitation', JSON.stringify(cv));
    check((await accept(C, sC, Rp)).json.reason === 'paused' && (await invite(C, sC, 'workshop')).json.reason !== undefined, 'pilot: anyone else cannot join or invite');
    check((await accept(B, sB, Rp)).json.ok && (await start(A, sA, Rp)).json.ok && (await act(B, sB, Rp, 'ready')).json.ok, 'pilot: the two pilot members can play');
    check(sealed(coop(await sync(C, sC, 'lounge', Rp, 0, null)).round), 'pilot: an outsider learns nothing about the pilot round');
    psql(`DELETE FROM private.clubhouse_coop_pilot WHERE community_id = '${B.cid}'`);
    await sync(A, sA, 'lounge', Rp, null, null);
    check(psql(`SELECT left_reason FROM private.clubhouse_coop_seats WHERE round_id = '${Rp}' AND seat = 1`) === 'paused' && sealed(coop(await sync(B, sB, 'lounge', Rp, 0, null)).round), 'pilot: removing someone from the list steps them out at once');
    psql(`UPDATE private.clubhouse_coop_switch SET enabled = false, pilot_only = true; DELETE FROM private.clubhouse_coop_pilot`);
  }

  // ---------------------------------------------------------------- 12. background tabs (20261222_clubhouse_coop_away)
  {
    reset();
    psql('UPDATE private.clubhouse_coop_switch SET enabled = true, pilot_only = false');
    const lapse = (s) => psql(`UPDATE private.clubhouse_presence SET expires_at = now() - interval '1 second' WHERE session_id = '${s}'`);
    const seat = (R, cid, col = 'left_reason') => psql(`SELECT coalesce(${col}::text, '') FROM private.clubhouse_coop_seats WHERE round_id = '${R}' AND community_id = '${cid}'`);
    const play = async (room) => {
      for (const [m, s] of [[A, sA], [B, sB], [C, sC]]) await visible(m, s, room);
      const R = (await invite(A, sA, room)).json.round; await accept(B, sB, R); await start(A, sA, R); return R;
    };
    let R = await play('lounge');
    const ver = Number(psql(`SELECT roster_ver FROM private.clubhouse_coop_rounds WHERE id = '${R}'`));
    check((await away(B, sB, R)).json.ok === true && (await away(B, sB, R)).json.ok === true, 'away: a seated tab can say it stepped away (safe to repeat)');
    check(Number(psql(`SELECT roster_ver FROM private.clubhouse_coop_rounds WHERE id = '${R}'`)) === ver + 1, 'away: the roster changes once');
    const outsider = await away(C, sC, R); const otherTab = await away(B, randomUUID(), R);
    check(outsider.json.ok === false && otherTab.json.ok === false && Number(psql(`SELECT roster_ver FROM private.clubhouse_coop_rounds WHERE id = '${R}'`)) === ver + 1, 'away: an outsider or another tab of the member changes nothing');
    lapse(sB);
    const seen = coop(await sync(A, sA, 'lounge', R, 0, null)).round;
    check(seat(R, B.cid, 'left_at') === '' && seen.roster.find((p) => p.seat === 1).away === true && !seen.roster.find((p) => p.seat === 0).away, 'away: a lapsed lease no longer steps an away seat out; round-mates see away: true', JSON.stringify(seen.roster));
    check(!coop(await sync(C, sC, 'lounge')).round && !JSON.stringify(coop(await sync(C, sC, 'lounge'))).includes('away'), 'away: nobody outside the round learns of it');
    check(psql(`SELECT count(*) FROM private.clubhouse_presence WHERE session_id = '${sB}' AND expires_at > now()`) === '0', 'away: general presence is unchanged (the member is no longer visible in the room)');
    // Back: presence renewed after going away clears it.
    await visible(B, sB, 'lounge');
    const back = coop(await sync(B, sB, 'lounge', R, 0, null)).round;
    check(back.state === 'member' && seat(R, B.cid, 'away_since') === '' && !back.roster.find((p) => p.seat === 1).away, 'away: back in time, the seat is simply back');
    unthrottle(R);
    check((await act(B, sB, R, 'signal', { what: 'ha' })).json.ok === true, 'away: and can act again');
    // Still visible while hidden (within the lease): not cleared until presence is renewed after going away.
    await away(B, sB, R); await sync(A, sA, 'lounge', R, null, null);
    check(seat(R, B.cid, 'away_since') !== '', 'away: a lease that is still running from before does not count as back');
    // Out of time: stepped out as away, logged gently, name forgotten.
    lapse(sB); psql(`UPDATE private.clubhouse_coop_seats SET away_since = now() - interval '7 minutes' WHERE round_id = '${R}' AND community_id = '${B.cid}'`);
    psql('SELECT private.clubhouse_coop_cleanup()');
    check(seat(R, B.cid) === 'away' && seat(R, B.cid, 'name') === '', 'away: not back within the hold, the seat leaves as away and its name is forgotten');
    check(psql(`SELECT arg::text FROM private.clubhouse_coop_actions WHERE round_id = '${R}' AND verb = 'leave' ORDER BY seq DESC LIMIT 1`) === '{"why": "away"}', 'away: logged as leave { why: away }');
    check(sealed(coop(await sync(B, sB, 'lounge', R, 0, null)).round), 'away: the returning tab learns nothing more about the round');
    const { log } = await fullLog(A, sA, 'lounge', R);
    const st = replayOf(seedOf(R), log);
    check(st.seats.find((p) => p.id === 's1').present === false && log.some((a) => a[2] === 'leave' && a[3] && a[3].why === 'away'), 'away: every browser replays the departure');
    // The hold is tied to the Auth session that declared it: signing out anywhere ends it.
    reset(); psql('UPDATE private.clubhouse_coop_switch SET enabled = true');
    {
      const R3 = await play('roof');
      await away(B, sB, R3); lapse(sB);
      await sync(A, sA, 'roof', R3, null, null);
      check(seat(R3, B.cid, 'left_at') === '' && psql(`SELECT away_auth_session IS NOT NULL FROM private.clubhouse_coop_seats WHERE round_id = '${R3}' AND community_id = '${B.cid}'`) === 't', 'away: the hold records the Auth session that declared it');
      const saved = psql(`SELECT row_to_json(s)::text FROM auth.sessions s WHERE user_id = '${B.userId}' LIMIT 1`);
      psql(`DELETE FROM auth.sessions WHERE user_id = '${B.userId}'`);
      psql('SELECT private.clubhouse_coop_cleanup()');
      check(seat(R3, B.cid) === 'idle' && seat(R3, B.cid, 'name') === '', 'away: signed out anywhere, the hold ends at the next reconcile (no 6-minute wait), name forgotten');
      // Restore B's session for the rest of the run (synthetic).
      if (saved) psql(`INSERT INTO auth.sessions SELECT * FROM json_populate_record(NULL::auth.sessions, ${q(saved)})`);
    }
    // A lapsed lease used to mask the block check while its owner was away.
    reset(); psql('UPDATE private.clubhouse_coop_switch SET enabled = true');
    {
      const blockedRound = await play('lounge');
      await away(B, sB, blockedRound); lapse(sB);
      psql(`INSERT INTO private.clubhouse_social_blocks (blocker, blocked) VALUES ('${B.cid}', '${A.cid}')`);
      const afterBlock = coop(await sync(A, sA, 'lounge', blockedRound, 0, null)).round;
      check(seat(blockedRound, B.cid) === 'blocked' && seat(blockedRound, B.cid, 'name') === ''
        && !afterBlock.roster.some(p => p.seat === 1), 'away: a block after lease expiry removes the blocker and forgets their name');
    }
    // Never protects anything deliberate or revoked.
    for (const [label, revoke, want] of [
      ['QUIT / Hide me / sign-out (leave)', async (R2) => leave(B, sB, R2), 'leave'],
      ['a silence', async () => psql(`INSERT INTO private.clubhouse_social_silences (community_id, until) VALUES ('${B.cid}', now() + interval '1 hour')`), 'silenced'],
      ['switching multiplayer off', async () => psql('UPDATE private.clubhouse_coop_switch SET enabled = false'), 'paused'],
      ['a hidden profile', async () => psql(`UPDATE public.community SET is_hidden = true WHERE id = '${B.cid}'`), 'hidden'],
      ['a live lease in another room', async () => psql(`UPDATE private.clubhouse_presence SET room = 'roof' WHERE session_id = '${sB}'`), 'idle'],
    ]) {
      reset(); psql(`UPDATE private.clubhouse_coop_switch SET enabled = true; UPDATE public.community SET is_hidden = false WHERE id = '${B.cid}'`);
      const R2 = await play('workshop');
      await away(B, sB, R2); await revoke(R2);
      await sync(A, sA, 'workshop', R2, null, null);
      check(seat(R2, B.cid) === want, `away: ${label} still steps the seat out at once (${want})`, seat(R2, B.cid));
    }
    psql(`DELETE FROM private.clubhouse_social_silences; UPDATE public.community SET is_hidden = false WHERE id = '${B.cid}'`);
    // A finished round: held for the hold too, then stepped out and forgotten.
    reset(); psql('UPDATE private.clubhouse_coop_switch SET enabled = true');
    R = await play('sandbox');
    for (const [m, s] of [[A, sA], [B, sB]]) { unthrottle(R); await act(m, s, R, 'ready'); }
    check(status(R) === 'done', 'away: (setup) the round is done');
    await away(B, sB, R); lapse(sB); await sync(A, sA, 'sandbox', R, null, null);
    check(seat(R, B.cid, 'left_at') === '', 'away: a finished round is held for the away member too');
    psql(`UPDATE private.clubhouse_coop_seats SET away_since = now() - interval '7 minutes' WHERE round_id = '${R}' AND community_id = '${B.cid}'`);
    psql('SELECT private.clubhouse_coop_cleanup()');
    check(seat(R, B.cid) === 'away' && seat(R, B.cid, 'name') === '', 'away: then stepped out and forgotten');
    check(psql(`SELECT count(*) FROM pg_proc p WHERE p.proname = 'clubhouse_coop_away_hold' AND has_function_privilege('authenticated', p.oid, 'EXECUTE')`) === '0', 'away: the hold constant is private');
    check((await rpc(null, 'clubhouse_coop_away', { p_session: sB, p_round: R })).status >= 400, 'away: visitors cannot call it');
    psql('UPDATE private.clubhouse_coop_switch SET enabled = false, pilot_only = true');
  }

  report.finished = new Date().toISOString(); report.failures = failures;
  if (process.env.REPORT) writeFileSync(process.env.REPORT, JSON.stringify(report, null, 2));
  console.log(`\n${report.checks.length - failures}/${report.checks.length} checks passed`);
  process.exit(failures ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
