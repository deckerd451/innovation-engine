#!/usr/bin/env node
// Clubhouse Guestbook (charlestonhacks.github.io clubhouse/guestbook.js) against the
// CharlestonHacks BBS's REAL bbs_messages schema, policies, privileges and helpers,
// on a THROWAWAY LOCAL SUPABASE STACK (real GoTrue and PostgREST).
//
// Needs API_URL, ANON_KEY, SERVICE_ROLE_KEY, DB_URL, SITE_DIR and @supabase/supabase-js.
// Loads ../clubhouse-workshop/stack-fixtures.sql then ./stack-fixtures.sql (schema only).
// Synthetic accounts only; refuses any address that is not this machine.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const HERE = import.meta.dirname;
const { API_URL, ANON_KEY, SERVICE_ROLE_KEY, DB_URL, SITE_DIR } = process.env;
for (const [k, v] of Object.entries({ API_URL, ANON_KEY, SERVICE_ROLE_KEY, DB_URL, SITE_DIR })) if (!v) throw new Error(`${k} is required`);
for (const u of [API_URL, DB_URL]) {
  const host = new URL(u.replace(/^postgres(ql)?:/, 'http:')).hostname;
  if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host)) throw new Error(`refusing non-local address ${host}`);
}
const { createGuestbookData, COOLDOWN_MS } = await import(pathToFileURL(path.join(SITE_DIR, 'clubhouse/guestbook.js')).href);

