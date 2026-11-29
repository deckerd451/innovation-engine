-- ============================================================
-- Innovation Engine: project and connection rules identify the member by
-- account id
-- Project: mqbsjlgnsirqsmfnreqd
--
-- Eight project and connection rules found "the signed-in member" with
-- get_community_id_from_auth(), which picks a profile row by email. This file
-- recreates those eight rules unchanged except for that lookup, which becomes
-- authz_current_member_id() (the profile linked to the signed-in account,
-- community.user_id = auth.uid()), the identity every newer rule uses.
--
-- Legacy profiles keep working: sign-in links an unclaimed profile to the
-- account by its verified sign-in email (claim_community_profile_by_email),
-- after which it is found by account id like any other profile.
--
-- get_community_id_from_auth() itself is left in place (no rule uses it
-- afterwards). Apply by hand in the SQL Editor (see scripts/check-migrations.js).
-- Idempotent. Rollback:
--   supabase/sql/rollback/20261129f_member_identity_by_account_rollback.sql
-- Test: scripts/tests/member-identity-db.sql (in run-db-tests.sh)
-- ============================================================

begin;

do $guard$ begin
  if to_regclass('public.community') is null or to_regclass('public.event_attendees') is not null then
    raise exception 'WRONG PROJECT: this file is for BUILDSPACE (mqbsjlgnsirqsmfnreqd). Nothing was changed.';
  end if;
  if to_regprocedure('public.authz_current_member_id()') is null then
    raise exception 'public.authz_current_member_id() not found. Nothing was changed.';
  end if;
end $guard$;

-- connections
drop policy if exists "Connections: receiver can update" on public.connections;
create policy "Connections: receiver can update" on public.connections
  for update to authenticated
  using (to_user_id = authz_current_member_id())
  with check (to_user_id = authz_current_member_id());

drop policy if exists "Connections: sender can cancel pending" on public.connections;
create policy "Connections: sender can cancel pending" on public.connections
  for update to authenticated
  using (from_user_id = authz_current_member_id())
  with check (from_user_id = authz_current_member_id());

drop policy if exists "Users can cancel sent connection requests" on public.connections;
create policy "Users can cancel sent connection requests" on public.connections
  for update to public
  using ((from_user_id = authz_current_member_id()) and (status = 'pending'::text))
  with check ((from_user_id = authz_current_member_id()) and (status = any (array['pending'::text, 'canceled'::text])));

drop policy if exists "Users can cancel sent requests" on public.connections;
create policy "Users can cancel sent requests" on public.connections
  for update to public
  using ((from_user_id = authz_current_member_id()) and (status = 'pending'::text))
  with check ((from_user_id = authz_current_member_id()) and (status = 'canceled'::text));

drop policy if exists "Users can create connection requests" on public.connections;
create policy "Users can create connection requests" on public.connections
  for insert to public
  with check (from_user_id = authz_current_member_id());

-- projects
drop policy if exists "Creators can delete their projects" on public.projects;
create policy "Creators can delete their projects" on public.projects
  for delete to public
  using (creator_id = authz_current_member_id());

drop policy if exists "Creators can update their projects" on public.projects;
create policy "Creators can update their projects" on public.projects
  for update to public
  using (creator_id = authz_current_member_id());

drop policy if exists "Users can create projects" on public.projects;
create policy "Users can create projects" on public.projects
  for insert to public
  with check (creator_id = authz_current_member_id());

do $check$ begin
  if exists (select 1 from pg_policies where schemaname = 'public'
             and coalesce(qual, '') || coalesce(with_check, '') ~ 'get_community_id_from_auth') then
    raise exception 'Self-check failed: a rule still identifies members by email. Nothing was changed.';
  end if;
  if (select count(*) from pg_policies where schemaname = 'public' and tablename in ('connections', 'projects')
      and policyname in ('Connections: receiver can update', 'Connections: sender can cancel pending',
        'Users can cancel sent connection requests', 'Users can cancel sent requests',
        'Users can create connection requests', 'Creators can delete their projects',
        'Creators can update their projects', 'Users can create projects')) <> 8 then
    raise exception 'Self-check failed: expected all eight rules to exist. Nothing was changed.';
  end if;
end $check$;

commit;
