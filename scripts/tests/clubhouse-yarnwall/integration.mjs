#!/usr/bin/env node
// Clubhouse Yarn Wall (charlestonhacks.github.io clubhouse/yarnwall.js) against
// Innovation Engine's REAL connections, community and project tables, policies
// and triggers, on a THROWAWAY LOCAL SUPABASE STACK (real GoTrue and PostgREST).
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
const { loadReal, sharedProjects, STORAGE_PREFIX } = await import(pathToFileURL(path.join(SITE_DIR, 'clubhouse/yarnwall.js')).href);

const report = { started: new Date().toISOString(), checks: [] };
let failures = 0;
function check(cond, label, detail = '') {
  report.checks.push({ label, ok: !!cond, detail: String(detail).slice(0, 400) });
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${label}${detail && !cond ? ` :: ${String(detail).slice(0, 400)}` : ''}`);
  if (!cond) failures += 1;
}
const psql = (sql) => execFileSync('psql', [DB_URL, '-X', '-At', '-q', '-v', 'ON_ERROR_STOP=1', '-c', sql], { encoding: 'utf8' }).trim();
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
for (const f of [path.join(HERE, '../clubhouse-workshop/stack-fixtures.sql'), path.join(HERE, 'stack-fixtures.sql')]) {
  execFileSync('psql', [DB_URL, '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-f', f], { stdio: ['ignore', 'pipe', 'inherit'] });
}
psql(`NOTIFY pgrst, 'reload schema'`);
await new Promise((r) => setTimeout(r, 1500));
check(Number(psql(`SELECT count(*) FROM pg_policy WHERE polrelid = 'public.connections'::regclass`)) >= 5, 'production connections policies loaded');

const admin = createClient(API_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
async function member(label, { hidden = false, disabled = false, role = null, photo = null, photoVisible = false } = {}) {
  const email = `yarn-${label}-${randomUUID().slice(0, 8)}@example.test`;
  const password = randomUUID();
  const u = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (u.error) throw u.error;
  const cid = psql(`INSERT INTO public.community (user_id, name, email, is_hidden, is_disabled, user_role, image_url, photo_visible, profile_completed)
    VALUES ('${u.data.user.id}', ${q('Synthetic ' + label)}, ${q(email)}, ${hidden}, ${disabled}, ${role ? q(role) : 'NULL'}, ${photo ? q(photo) : 'NULL'}, ${photoVisible}, true) RETURNING id`);
  const client = createClient(API_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const s = await client.auth.signInWithPassword({ email, password });
  if (s.error) throw s.error;
  return { label, name: 'Synthetic ' + label, cid, client };
}
const ada = await member('ada');
const grace = await member('grace', { photo: STORAGE_PREFIX + 'avatars/grace.png', photoVisible: true });
const linus = await member('linus', { photo: STORAGE_PREFIX + 'avatars/linus.png', photoVisible: false });
const hidden = await member('hidden', { hidden: true });
const off = await member('off', { disabled: true });
const stranger = await member('stranger');
const boss = await member('boss', { role: 'Admin' });

// Seeded as the superuser (as if made in Innovation Engine).
const link = (a, b, status) => psql(`INSERT INTO public.connections (from_user_id, to_user_id, status) VALUES ('${a.cid}', '${b.cid}', '${status}') RETURNING id`);
link(ada, grace, 'accepted');
link(linus, ada, 'accepted');
link(ada, hidden, 'accepted');
link(ada, off, 'accepted');
link(ada, stranger, 'pending');
link(grace, linus, 'accepted');
link(boss, hidden, 'accepted');
link(boss, grace, 'accepted');

/* ---- what production lets a member read */
{
  const r = await ada.client.from('connections').select('from_user_id, to_user_id, status');
  check(!r.error && r.data.length === 5 && r.data.every((c) => c.from_user_id === ada.cid || c.to_user_id === ada.cid), 'production RLS: a member reads only connections they are part of', JSON.stringify(r.error || r.data.length));
  const anon = createClient(API_URL, ANON_KEY, { auth: { persistSession: false } });
  const v = await anon.from('connections').select('id');
  check(v.error || v.data.length === 0, 'production RLS: visitors read no connections', JSON.stringify(v));
  check(await loadReal(anon) === null, 'visitor: no real yarn');
}

/* ---- the wall */
{
  const r = await loadReal(ada.client);
  const names = r.people.map((p) => p.name);
  check(JSON.stringify(names) === JSON.stringify([grace.name, linus.name]), 'real yarn: accepted only, both directions, alphabetical', names);
  check(!names.includes(hidden.name) && !names.includes(off.name), 'real yarn: hidden and disabled people are never pinned');
  check(!names.includes(stranger.name), 'real yarn: a pending request is not yarn');
  check(r.people.find((p) => p.name === grace.name).photo === STORAGE_PREFIX + 'avatars/grace.png', 'portrait shown with photo consent');
  check(r.people.find((p) => p.name === linus.name).photo === null, 'no portrait without photo consent');
  check(r.people.every((p) => Object.keys(p).sort().join(',') === 'id,name,photo,since'), 'only id, name, portrait and date: no score, skills, bio or contact', JSON.stringify(Object.keys(r.people[0])));
}
{
  const r = await loadReal(boss.client);
  const names = r.people.map((p) => p.name);
  check(JSON.stringify(names) === JSON.stringify([grace.name]), 'an admin\'s wall still leaves out a hidden member (RLS would let an admin read them)', names);
}
check(await loadReal(off.client) === null, 'a disabled member gets no wall');

/* ---- projects together */
{
  const p = psql(`INSERT INTO public.projects (creator_id, title, description, status) VALUES ('${grace.cid}', 'Tide Alarm', 'Floods.', 'active') RETURNING id`);
  psql(`INSERT INTO public.project_members (project_id, user_id, role) VALUES ('${p}', '${ada.cid}', 'member')`);
  const other = psql(`INSERT INTO public.projects (creator_id, title, description, status) VALUES ('${grace.cid}', 'Porch Radio', 'Radio.', 'active') RETURNING id`);
  psql(`INSERT INTO public.project_members (project_id, user_id, role) VALUES ('${other}', '${ada.cid}', 'pending')`);
  const list = await sharedProjects(ada.client, ada.cid, grace.cid);
  check(JSON.stringify(list.map((x) => x.title)) === JSON.stringify(['Tide Alarm']), 'projects together: real team rows, pending excluded', JSON.stringify(list));
}

/* ---- an ended connection is gone on the next load (what the wall re-checks before acting) */
{
  psql(`DELETE FROM public.connections WHERE from_user_id = '${ada.cid}' AND to_user_id = '${grace.cid}'`);
  const r = await loadReal(ada.client);
  check(!r.people.some((p) => p.name === grace.name) && r.people.some((p) => p.name === linus.name), 'an ended connection disappears on the next load', r.people.map((p) => p.name));
  link(ada, grace, 'accepted');
}

/* ---- nothing was written */
check(psql(`SELECT count(*) FROM public.connections`) === '8', 'the wall never creates relationships');

report.clubhouseCommit = process.env.CLUBHOUSE_SHA || null;
console.log(`Clubhouse commit tested: ${report.clubhouseCommit}`);
report.finished = new Date().toISOString();
report.failures = failures;
if (process.env.REPORT) writeFileSync(process.env.REPORT, JSON.stringify(report, null, 2));
console.log(`\n${report.checks.length - failures}/${report.checks.length} checks passed`);
process.exit(failures ? 1 : 0);
