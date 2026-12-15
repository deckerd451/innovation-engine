#!/usr/bin/env node
// Clubhouse social (Phase 1): integration checks for
// supabase/sql/migrations/20261216_clubhouse_social.sql.
//
// Two drivers, same checks:
//   * stack (CI): a THROWAWAY LOCAL SUPABASE STACK through the real Auth
//     (GoTrue), Data API (PostgREST behind Kong) and pg_cron. Needs API_URL,
//     ANON_KEY, SERVICE_ROLE_KEY, DB_URL from `supabase status -o env`.
//     Run by .github/workflows/clubhouse-social-integration.yml.
//   * psql (local smoke): DRIVER=psql DB_URL=postgres://... against a scratch
//     Postgres with stand-ins for auth.uid()/auth.jwt()/auth.sessions; calls
//     the functions as role authenticated with the member's claims.
// Synthetic accounts only; refuses any address that is not this machine.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { writeFileSync } from 'node:fs';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const DRIVER = process.env.DRIVER || 'stack';
const DB = process.env.DB_URL;
if (!DB) throw new Error('DB_URL is required');
const API = DRIVER === 'stack' ? process.env.API_URL.replace(/\/$/, '') : null;
const ANON = process.env.ANON_KEY;
const SERVICE = process.env.SERVICE_ROLE_KEY;
for (const u of [API, DB].filter(Boolean)) {
  const host = new URL(u.replace(/^postgres(ql)?:/, 'http:')).hostname;
  if (!['127.0.0.1', 'localhost', '::1', '[::1]', ''].includes(host)) throw new Error(`refusing non-local address ${host}`);
}
const report = { started: new Date().toISOString(), driver: DRIVER, checks: [], timings: {} };
let failures = 0;
function check(cond, label, detail = '') {
  report.checks.push({ label, ok: !!cond, detail: String(detail).slice(0, 300) });
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${label}${detail && !cond ? ` :: ${String(detail).slice(0, 300)}` : ''}`);
  if (!cond) failures += 1;
}
function psql(sql) {
  return execFileSync('psql', [DB, '-X', '-At', '-q', '-v', 'ON_ERROR_STOP=1', '-c', sql], { encoding: 'utf8' }).trim();
}
function psqlFile(rel) {
  execFileSync('psql', [DB, '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-f', path.join(ROOT, rel)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}
function psqlRows(rel) {
  return execFileSync('psql', [DB, '-X', '-At', '-F', '|', '-v', 'ON_ERROR_STOP=1', '-f', path.join(ROOT, rel)], { encoding: 'utf8' })
    .trim().split('\n').filter(Boolean).map((l) => l.split('|'));
}
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

/* ---------------------------------------------------------------- drivers */
let seq = 0;
async function member(label, extra = {}) {
  const name = extra.name || `Synthetic ${label}`;
  if (DRIVER === 'psql') {
    const userId = psql(`INSERT INTO auth.users DEFAULT VALUES RETURNING id`);
    const sid = psql(`INSERT INTO auth.sessions (user_id) VALUES ('${userId}') RETURNING id`);
    const cid = psql(`INSERT INTO public.community (user_id, name, onboarding_completed, profile_completed, user_role) VALUES ('${userId}', ${q(name)}, true, true, ${extra.admin ? "'Admin'" : 'NULL'}) RETURNING id`);
    return { label, name, userId, cid, sid };
  }
  const email = `social-${label}-${randomUUID().slice(0, 8)}@example.test`;
  const password = randomUUID();
  const u = await http('POST', `${API}/auth/v1/admin/users`, { headers: { apikey: SERVICE, authorization: `Bearer ${SERVICE}` }, body: { email, password, email_confirm: true } });
  if (u.status >= 300) throw new Error(`create user ${u.status} ${u.text}`);
  const userId = u.json.id;
  const cid = psql(`INSERT INTO public.community (user_id, name, onboarding_completed, profile_completed, user_role) VALUES ('${userId}', ${q(name)}, true, true, ${extra.admin ? "'Admin'" : 'NULL'}) RETURNING id`);
  const t = await http('POST', `${API}/auth/v1/token?grant_type=password`, { headers: { apikey: ANON }, body: { email, password } });
  if (t.status !== 200) throw new Error(`sign in ${t.status} ${t.text}`);
  const sid = JSON.parse(Buffer.from(t.json.access_token.split('.')[1], 'base64url').toString()).session_id;
  return { label, name, userId, cid, sid, token: t.json.access_token };
}
async function http(method, url, { headers = {}, body } = {}) {
  const t0 = performance.now();
  const res = await fetch(url, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
  return { status: res.status, json, text, ms: performance.now() - t0, bytes: Buffer.byteLength(text) };
}
// Call an RPC as a member (or as an anonymous visitor when m is null).
async function rpc(m, fn, args = {}) {
  if (DRIVER === 'stack') {
    return http('POST', `${API}/rest/v1/rpc/${fn}`, { headers: { apikey: ANON, authorization: `Bearer ${m ? m.token : ANON}` }, body: args });
  }
  const lit = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'boolean' || typeof v === 'number' ? String(v) : q(v));
  const call = `SELECT public.${fn}(${Object.entries(args).map(([k, v]) => `${k} => ${lit(v)}`).join(', ')})`;
  const sql = m
    ? `SELECT set_config('t.uid', '${m.userId}', false), set_config('t.sid', '${m.sid}', false); SET ROLE authenticated; ${call};`
    : `SELECT set_config('t.uid', '', false); SET ROLE anon; ${call};`;
  try {
    const out = execFileSync('psql', [DB, '-X', '-At', '-q', '-v', 'ON_ERROR_STOP=1', '-c', sql], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim().split('\n').pop();
    let json = null; try { json = JSON.parse(out); } catch { /* scalar */ }
    return { status: 200, json, text: out, bytes: Buffer.byteLength(out) };
  } catch (e) {
    const msg = String(e.stderr || e.message);
    const status = /permission denied|42501|member profile|Admins only/.test(msg) ? 403 : /22023|Invalid/.test(msg) ? 400 : 500;
    return { status, json: null, text: msg };
  }
}
const sync = (m, session, room, after = null) => rpc(m, 'clubhouse_social_sync', { p_session: session, p_room: room, p_known: null, p_after: after });
const send = (m, session, kind, text = null, target = null) => rpc(m, 'clubhouse_social_send', { p_session: session, p_kind: kind, p_text: text, p_target: target });
const msgs = (r) => (r.json && r.json.social && r.json.social.messages) || [];
const reason = (r) => r.json && r.json.reason;
const age = (id, secs) => psql(`UPDATE private.clubhouse_social_messages SET created_at = created_at - interval '${secs} seconds' WHERE ${id === 'all' ? 'true' : `id = ${id}`}`);
const reset = () => psql('DELETE FROM private.clubhouse_social_messages; DELETE FROM private.clubhouse_social_reports; DELETE FROM private.clubhouse_social_blocks; DELETE FROM private.clubhouse_social_silences; DELETE FROM private.clubhouse_social_retracted');

/* ---------------------------------------------------------------- checks */
async function main() {
  if (DRIVER === 'stack') {
    psqlFile('scripts/tests/clubhouse-presence/stack-fixtures.sql');
    psqlFile('scripts/tests/clubhouse-social/stack-fixtures.sql');
    psqlFile('supabase/sql/migrations/20261215_clubhouse_presence_registry.sql');
    psqlFile('supabase/sql/migrations/20261215b_clubhouse_presence_cleanup_job.sql');
    const pre = psqlRows('supabase/sql/diagnostics/clubhouse_social_precheck.sql');
    check(pre.length > 0 && pre.every((r) => r[1] === 't'), 'operator pre-check passes on the stack', JSON.stringify(pre.filter((r) => r[1] !== 't')));
    psqlFile('supabase/sql/migrations/20261216_clubhouse_social.sql');
    psqlFile('supabase/sql/migrations/20261216_clubhouse_social.sql');
    const ver = psqlRows('supabase/sql/diagnostics/clubhouse_social_verify.sql');
    check(ver.length > 0 && ver.every((r) => r[1] === 't'), 'operator verification passes on the stack', JSON.stringify(ver.filter((r) => r[1] !== 't')));
    report.fingerprint = (ver.find((r) => r[0].startsWith('function fingerprint')) || [])[2];
    console.log(`function fingerprint ${report.fingerprint}`);
  }
  check(psql(`SELECT count(*) FROM cron.job WHERE jobname = 'clubhouse-social-cleanup'`) === '1', 'migration applies (twice), one cleanup job');
  check(psql(`SELECT enabled::text || reports_enabled::text FROM private.clubhouse_social_switch`) === 'falsefalse', 'social and reports start switched OFF');
  reset();

  const A = await member('ada', { name: 'Ada Lovelace' });
  const B = await member('ben', { name: 'Ben Franklin' });
  const B2 = await member('bea', { name: 'Bea Arthur' });
  const C = await member('cy', { name: 'Cy Twombly' });
  const ADM = await member('admin', { name: 'Admin Person', admin: true });
  const sA = randomUUID(); const sB = randomUUID(); const sB2 = randomUUID(); const sC = randomUUID(); const sAdm = randomUUID();

  // 0. Switched off: presence still works, social is quiet.
  const off = await sync(A, sA, 'lounge');
  check(off.status === 200 && off.json.ok === true && off.json.social.on === false, 'switch off: presence answer unchanged, social off', off.text);
  check(reason(await send(A, sA, 'say', 'hi')) === 'social_off', 'switch off: sending refused');
  psql('UPDATE private.clubhouse_social_switch SET enabled = true');

  // 1. Visitors and the Data API.
  const visitor = await rpc(null, 'clubhouse_social_send', { p_session: sA, p_kind: 'say', p_text: 'hi', p_target: null });
  check(visitor.status >= 400, 'visitor cannot send', visitor.status);
  const vsync = await rpc(null, 'clubhouse_social_sync', { p_session: sA, p_room: 'lounge', p_known: null, p_after: null });
  check(vsync.status >= 400, 'visitor cannot sync', vsync.status);
  if (DRIVER === 'stack') {
    for (const t of ['clubhouse_social_messages', 'clubhouse_social_blocks', 'clubhouse_social_reports']) {
      const d = await http('GET', `${API}/rest/v1/${t}?select=*`, { headers: { apikey: ANON, authorization: `Bearer ${A.token}` } });
      check(d.status >= 400, `${t} is not reachable through the Data API`, d.status);
    }
  }
  const direct = rpcPriv('clubhouse_social_clean');
  check(direct, 'private helpers are not callable by members');

  // 2. Only visible members: no presence row -> not_visible.
  check(reason(await send(B, sB, 'say', 'hello?')) === 'not_visible', 'a member who is not visible cannot send');

  // 3. Same room only; nothing from before you arrived.
  await sync(A, sA, 'lounge'); await sync(C, sC, 'roof');
  const early = await send(A, sA, 'say', 'before Ben arrives');
  check(early.json?.ok === true, 'visible member can SAY', early.text);
  await sync(B, sB, 'lounge');
  const s1 = await send(A, sA, 'say', 'Hello Ben');
  const bGot = await sync(B, sB, 'lounge');
  check(msgs(bGot).length === 1 && msgs(bGot)[0].text === 'Hello Ben' && msgs(bGot)[0].name === 'Ada Lovelace' && msgs(bGot)[0].you === false,
    'B in the same room receives A\'s message, with A\'s profile name', bGot.text);
  check(!bGot.text.includes('before Ben arrives'), 'nothing said before B entered is returned');
  check(!bGot.text.includes(A.cid) && !bGot.text.includes(A.userId), 'no community or user ids in the response');
  check(msgs(await sync(C, sC, 'roof')).length === 0, 'a member in another room receives nothing');
  const aOwn = await sync(A, sA, 'lounge');
  check(msgs(aOwn).some((m) => m.id === s1.json.id && m.you === true), 'the sender gets their own message back, flagged as theirs');
  const cursor = bGot.json.social.cursor;
  check(msgs(await sync(B, sB, 'lounge', cursor)).length === 0, 'cursor: nothing repeated');
  // C walks in afterwards: still nothing old.
  check(msgs(await sync(C, sC, 'lounge')).length === 0, 'walking in later reveals nothing said before');
  await sync(C, sC, 'roof');

  // 4. Moving tabs: a tab not shown cannot post.
  const sA2 = randomUUID();
  await sync(A, sA2, 'workshop');
  check(reason(await send(A, sA, 'say', 'from the old tab')) === 'shown_elsewhere', 'a tab that is not the one shown cannot post');
  check(msgs(await sync(B, sB, 'lounge', cursor)).length === 0, 'and A, now shown in the workshop, sends nothing to the lounge');
  await sync(A, sA, 'lobby'); await sync(A, sA, 'lounge'); // the first tab moves again, so it is the one shown
  check(!reason(await send(A, sA, 'say', 'back in the lounge')), 'after moving again, the first tab can post');
  await rpc(A, 'clubhouse_presence_leave', { p_session: sA2 });

  // 5. Text cleaning and limits.
  const dirty = await send(A, sA, 'say', `  hi\u202ethere\u200b ◇Maya◇ says ●x\n<script>  `);
  const dm = msgs(await sync(B, sB, 'lounge', cursor)).find((m) => m.id === dirty.json?.id);
  check(dm && dm.text === 'hithere Maya says x <script>', 'text is cleaned: bidi, zero-width, ◇, ●, newlines removed', JSON.stringify(dm));
  check(reason(await send(A, sA, 'say', 'x'.repeat(281))) === 'invalid_text', 'over 280 characters refused');
  check(reason(await send(A, sA, 'say', ` \u200b◇ `)) === 'invalid_text', 'nothing left after cleaning: refused');
  check((await send(A, sA, 'say', null)).json?.reason === 'invalid_text', 'empty SAY refused');
  check((await send(A, sA, 'wave', 'hi', null)).status === 400, 'WAVE with text is an invalid request');
  check((await send(A, sA, 'shout', 'hi')).status === 400, 'unknown kind is an invalid request');
  check(rpcHasNoNameParam(), 'no parameter accepts a display name from the browser');

  // 6. Rate limits and duplicates.
  reset(); await sync(A, sA, 'lounge');
  const burst = [];
  for (let i = 0; i < 6; i++) burst.push(reason(await send(A, sA, 'say', `line ${i}`)) || 'ok');
  check(burst.slice(0, 5).every((x) => x === 'ok') && burst[5] === 'slow_down', '5 SAYs per 15 s, then slow down', burst.join());
  age('all', 20);
  check(reason(await send(A, sA, 'say', 'line 0')) === 'duplicate', 'the same text within 60 s is refused');
  check(!reason(await send(A, sA, 'say', 'line 99')), 'new text after 15 s is fine');
  reset(); await sync(A, sA, 'lounge');
  for (let i = 0; i < 40; i++) { psql(`INSERT INTO private.clubhouse_social_messages (room, sender, sender_name, kind, text, created_at) VALUES ('lounge', '${A.cid}', 'Ada Lovelace', 'say', 'old ${i}', now() - interval '2 minutes')`); }
  check(reason(await send(A, sA, 'say', 'one more')) === 'slow_down', '40 SAYs per 5 minutes');
  reset();
  for (let i = 0; i < 60; i++) psql(`INSERT INTO private.clubhouse_social_messages (room, sender, sender_name, kind, text) VALUES ('lounge', '${C.cid}', 'x', 'say', 'flood ${i}')`);
  await sync(A, sA, 'lounge');
  check(reason(await send(A, sA, 'say', 'can anyone hear me')) === 'room_busy', '60 messages a minute per room');
  reset();

  // 7. WAVE and WAVE TO.
  await sync(A, sA, 'lounge'); await sync(B, sB, 'lounge'); await sync(B2, sB2, 'lounge');
  const cur = (await sync(B, sB, 'lounge')).json.social.cursor;
  check(!reason(await send(A, sA, 'wave')), 'WAVE to the room');
  const w = await send(A, sA, 'wave', null, 'ben franklin');
  check(w.json?.ok === true, 'WAVE TO by full name (any case)', w.text);
  check(reason(await send(A, sA, 'wave', null, 'b')) === 'ambiguous', 'WAVE TO an ambiguous start of a name');
  check(!reason(await send(A, sA, 'wave', null, 'Bea')), 'WAVE TO a unique start of a name');
  check(reason(await send(A, sA, 'wave', null, 'Cy Twombly')) === 'not_here', 'WAVE TO someone in another room: not here');
  check(reason(await send(A, sA, 'wave', null, 'Nobody At All')) === 'not_here', 'WAVE TO an unknown name: not here (same answer)');
  check(reason(await send(A, sA, 'wave', null, 'Ada Lovelace')) === 'not_here', 'you cannot wave to yourself');
  check(reason(await send(A, sA, 'wave', null, 'Ben Franklin')) === 'slow_down', 'the same person at most once per 30 s');
  const bw = msgs(await sync(B, sB, 'lounge', cur));
  check(bw.some((m) => m.kind === 'wave' && m.to === null) && bw.some((m) => m.kind === 'wave' && m.to === 'Ben Franklin' && m.to_you === true),
    'B sees the room wave and the wave to him, flagged as to you', JSON.stringify(bw));
  const b2w = msgs(await sync(B2, sB2, 'lounge', cur)).find((m) => m.to === 'Ben Franklin');
  check(b2w && b2w.to_you === false, 'others see the wave to B, not flagged as theirs');
  reset();

  // 8. Receipts, blocks.
  await sync(A, sA, 'lounge'); await sync(B, sB, 'lounge'); await sync(C, sC, 'roof');
  const m1 = (await send(A, sA, 'say', 'something rude')).json.id;
  const got = msgs(await sync(B, sB, 'lounge')).find((m) => m.id === m1);
  check(/^[0-9a-f]{32}$/.test(got?.r || ''), 'each delivered message carries a receipt');
  check(reason(await rpc(C, 'clubhouse_social_block', { p_message: m1, p_receipt: got.r, p_name: null })) === 'not_found', 'someone else\'s receipt does not work');
  check(reason(await rpc(B, 'clubhouse_social_block', { p_message: m1, p_receipt: '0'.repeat(32), p_name: null })) === 'not_found', 'a forged receipt does not work');
  check(reason(await rpc(B, 'clubhouse_social_report', { p_message: m1, p_receipt: got.r, p_reason: 'harassment', p_note: null, p_block: false })) === 'reports_off', 'reports are off until the policy switch is on');
  const blk = await rpc(B, 'clubhouse_social_block', { p_message: m1, p_receipt: got.r, p_name: null });
  check(blk.json?.ok === true && blk.json.name === 'Ada Lovelace', 'B blocks A from A\'s message', blk.text);
  const after = (await sync(B, sB, 'lounge')).json.social.cursor;
  await send(A, sA, 'say', 'are you there');
  check(msgs(await sync(B, sB, 'lounge', after)).length === 0, 'blocked: B no longer receives A');
  const aAfter = (await sync(A, sA, 'lounge')).json.social.cursor;
  await send(B, sB, 'say', 'talking to the room');
  check(msgs(await sync(A, sA, 'lounge', aAfter)).length === 0, 'blocked: A no longer receives B either');
  check(reason(await send(A, sA, 'wave', null, 'Ben')) === 'not_here', 'blocked: A cannot wave to B (same answer as absent)');
  const list = await rpc(B, 'clubhouse_social_blocks');
  check(Array.isArray(list.json) && list.json.length === 1 && list.json[0].name === 'Ada Lovelace', 'B can list his blocks', list.text);
  check((await rpc(A, 'clubhouse_social_blocks')).json.length === 0, 'A cannot see that she was blocked');
  check((await rpc(A, 'clubhouse_social_unblock', { p_handle: list.json[0].handle })).json?.ok === false, 'nobody else can remove B\'s block');
  check((await rpc(B, 'clubhouse_social_unblock', { p_handle: list.json[0].handle })).json?.ok === true, 'B can unblock');
  check((await rpc(B, 'clubhouse_social_block', { p_message: null, p_receipt: null, p_name: 'Ada' })).json?.ok === true, 'block by name in the same room');
  check(reason(await rpc(B, 'clubhouse_social_block', { p_message: null, p_receipt: null, p_name: 'Cy Twombly' })) === 'not_here', 'cannot block by name someone who is not here');
  reset();

  // 9. Reports and admin actions.
  psql('UPDATE private.clubhouse_social_switch SET reports_enabled = true');
  await sync(A, sA, 'lounge'); await sync(B, sB, 'lounge'); await sync(ADM, sAdm, 'roof');
  const bad = (await send(A, sA, 'say', 'buy cheap things')).json.id;
  const seen = msgs(await sync(B, sB, 'lounge')).find((m) => m.id === bad);
  const aSeen = msgs(await sync(A, sA, 'lounge')).find((m) => m.id === bad);
  check(reason(await rpc(A, 'clubhouse_social_report', { p_message: bad, p_receipt: aSeen.r, p_reason: 'spam', p_note: null, p_block: false })) === 'not_found', 'you cannot report your own message');
  check((await rpc(B, 'clubhouse_social_report', { p_message: bad, p_receipt: seen.r, p_reason: 'nonsense', p_note: null, p_block: false })).status === 400, 'unknown report reason is invalid');
  const rep = await rpc(B, 'clubhouse_social_report', { p_message: bad, p_receipt: seen.r, p_reason: 'spam', p_note: `see\u202e this`, p_block: false });
  check(rep.json?.ok === true, 'B reports A\'s message', rep.text);
  check((await rpc(B, 'clubhouse_social_report', { p_message: bad, p_receipt: seen.r, p_reason: 'spam', p_note: null, p_block: false })).json?.ok === true
    && psql('SELECT count(*) FROM private.clubhouse_social_reports') === '1', 'reporting twice keeps one report');
  check(psql(`SELECT text || '|' || sender_name || '|' || note FROM private.clubhouse_social_reports`) === 'buy cheap things|Ada Lovelace|see this', 'the report keeps that one message, cleaned');
  check((await rpc(B, 'clubhouse_social_mod_reports', { p_status: 'open' })).status >= 400, 'members cannot read reports');
  check((await rpc(A, 'clubhouse_social_mod_reports', { p_status: 'open' })).status >= 400, 'the reported member cannot read reports');
  check((await rpc(B, 'clubhouse_social_moderation')).json?.moderator === false && !(await rpc(B, 'clubhouse_social_moderation')).text.includes('open'), 'members learn only that they are not moderators');
  check((await rpc(ADM, 'clubhouse_social_mod_reports', { p_status: 'open' })).status >= 400, 'an admin who is not a designated moderator cannot read reports');
  check((await rpc(ADM, 'clubhouse_social_moderation')).json?.moderator === false, 'nor see the moderation status');
  psql(`INSERT INTO private.clubhouse_social_moderators (community_id) VALUES ('${B.cid}')`);
  check((await rpc(B, 'clubhouse_social_mod_reports', { p_status: 'open' })).status >= 400, 'a designated member who is not an admin cannot moderate');
  psql(`DELETE FROM private.clubhouse_social_moderators WHERE community_id = '${B.cid}'`);
  psql(`INSERT INTO private.clubhouse_social_moderators (community_id) VALUES ('${ADM.cid}')`);
  const status = await rpc(ADM, 'clubhouse_social_moderation');
  check(status.json?.moderator === true && status.json.open === 1 && status.json.reports_enabled === true && status.json.moderators.includes('Admin Person'), 'a designated moderator sees the status', status.text);
  const open = await rpc(ADM, 'clubhouse_social_mod_reports', { p_status: 'open' });
  check(Array.isArray(open.json) && open.json.length === 1 && open.json[0].text === 'buy cheap things' && open.json[0].reporter === 'Ben Franklin' && open.json[0].still_live === true, 'the moderator sees the report and its content', open.text);
  check(Math.abs(new Date(open.json[0].delete_after) - new Date(open.json[0].reported_at) - 90 * 86400000) <= 3600000, 'an open report shows its 90-day deletion date');
  check((await rpc(ADM, 'clubhouse_social_mod_act', { p_report: open.json[0].id, p_action: 'lift', p_note: null })).status === 400, 'unknown moderation action is invalid');
  const cC = (await sync(B, sB, 'lounge')).json.social.cursor;
  check((await rpc(ADM, 'clubhouse_social_mod_act', { p_report: open.json[0].id, p_action: 'silence_1d', p_note: 'first warning' })).json?.ok === true, 'the moderator silences the sender for a day');
  check(reason(await rpc(ADM, 'clubhouse_social_mod_act', { p_report: open.json[0].id, p_action: 'dismiss', p_note: null })) === 'already_resolved', 'a resolved report cannot be acted on twice');
  const recent = await rpc(ADM, 'clubhouse_social_mod_reports', { p_status: 'recent' });
  check(recent.json?.[0]?.resolved_by === 'Admin Person' && recent.json[0].resolution_note === 'first warning' && recent.json[0].action === 'silence_1d'
    && Math.abs(new Date(recent.json[0].delete_after) - new Date(recent.json[0].resolved_at) - 30 * 86400000) <= 3600000, 'recently resolved: who, what, note, and the 30-day deletion date', recent.text);
  check((await rpc(ADM, 'clubhouse_social_moderation')).json.silences.some((x) => x.name === 'Ada Lovelace'), 'the silence is listed for moderators');
  check((await sync(B, sB, 'lounge', cC)).json.social.removed.includes(bad), 'the removed message is taken off open screens');
  check(reason(await send(A, sA, 'say', 'hello again')) === 'silenced', 'a silenced member cannot send');
  check((await sync(A, sA, 'lounge')).json.social.on === true, 'a silenced member still receives');
  check(psql(`SELECT status || ':' || action FROM private.clubhouse_social_reports`) === 'actioned:silence_1d', 'the report is resolved');
  check((await rpc(B, 'clubhouse_social_mod_lift', { p_member: A.cid })).status >= 400, 'members cannot lift silences');
  check((await rpc(ADM, 'clubhouse_social_mod_lift', { p_member: A.cid })).json?.ok === true && !reason(await send(A, sA, 'say', 'hello again')), 'lifting the silence restores sending');
  // Two members report the same message: removing it resolves both.
  await sync(C, sC, 'lounge');
  const twice = (await send(A, sA, 'say', 'reported twice')).json.id;
  for (const [mm, ss] of [[B, sB], [C, sC]]) {
    const got2 = msgs(await sync(mm, ss, 'lounge')).find((x) => x.id === twice);
    await rpc(mm, 'clubhouse_social_report', { p_message: twice, p_receipt: got2.r, p_reason: 'harassment', p_note: null, p_block: false });
  }
  const two = (await rpc(ADM, 'clubhouse_social_mod_reports', { p_status: 'open' })).json.filter((x) => x.text === 'reported twice');
  check(two.length === 2, 'two reports of one message are both listed');
  await rpc(ADM, 'clubhouse_social_mod_act', { p_report: two[0].id, p_action: 'remove', p_note: null });
  check((await rpc(ADM, 'clubhouse_social_mod_reports', { p_status: 'open' })).json.filter((x) => x.text === 'reported twice').length === 0, 'removing the message resolves every report of it');
  psql(`UPDATE public.community SET user_role = NULL WHERE id = '${ADM.cid}'`);
  check((await rpc(ADM, 'clubhouse_social_mod_reports', { p_status: 'open' })).status >= 400, 'losing the admin role ends moderation access at once');
  psql(`UPDATE public.community SET user_role = 'Admin' WHERE id = '${ADM.cid}'`);
  for (let i = 0; i < 10; i++) psql(`INSERT INTO private.clubhouse_social_reports (message_id, reporter, sender, sender_name, room, kind, text, sent_at, reason) VALUES (${1000 + i}, '${B.cid}', '${A.cid}', 'x', 'lounge', 'say', 'x', now(), 'spam')`);
  const more = (await send(A, sA, 'say', 'one more thing')).json.id;
  const mm = msgs(await sync(B, sB, 'lounge')).find((m) => m.id === more);
  const lim = await rpc(B, 'clubhouse_social_report', { p_message: more, p_receipt: mm.r, p_reason: 'spam', p_note: null, p_block: true });
  check(reason(lim) === 'slow_down' && lim.json.blocked === true && psql(`SELECT count(*) FROM private.clubhouse_social_blocks WHERE blocker = '${B.cid}'`) === '1', '10 reports a day; report-and-block still blocks');
  reset();

  // 9b. Operator scripts: talk and reports can't be turned on before moderation works; pause is independent of presence.
  psql('UPDATE private.clubhouse_social_switch SET enabled = false, reports_enabled = false; DELETE FROM private.clubhouse_social_moderators');
  const opsFails = (rel) => { try { psqlFile(rel); return false; } catch { return true; } };
  check(opsFails('supabase/sql/ops/clubhouse_social_resume.sql'), 'resume refuses while reports are off');
  check(opsFails('supabase/sql/ops/clubhouse_social_reports_on.sql'), 'reports can\'t be turned on without a designated moderator');
  psql(`INSERT INTO private.clubhouse_social_moderators (community_id) VALUES ('${ADM.cid}')`);
  check(!opsFails('supabase/sql/ops/clubhouse_social_reports_on.sql') && !opsFails('supabase/sql/ops/clubhouse_social_resume.sql')
    && psql('SELECT enabled::text || reports_enabled::text FROM private.clubhouse_social_switch') === 'truetrue', 'with a moderator: reports on, then talk on');
  await sync(A, sA, 'lounge'); await sync(B, sB, 'lounge');
  await send(A, sA, 'say', 'mid-conversation');
  psqlFile('supabase/sql/ops/clubhouse_social_pause.sql');
  const paused = await sync(B, sB, 'lounge');
  check(paused.json?.ok === true && paused.json.people?.length >= 2 && paused.json.social.on === false, 'pausing talk leaves presence working', paused.text);
  check(reason(await send(A, sA, 'say', 'still there?')) === 'social_off' && psql('SELECT count(*) FROM private.clubhouse_social_messages') === '0', 'paused: sending refused, messages in transit deleted');
  check(!opsFails('supabase/sql/ops/clubhouse_social_resume.sql') && !reason(await send(A, sA, 'say', 'back again')), 'resume brings talk back');
  psql(`UPDATE private.clubhouse_presence_switch SET enabled = false`);
  check((await sync(B, sB, 'lounge')).json?.reason === 'paused' && reason(await send(A, sA, 'say', 'x')) === 'paused', 'the presence switch pauses both');
  psql(`UPDATE private.clubhouse_presence_switch SET enabled = true`);
  reset();

  // 10. Eligibility changes take effect at once.
  await sync(A, sA, 'lounge');
  psql(`UPDATE public.community SET is_hidden = true WHERE id = '${A.cid}'`);
  check(reason(await send(A, sA, 'say', 'hidden?')) === 'profile_hidden', 'hiding the profile stops sending');
  psql(`UPDATE public.community SET is_hidden = false, is_disabled = true WHERE id = '${A.cid}'`);
  check((await send(A, sA, 'say', 'disabled?')).status >= 400, 'a disabled member is refused');
  psql(`UPDATE public.community SET is_disabled = false WHERE id = '${A.cid}'`);
  if (DRIVER === 'psql') {
    psql(`UPDATE auth.sessions SET not_after = now() - interval '1 second' WHERE id = '${A.sid}'`);
    check((await send(A, sA, 'say', 'signed out?')).status >= 400, 'an ended Auth session is refused');
    psql(`UPDATE auth.sessions SET not_after = NULL WHERE id = '${A.sid}'`);
  } else {
    await http('POST', `${API}/auth/v1/logout?scope=local`, { headers: { apikey: ANON, authorization: `Bearer ${A.token}` } });
    check((await send(A, sA, 'say', 'signed out?')).status >= 400, 'after sign-out the still-unexpired token is refused');
  }
  psql('UPDATE private.clubhouse_presence_switch SET enabled = false');
  check(reason(await send(B, sB, 'say', 'paused?')) === 'paused', 'the presence switch pauses social too');
  psql('UPDATE private.clubhouse_presence_switch SET enabled = true');

  // 11. Retention and limits.
  await sync(B, sB, 'lounge'); await sync(B2, sB2, 'lounge');
  const keep = (await send(B, sB, 'say', 'old news')).json.id;
  age(keep, 150);
  check(!msgs(await sync(B2, sB2, 'lounge')).some((m) => m.id === keep), 'messages older than 2 minutes are not delivered');
  age(keep, 600);
  check(Number(psql('SELECT private.clubhouse_social_cleanup()')) >= 1 && psql(`SELECT count(*) FROM private.clubhouse_social_messages WHERE id = ${keep}`) === '0', 'cleanup deletes messages after 10 minutes');
  psql(`INSERT INTO private.clubhouse_social_reports (message_id, reporter, sender, sender_name, room, kind, text, sent_at, reason, created_at) VALUES (1, '${B.cid}', '${A.cid}', 'x', 'lounge', 'say', 'x', now(), 'spam', now() - interval '91 days'), (2, '${B.cid}', '${A.cid}', 'x', 'lounge', 'say', 'x', now(), 'spam', now() - interval '40 days')`);
  psql(`UPDATE private.clubhouse_social_reports SET status = 'dismissed', resolved_at = now() - interval '31 days' WHERE message_id = 2`);
  psql('SELECT private.clubhouse_social_cleanup()');
  check(psql('SELECT count(*) FROM private.clubhouse_social_reports') === '0', 'reports are deleted 30 days after resolution and after 90 days at most');
  check(psql(`SELECT relpersistence FROM pg_class WHERE oid = 'private.clubhouse_social_messages'::regclass`) === 'u', 'messages are in an UNLOGGED table');
  for (let i = 0; i < 40; i++) psql(`INSERT INTO private.clubhouse_social_messages (room, sender, sender_name, kind, text) VALUES ('lounge', '${A.cid}', 'Ada Lovelace', 'say', 'page ${i}')`);
  const page1 = await sync(B2, sB2, 'lounge', 0);
  const page2 = await sync(B2, sB2, 'lounge', page1.json.social.cursor);
  check(msgs(page1).length === 30 && msgs(page2).length === 10 && page1.json.social.active === true, 'at most 30 per answer; the cursor pages the rest');
  check(page1.bytes < 12000, `30 messages fit in ${page1.bytes} bytes`);
  reset();
  const quiet = await sync(B2, sB2, 'lounge', 0);
  report.timings.quietSocialBytes = quiet.bytes;
  check(quiet.json.social.active === false && quiet.bytes < 600, `quiet answer stays small (${quiet.bytes} bytes)`);
  if (DRIVER === 'stack') {
    let worst = 0; for (let i = 0; i < 30; i++) worst = Math.max(worst, (await sync(B2, sB2, 'lounge', 0)).ms);
    report.timings.syncWorstMs = Math.round(worst);
  }

  // 12. The scheduled job deletes expired data on its own (real pg_cron on the stack).
  if (DRIVER === 'stack') {
    psql(`INSERT INTO private.clubhouse_social_messages (room, sender, sender_name, kind, text, created_at) VALUES ('lounge', '${A.cid}', 'x', 'say', 'expired', now() - interval '11 minutes')`);
    psql(`INSERT INTO private.clubhouse_social_reports (message_id, reporter, sender, sender_name, room, kind, text, sent_at, reason, created_at, status, resolved_at)
          VALUES (9001, '${B.cid}', '${A.cid}', 'x', 'lounge', 'say', 'x', now(), 'spam', now() - interval '91 days', 'open', NULL),
                 (9002, '${B.cid}', '${A.cid}', 'x', 'lounge', 'say', 'x', now(), 'spam', now() - interval '35 days', 'dismissed', now() - interval '31 days'),
                 (9003, '${B.cid}', '${A.cid}', 'x', 'lounge', 'say', 'x', now(), 'spam', now() - interval '35 days', 'dismissed', now() - interval '29 days')`);
    let left = '';
    for (let i = 0; i < 16; i++) { await new Promise((r) => setTimeout(r, 5000)); left = psql(`SELECT (SELECT count(*) FROM private.clubhouse_social_messages WHERE text = 'expired') || ',' || (SELECT string_agg(message_id::text, ',' ORDER BY message_id) FROM private.clubhouse_social_reports WHERE message_id > 9000)`); if (left === '0,9003') break; }
    check(left === '0,9003', `the cleanup job removes expired messages and reports by itself, keeping the one still in retention (${left})`);
    check(psql(`SELECT count(*) FROM cron.job_run_details d JOIN cron.job j USING (jobid) WHERE j.jobname = 'clubhouse-social-cleanup' AND d.status = 'succeeded'`) !== '0', 'the job ran and succeeded');
  }

  psql('UPDATE private.clubhouse_social_switch SET enabled = false, reports_enabled = false');
  writeFileSync(process.env.REPORT || 'clubhouse-social-report.json', JSON.stringify(report, null, 2));
  console.log(`\n${failures} failure(s), ${report.checks.length} checks`);
  process.exit(failures ? 1 : 0);
}

// Private helpers must not be executable by members.
function rpcPriv(fn) {
  return psql(`SELECT has_function_privilege('authenticated', 'private.${fn}(text)', 'EXECUTE')`) === 'f'
    && psql(`SELECT bool_and(NOT has_table_privilege('authenticated', c.oid, 'SELECT')) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'private' AND c.relname LIKE 'clubhouse_social%' AND c.relkind = 'r'`) === 't';
}
function rpcHasNoNameParam() {
  return psql(`SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname LIKE 'clubhouse_social%' AND array_to_string(p.proargnames, ',') ~ 'p_(sender|name_as|display|user|cid)'`) === '0';
}

main().catch((e) => { console.error(e); process.exit(1); });
