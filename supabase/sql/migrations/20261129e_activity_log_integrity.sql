-- ============================================================
-- Innovation Engine: activity_log write and read rules
-- Project: mqbsjlgnsirqsmfnreqd
--
-- activity_log is a self-authored client log (task and project-member
-- events written by assets/js/project-tasks.js and node-panel.js). This file:
--   1. replaces the two INSERT rules with one: a signed-in member may log
--      only their own rows, only about themselves, and only for projects
--      they created or are a (non-pending) member of -- exactly what the
--      application's writers do
--   2. bases the admin read rule on private.is_admin() (the admin check the
--      rest of the schema uses)
--   3. removes signed-out access and table privileges no client uses
--      (TRUNCATE, REFERENCES, TRIGGER)
-- Members still read only their own rows; nothing becomes more visible.
-- The log stays self-reported: it is not evidence and must not drive
-- recommendations (docs/XP_UNTRUSTED_DISPLAY_DATA.md).
--
-- Apply by hand in the SQL Editor (see scripts/check-migrations.js).
-- Idempotent. Rollback:
--   supabase/sql/rollback/20261129e_activity_log_integrity_rollback.sql
-- Test: scripts/tests/activity-log-integrity-db.sql (in run-db-tests.sh)
-- ============================================================

begin;

do $guard$ begin
  if to_regclass('public.community') is null or to_regclass('public.event_attendees') is not null then
    raise exception 'WRONG PROJECT: this file is for BUILDSPACE (mqbsjlgnsirqsmfnreqd). Nothing was changed.';
  end if;
  if to_regclass('public.activity_log') is null or to_regprocedure('private.is_admin()') is null then
    raise exception 'public.activity_log or private.is_admin() not found. Nothing was changed.';
  end if;
end $guard$;

drop policy if exists "Anyone can insert activity" on public.activity_log;
drop policy if exists "System can log activity" on public.activity_log;
drop policy if exists "Members log their own project activity" on public.activity_log;
create policy "Members log their own project activity" on public.activity_log
  for insert to authenticated
  with check (
    auth_user_id = (select auth.uid())
    and (community_user_id is null
         or community_user_id in (select c.id from public.community c where c.user_id = (select auth.uid())))
    and (project_id is null
         or exists (select 1 from public.projects p join public.community c on c.id = p.creator_id
                    where p.id = activity_log.project_id and c.user_id = (select auth.uid()))
         or exists (select 1 from public.project_members pm join public.community c on c.id = pm.user_id
                    where pm.project_id = activity_log.project_id
                      and pm.role is distinct from 'pending'
                      and c.user_id = (select auth.uid())))
  );

drop policy if exists "Admins can view activity" on public.activity_log;
create policy "Admins can view activity" on public.activity_log
  for select to authenticated
  using ((select private.is_admin()));

revoke all on table public.activity_log from anon;
revoke truncate, references, trigger on table public.activity_log from authenticated;

do $check$ begin
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'activity_log'
             and cmd = 'INSERT' and policyname <> 'Members log their own project activity') then
    raise exception 'Self-check failed: another INSERT rule remains on activity_log. Nothing was changed.';
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'activity_log'
             and coalesce(qual, '') ~* 'community\.role') then
    raise exception 'Self-check failed: a read rule still uses community.role. Nothing was changed.';
  end if;
  if has_table_privilege('anon', 'public.activity_log', 'insert')
     or has_table_privilege('anon', 'public.activity_log', 'select')
     or has_table_privilege('authenticated', 'public.activity_log', 'truncate') then
    raise exception 'Self-check failed: unexpected activity_log privilege remains. Nothing was changed.';
  end if;
end $check$;

commit;
