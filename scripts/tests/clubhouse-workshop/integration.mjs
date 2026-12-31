#!/usr/bin/env node
// Clubhouse Workshop (charlestonhacks.github.io clubhouse/workshop.js) against
// Innovation Engine's REAL schema, policies and triggers, on a THROWAWAY LOCAL
// SUPABASE STACK through the real Auth (GoTrue) and Data API (PostgREST).
//
// Needs: API_URL, ANON_KEY, SERVICE_ROLE_KEY, DB_URL (`supabase status -o env`),
// SITE_DIR (a checkout of charlestonhacks.github.io), and @supabase/supabase-js.
// Loads ./stack-fixtures.sql (production's definitions, schema only).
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
const { createWorkshopData, Stale } = await import(pathToFileURL(path.join(SITE_DIR, 'clubhouse/workshop.js')).href);

const report = { started: new Date().toISOString(), checks: [] };
let failures = 0;
function check(cond, label, detail = '') {
  report.checks.push({ label, ok: !!cond, detail: String(detail).slice(0, 400) });
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${label}${detail && !cond ? ` :: ${String(detail).slice(0, 400)}` : ''}`);
  if (!cond) failures += 1;
}
const psql = (sql) => execFileSync('psql', [DB_URL, '-X', '-At', '-q', '-v', 'ON_ERROR_STOP=1', '-c', sql], { encoding: 'utf8' }).trim();
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

/* ---- schema: production's definitions */
execFileSync('psql', [DB_URL, '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-f', path.join(HERE, 'stack-fixtures.sql')], { stdio: ['ignore', 'pipe', 'inherit'] });
psql(`NOTIFY pgrst, 'reload schema'`);
await new Promise((r) => setTimeout(r, 1500));
check(psql(`SELECT count(*) FROM pg_policy WHERE polrelid IN ('public.projects'::regclass,'public.project_members'::regclass,'public.opportunity_interests'::regclass,'public.community'::regclass)`) > 10, 'production policies loaded');

/* ---- synthetic members */
const admin = createClient(API_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
async function member(label, { skills = '', hidden = false, disabled = false, role = null } = {}) {
  const email = `workshop-${label}-${randomUUID().slice(0, 8)}@example.test`;
  const password = randomUUID();
  const u = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (u.error) throw u.error;
  const userId = u.data.user.id;
  const cid = psql(`INSERT INTO public.community (user_id, name, email, skills, is_hidden, is_disabled, user_role, profile_completed, onboarding_completed)
    VALUES ('${userId}', ${q('Synthetic ' + label)}, ${q(email)}, ${q(skills)}, ${hidden}, ${disabled}, ${role ? q(role) : 'NULL'}, true, true) RETURNING id`);
  const client = createClient(API_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const s = await client.auth.signInWithPassword({ email, password });
  if (s.error) throw s.error;
  return { label, name: 'Synthetic ' + label, userId, cid, client, owner: { communityId: cid, userId } };
}
const data = (m, extra = {}) => createWorkshopData({ getClient: async () => m.client, ...extra });

psql(`INSERT INTO public.theme_circles (title, expires_at, origin_type) VALUES ('General Projects', now() + interval '365 days', 'admin')`);
const ada = await member('ada', { skills: 'React, Design' });
const grace = await member('grace', { skills: 'React, Hardware' });
const linus = await member('linus', { skills: 'Hardware, React' });
const hidden = await member('hidden', { skills: 'React', hidden: true });
const off = await member('off', { skills: 'React', disabled: true });
const boss = await member('boss', { skills: 'React', role: 'Admin' });

// Seeded as the superuser (as if made in Innovation Engine): one of each status, opportunities of each kind.
const P = {
  active: psql(`INSERT INTO public.projects (creator_id, title, description, required_skills, status) VALUES ('${grace.cid}', 'Tide Alarm', 'Warns downtown when king tides flood.', '{React,Hardware}', 'active') RETURNING id`),
  open: psql(`INSERT INTO public.projects (creator_id, title, description, status) VALUES ('${grace.cid}', 'Porch Radio', 'Community radio.', 'open') RETURNING id`),
  archived: psql(`INSERT INTO public.projects (creator_id, title, description, status) VALUES ('${grace.cid}', 'Old Thing', 'Done.', 'archived') RETURNING id`),
  hiddenCreator: psql(`INSERT INTO public.projects (creator_id, title, description, status) VALUES ('${hidden.cid}', 'Quiet Project', 'By a hidden member.', 'active') RETURNING id`),
};
const O = {
  open: psql(`INSERT INTO public.opportunities (title, opportunity_type, posted_by, status, is_public, skills) VALUES ('Mentor a team', 'mentorship', '${grace.cid}', 'open', true, '["React"]') RETURNING id`),
  closed: psql(`INSERT INTO public.opportunities (title, opportunity_type, posted_by, status, is_public) VALUES ('Closed one', 'job', '${grace.cid}', 'closed', true) RETURNING id`),
  private: psql(`INSERT INTO public.opportunities (title, opportunity_type, posted_by, status, is_public) VALUES ('Private one', 'job', '${grace.cid}', 'open', false) RETURNING id`),
  expired: psql(`INSERT INTO public.opportunities (title, opportunity_type, posted_by, status, is_public, application_deadline) VALUES ('Expired one', 'job', '${grace.cid}', 'open', true, now() - interval '1 day') RETURNING id`),
};
check(psql(`SELECT count(*) FROM public.project_members WHERE project_id = '${P.active}' AND role = 'creator'`) === '1', 'production triggers: a seeded project gets exactly one creator membership');

/* ---- visitors */
{
  const anon = createClient(API_URL, ANON_KEY, { auth: { persistSession: false } });
  const d = createWorkshopData({ getClient: async () => anon });
  check(await d.loadBoard() === null, 'visitor: no board');
  check(await d.loadPeople() === null, 'visitor: no directory');
  const raw = await anon.from('projects').select('id');
  check(!raw.error ? raw.data.length === 0 : true, 'visitor: production RLS shows anonymous callers no projects', JSON.stringify(raw));
}

/* ---- browsing as a member */
{
  const b = await data(ada).loadBoard();
  const titles = b.projects.map((p) => p.title).sort();
  check(JSON.stringify(titles) === JSON.stringify(['Porch Radio', 'Quiet Project', 'Tide Alarm']), 'board: open and active projects only', titles);
  check(b.projects[0].title === 'Tide Alarm' && b.projects[0].matches.includes('React'), 'board: your skill match first');
  const tide = b.projects.find((p) => p.title === 'Tide Alarm');
  check(tide.creator === grace.name && tide.team === 1 && !tide.requested, 'board: creator name and team from real rows');
  check(b.projects.find((p) => p.title === 'Quiet Project').creator === '', 'board: a hidden creator is never named');
  check(JSON.stringify(b.opportunities.map((o) => o.title)) === JSON.stringify(['Mentor a team']), 'opportunities: open, public and unexpired only', b.opportunities.map((o) => o.title));
}

/* ---- collaborators: the exact discoverability rule, for members and admins */
for (const who of [ada, boss]) {
  const people = await data(who).loadPeople();
  const names = people.map((p) => p.name).sort();
  check(!names.includes(hidden.name) && !names.includes(off.name) && !names.includes(who.name), `directory as ${who.label}: no hidden, disabled or self`, names);
  check(names.includes(grace.name) && names.includes(linus.name), `directory as ${who.label}: visible members listed`, names);
  const cols = await who.client.from('community').select('id, name, skills, is_disabled, is_hidden').or('is_hidden.is.null,is_hidden.eq.false').or('is_disabled.is.null,is_disabled.eq.false').eq('id', off.cid);
  check(!cols.error && cols.data.length === 0, `directory as ${who.label}: the server filters disabled accounts too (two OR groups AND together)`, JSON.stringify(cols));
}
psql(`UPDATE public.community SET is_hidden = true WHERE id = '${linus.cid}'`);
check(!(await data(ada).loadPeople()).some((p) => p.name === linus.name), 'directory: hiding takes effect on the next request (no stale cache)');
psql(`UPDATE public.community SET is_hidden = false WHERE id = '${linus.cid}'`);

/* ---- ask to join: production's rules decide */
{
  const d = data(ada);
  const r = await d.askToJoin({ id: P.active }, ada.owner);
  check(r.ok, 'join: pending request accepted', JSON.stringify(r));
  check(psql(`SELECT role FROM public.project_members WHERE project_id = '${P.active}' AND user_id = '${ada.cid}'`) === 'pending', 'join: stored as pending');
  check(psql(`SELECT count(*) FROM public.notifications WHERE user_id = '${grace.cid}' AND type = 'project_request'`) === '1', 'join: the creator is notified by the production trigger');
  const again = await d.askToJoin({ id: P.active }, ada.owner);
  check(again.ok && psql(`SELECT count(*) FROM public.project_members WHERE project_id = '${P.active}' AND user_id = '${ada.cid}'`) === '1', 'join: asking twice leaves one request', JSON.stringify(again));
  const sneaky = await ada.client.from('project_members').insert({ project_id: P.open, user_id: ada.cid, role: 'member' });
  check(sneaky.error && sneaky.error.code === '42501', 'join: production refuses a self-made "member" (only pending)', JSON.stringify(sneaky.error));
  const forOther = await ada.client.from('project_members').insert({ project_id: P.open, user_id: linus.cid, role: 'pending' });
  check(!!forOther.error, 'join: nobody can request on someone else\'s behalf', JSON.stringify(forOther.error));
  const wrong = await d.askToJoin({ id: P.open }, grace.owner);
  check(wrong.why === 'account' && psql(`SELECT count(*) FROM public.project_members WHERE project_id = '${P.open}' AND user_id IN ('${ada.cid}','${grace.cid}') AND role = 'pending'`) === '0', 'join: a confirmation from another account is never sent');
  const b = await d.loadBoard(true);
  check(b.projects.find((p) => p.id === P.active).requested === true, 'board: your pending request shows after reload');
}

/* ---- interest */
{
  const r = await data(ada).expressInterest({ id: O.open }, ada.owner);
  check(r.ok && psql(`SELECT count(*) FROM public.opportunity_interests WHERE opportunity_id = '${O.open}' AND community_id = '${ada.cid}'`) === '1', 'interest: stored once', JSON.stringify(r));
  check(psql(`SELECT count(*) FROM public.notifications WHERE user_id = '${grace.cid}' AND type = 'opportunity_interest'`) === '1', 'interest: the poster is notified by the production trigger');
  const again = await data(ada).expressInterest({ id: O.open }, ada.owner);
  check(again.ok && again.already === true, 'interest: a second time is "already" (unique constraint), not an error', JSON.stringify(again));
}

/* ---- create project: production triggers, no duplicates */
{
  const d = data(ada);
  const payload = { title: 'Mural Bot', description: 'Paints murals on request.', required_skills: ['Art', 'React'], status: 'active' };
  const r = await d.createProject(payload, ada.owner);
  check(r.ok && r.project && r.project.id, 'create: accepted', JSON.stringify(r));
  const id = r.project.id;
  const row = psql(`SELECT creator_id || '|' || status || '|' || array_to_string(required_skills, ',') || '|' || skills_needed || '|' || name || '|' || (theme_id IS NOT NULL) FROM public.projects WHERE id = '${id}'`);
  check(row === `${ada.cid}|active|Art,React|Art, React|Mural Bot|true`, 'create: row as Innovation Engine makes it (creator, status, skills, name sync, General theme)', row);
  check(psql(`SELECT count(*) || ':' || min(role) FROM public.project_members WHERE project_id = '${id}'`) === '1:creator', 'create: exactly one creator membership despite two production triggers');
  check(psql(`SELECT count(*) FROM public.bbs_channels WHERE project_id = '${id}'`) === '1', 'create: the usual project channel is opened');
  const dup = await d.createProject({ ...payload, title: '  mural   BOT ' }, ada.owner);
  check(dup.why === 'duplicate' && psql(`SELECT count(*) FROM public.projects WHERE creator_id = '${ada.cid}'`) === '1', 'create: same title again is refused before writing', JSON.stringify(dup));
  const wrong = await d.createProject({ ...payload, title: 'Other' }, grace.owner);
  check(wrong.why === 'account', 'create: never under a different account than confirmed');
  const forged = await ada.client.from('projects').insert({ title: 'Forged', description: 'x', creator_id: grace.cid });
  check(!!forged.error, 'create: production refuses a project in someone else\'s name', JSON.stringify(forged.error));
}

/* ---- ambiguous outcomes over the real API */
{
  // The request reaches the server, then the answer is lost.
  let drop = false;
  const lossy = createClient(API_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: async (url, init) => { const res = await fetch(url, init); if (drop && (init?.method || 'GET') === 'POST' && String(url).includes('/rest/v1/projects')) { drop = false; throw new TypeError('Failed to fetch'); } return res; } } });
  const { data: sess } = await ada.client.auth.getSession();
  await lossy.auth.setSession({ access_token: sess.session.access_token, refresh_token: sess.session.refresh_token });
  const d = createWorkshopData({ getClient: async () => lossy });
  drop = true;
  const r = await d.createProject({ title: 'Lost Answer', description: 'Created, but the reply never came.', required_skills: [] }, ada.owner);
  check(r.ok && r.reconciled === true, 'ambiguous create that landed: found, reported once', JSON.stringify(r));
  check(psql(`SELECT count(*) FROM public.projects WHERE creator_id = '${ada.cid}' AND title = 'Lost Answer'`) === '1', 'ambiguous create: exactly one project');
  const retry = await d.createProject({ title: 'Lost Answer', description: 'Created, but the reply never came.', required_skills: [] }, ada.owner);
  check(retry.why === 'duplicate', 'ambiguous create: a retry cannot make a second copy');
  // The request never leaves.
  const dead = createClient(API_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: async (url, init) => { if ((init?.method || 'GET') === 'POST' && String(url).includes('/rest/v1/project_members')) throw new TypeError('Failed to fetch'); return fetch(url, init); } } });
  await dead.auth.setSession({ access_token: sess.session.access_token, refresh_token: sess.session.refresh_token });
  const n = await createWorkshopData({ getClient: async () => dead }).askToJoin({ id: P.open }, ada.owner);
  check(n.ok === false && n.why === 'not_sent' && psql(`SELECT count(*) FROM public.project_members WHERE project_id = '${P.open}' AND user_id = '${ada.cid}'`) === '0', 'ambiguous join that never arrived: "not sent", confirmed by a real read', JSON.stringify(n));
}

/* ---- account switch mid-request */
{
  const d = data(ada);
  const p = d.loadBoard(true);
  d.reset();
  let stale = false; try { await p; } catch (e) { stale = e instanceof Stale; }
  check(stale, 'a reset (sign-out / switch) discards an in-flight board');
}

/* ---- disabled member */
check(await data(off).loadBoard() === null, 'a disabled member gets no board');

report.clubhouseCommit = process.env.CLUBHOUSE_SHA || null;
console.log(`Clubhouse commit tested: ${report.clubhouseCommit}`);
report.finished = new Date().toISOString();
report.failures = failures;
if (process.env.REPORT) writeFileSync(process.env.REPORT, JSON.stringify(report, null, 2));
console.log(`\n${report.checks.length - failures}/${report.checks.length} checks passed`);
process.exit(failures ? 1 : 0);