const report = { started: new Date().toISOString(), checks: [], known: [] };
let failures = 0;
function check(cond, label, detail = '') {
  report.checks.push({ label, ok: !!cond, detail: String(detail).slice(0, 400) });
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${label}${detail && !cond ? ` :: ${String(detail).slice(0, 400)}` : ''}`);
  if (!cond) failures += 1;
}
/** A pre-existing server behaviour the Guestbook does not change: recorded, not failed. */
function known(cond, label) { report.known.push({ label, observed: !!cond }); console.log(`KNOWN ${label}: ${cond ? 'observed' : 'not observed'}`); }
const psql = (sql) => execFileSync('psql', [DB_URL, '-X', '-At', '-q', '-v', 'ON_ERROR_STOP=1', '-c', sql], { encoding: 'utf8' }).trim();
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
for (const f of [path.join(HERE, '../clubhouse-workshop/stack-fixtures.sql'), path.join(HERE, 'stack-fixtures.sql')]) {
  execFileSync('psql', [DB_URL, '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-f', f], { stdio: ['ignore', 'pipe', 'inherit'] });
}
psql(`NOTIFY pgrst, 'reload schema'`);
await new Promise((r) => setTimeout(r, 1500));
check(Number(psql(`SELECT count(*) FROM pg_policy WHERE polrelid = 'public.bbs_messages'::regclass`)) === 3, 'production bbs_messages policies loaded (read, insert, admin delete)');

const admin = createClient(API_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
async function account(label, { profile = true, disabled = false, role = null } = {}) {
  const email = `guestbook-${label}-${randomUUID().slice(0, 8)}@example.test`;
  const password = randomUUID();
  const u = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (u.error) throw u.error;
  if (profile) psql(`INSERT INTO public.community (user_id, name, email, is_disabled, user_role, profile_completed) VALUES ('${u.data.user.id}', ${q('Synthetic ' + label)}, ${q(email)}, ${disabled}, ${role ? q(role) : 'NULL'}, true)`);
  const client = createClient(API_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const s = await client.auth.signInWithPassword({ email, password });
  if (s.error) throw s.error;
  return { label, name: 'Synthetic ' + label, userId: u.data.user.id, client };
}
const ada = await account('ada');
const grace = await account('grace');
const off = await account('off', { disabled: true });
const bare = await account('bare', { profile: false });
const boss = await account('boss', { role: 'Admin' });

// History as the BBS has it: early unsigned entries, a member's entry, and a project-channel message.
psql(`INSERT INTO public.bbs_messages (text, username, created_at) VALUES ('first!', 'SwiftHacker12', now() - interval '400 days')`);
psql(`INSERT INTO public.bbs_messages (text, username, user_id, created_at) VALUES ('hello from grace', ${q(grace.name)}, '${grace.userId}', now() - interval '2 days')`);
const pid = psql(`INSERT INTO public.projects (creator_id, title, description, status) SELECT id, 'Tide Alarm', 'Floods.', 'active' FROM public.community WHERE user_id = '${grace.userId}' RETURNING id`);
const chan = psql(`SELECT id FROM public.bbs_channels WHERE project_id = '${pid}'`);
psql(`INSERT INTO public.bbs_messages (text, username, user_id, channel_id) VALUES ('project-only note', ${q(grace.name)}, '${grace.userId}', '${chan}')`);

/* ---- reading */
{
  const anon = createClient(API_URL, ANON_KEY, { auth: { persistSession: false } });
  const v = await anon.from('bbs_messages').select('id');
  check(!v.error && v.data.length === 0, 'production RLS: visitors read no BBS history', JSON.stringify(v.error || v.data.length));
  check(await createGuestbookData({ getClient: async () => anon }).latest() === null, 'visitor: the Guestbook reads nothing');
  const p = await createGuestbookData({ getClient: async () => ada.client }).latest();
  const texts = p.entries.map((e) => e.text);
  check(JSON.stringify(texts) === JSON.stringify(['first!', 'hello from grace']), 'member: the general board, oldest first', texts);
  check(!texts.includes('project-only note'), 'project-channel messages are never shown in the Guestbook');
  check(p.entries[0].verified === false && p.entries[1].verified === true, 'early unsigned entries are marked unverified');
  check(await createGuestbookData({ getClient: async () => off.client }).latest() === null, 'a disabled member: the Guestbook reads nothing');
  check(await createGuestbookData({ getClient: async () => bare.client }).latest() === null, 'an account with no member profile: the Guestbook reads nothing');
  // Pre-existing server behaviour, unchanged by the Guestbook (open drafts #545 / #548 address it):
  const raw = await bare.client.from('bbs_messages').select('id, channel_id');
  known(!raw.error && raw.data.length === 3, 'any signed-in account, even with no member profile, can read all BBS history (including project-channel messages) directly from the API');
}

/* ---- signing: exactly the BBS page's insert */
{
  const d = createGuestbookData({ getClient: async () => ada.client });
  const r = await d.post('  Glad this lives in the Clubhouse now.  ', { userId: ada.userId, name: ada.name });
  check(r.ok && r.entry && r.entry.verified && r.entry.mine, 'member: signs the Guestbook', JSON.stringify(r));
  const row = psql(`SELECT user_id || '|' || username || '|' || text || '|' || coalesce(channel_id::text, 'general') FROM public.bbs_messages WHERE id = ${r.entry.id}`);
  check(row === `${ada.userId}|${ada.name}|Glad this lives in the Clubhouse now.|general`, 'stored as the BBS stores it: you, your active name, the general board', row);
  const again = await createGuestbookData({ getClient: async () => ada.client }).post('Glad this lives in the Clubhouse now.', { userId: ada.userId, name: ada.name });
  check(again.why === 'duplicate', 'the same words again within two minutes: not posted twice', JSON.stringify(again));
  check(psql(`SELECT count(*) FROM public.bbs_messages WHERE user_id = '${ada.userId}'`) === '1', 'one row');
  // The server's own rules, seen directly
  const forged = await ada.client.from('bbs_messages').insert({ user_id: ada.userId, username: grace.name, text: 'pretending' });
  check(!!forged.error, 'production refuses an entry under someone else\'s name', JSON.stringify(forged.error));
  const channel = await ada.client.from('bbs_messages').insert({ user_id: ada.userId, username: ada.name, text: 'into the project', channel_id: chan });
  check(!!forged.error && !!channel.error, 'production refuses choosing a channel (members may insert only text, user_id, username)', JSON.stringify(channel.error));
  const long = await ada.client.from('bbs_messages').insert({ user_id: ada.userId, username: ada.name, text: 'x'.repeat(501) });
  check(!!long.error, 'production refuses more than 500 characters', JSON.stringify(long.error));
  check((await createGuestbookData({ getClient: async () => off.client }).post('hi', { userId: off.userId, name: off.name })).why === 'signin', 'a disabled member cannot sign');
  const offRaw = await off.client.from('bbs_messages').insert({ user_id: off.userId, username: off.name, text: 'hi' });
  check(!!offRaw.error, 'production refuses a disabled member\'s entry', JSON.stringify(offRaw.error));
  check((await createGuestbookData({ getClient: async () => grace.client }).post('hi', { userId: ada.userId, name: ada.name })).why === 'account', 'never signs for a different account than the one that was asked');
}

/* ---- moderation stays where it was */
{
  const id = psql(`SELECT id FROM public.bbs_messages WHERE text = 'hello from grace'`);
  const del = await ada.client.from('bbs_messages').delete().eq('id', id).select('id');
  check((del.data || []).length === 0 && psql(`SELECT count(*) FROM public.bbs_messages WHERE id = ${id}`) === '1', 'members cannot delete entries (production: administrators only)');
  const upd = await ada.client.from('bbs_messages').update({ text: 'edited' }).eq('user_id', ada.userId).select('id');
  check(!!upd.error || (upd.data || []).length === 0, 'nobody edits entries through the API');
  const adel = await boss.client.from('bbs_messages').delete().eq('id', id).select('id');
  check((adel.data || []).length === 1, 'an administrator can still remove an entry (existing BBS moderation)');
}

/* ---- deterministic pagination on the real API: many entries at one instant, across page boundaries */
{
  psql(`INSERT INTO public.bbs_messages (text, username, created_at) SELECT 'same-instant ' || g, 'Burst', timestamptz '2026-03-03 03:03:03.123456+00' FROM generate_series(1, 120) g`);
  const d = createGuestbookData({ getClient: async () => ada.client });
  let p = await d.latest(); let seen = p.entries;
  while (p.more) { p = await d.older(seen[0]); seen = [...p.entries, ...seen]; }
  const ids = seen.map((e) => e.id);
  const all = psql(`SELECT count(*) FROM public.bbs_messages WHERE channel_id IS NULL`);
  check(ids.length === Number(all) && new Set(ids).size === ids.length, `every general-board entry exactly once through earlier pages (${ids.length} of ${all})`);
  const burst = seen.filter((e) => e.text.startsWith('same-instant'));
  check(burst.length === 120 && burst.every((e, i) => i === 0 || burst[i - 1].id < e.id), 'the 120 same-instant entries come once each, in id order');
  check(burst[0].ts.includes('.123456'), 'cursors keep the database\'s microseconds', burst[0].ts);
  // Refresh: an admin removes one on screen, one new entry arrives at the same instant.
  const gone = burst[60].id;
  await boss.client.from('bbs_messages').delete().eq('id', gone);
  psql(`INSERT INTO public.bbs_messages (text, username, created_at) VALUES ('same-instant late', 'Burst', timestamptz '2026-03-03 03:03:03.123456+00')`);
  const r = await d.span(burst[0]);
  const rids = r.entries.map((e) => e.id);
  check(r.complete && !rids.includes(gone) && r.entries.some((e) => e.text === 'same-instant late'), 'Refresh: the removed entry is gone, the same-instant newcomer is in');
}

/* ---- membership revoked mid-session */
{
  const d = createGuestbookData({ getClient: async () => grace.client });
  const p = await d.latest();
  psql(`UPDATE public.community SET is_disabled = true WHERE user_id = '${grace.userId}'`);
  check(await d.span(p.entries[0]) === null, 'revoked: Refresh reads nothing');
  check((await d.post('still here?', { userId: grace.userId, name: grace.name })).why === 'signin', 'revoked: the Guestbook does not post');
  const raw = await grace.client.from('bbs_messages').insert({ user_id: grace.userId, username: grace.name, text: 'still here?' });
  check(!!raw.error, 'revoked: production refuses the entry too', JSON.stringify(raw.error));
  psql(`UPDATE public.community SET is_disabled = false WHERE user_id = '${grace.userId}'`);
}

/* ---- the cooldown is the Guestbook's own, before the server */
{
  let t = Date.now();
  const d = createGuestbookData({ getClient: async () => grace.client, now: () => t });
  check((await d.post('one', { userId: grace.userId, name: grace.name })).ok, 'grace signs');
  t += COOLDOWN_MS - 1000;
  check((await d.post('two', { userId: grace.userId, name: grace.name })).why === 'slow_down', 'a second entry within 10 seconds waits');
}

/* ---- rehearsal ONLY, on this throwaway stack: the smallest server-side hardening (see
   docs/bbs-guestbook-hardening.md). Never applied to a project by this test. */
{
  const READ = `SELECT qual FROM pg_policies WHERE schemaname = 'public' AND tablename = 'bbs_messages' AND policyname = 'bbs_messages_member_read'`;
  check(psql(READ) === 'true', 'rehearsal baseline: the read policy is production\'s (USING true)');
  psql(`ALTER POLICY bbs_messages_member_read ON public.bbs_messages USING (channel_id IS NULL AND (SELECT private.current_active_community_id()) IS NOT NULL)`);
  const bareRead = await bare.client.from('bbs_messages').select('id');
  check(!bareRead.error && bareRead.data.length === 0, 'hardened: an account with no member profile reads nothing');
  const offRead = await off.client.from('bbs_messages').select('id');
  check(!offRead.error && offRead.data.length === 0, 'hardened: a disabled account reads nothing');
  const chanRead = await ada.client.from('bbs_messages').select('id').not('channel_id', 'is', null);
  check(!chanRead.error && chanRead.data.length === 0, 'hardened: nobody reads project-channel messages through the general read policy');
  const p = await createGuestbookData({ getClient: async () => ada.client }).latest();
  check(p && p.entries.length > 0, 'hardened: the Guestbook still reads for active members');
  const w = await createGuestbookData({ getClient: async () => ada.client, now: () => Date.now() + 3_600_000 }).post('after hardening', { userId: ada.userId, name: ada.name });
  check(w.ok, 'hardened: the Guestbook still posts for active members', JSON.stringify(w));
  const anonRead = await createClient(API_URL, ANON_KEY, { auth: { persistSession: false } }).from('bbs_messages').select('id');
  check(!anonRead.error && anonRead.data.length === 0, 'hardened: visitors still read nothing');
  psql(`ALTER POLICY bbs_messages_member_read ON public.bbs_messages USING (true)`);
  check(psql(READ) === 'true', 'rollback restores production\'s read policy exactly');
  const back = await bare.client.from('bbs_messages').select('id');
  check(!back.error && back.data.length > 0, 'after rollback, behaviour is as before (the known issue returns)');
}

report.clubhouseCommit = process.env.CLUBHOUSE_SHA || null;
console.log(`Clubhouse commit tested: ${report.clubhouseCommit}`);
report.finished = new Date().toISOString();
report.failures = failures;
if (process.env.REPORT) writeFileSync(process.env.REPORT, JSON.stringify(report, null, 2));
console.log(`\n${report.checks.length - failures}/${report.checks.length} checks passed`);
process.exit(failures ? 1 : 0);
