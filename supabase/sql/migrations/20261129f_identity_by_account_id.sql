-- ============================================================
-- Innovation Engine: resolve the signed-in member by account id
-- Project: mqbsjlgnsirqsmfnreqd
--
-- public.get_community_id_from_auth() decides which community row is "you"
-- in eight project and connection rules. It matched community.email against
-- the sign-in email, and members can change their own community.email, so
-- one member's row could be resolved for another member's account. This
-- redefines only that function:
--   1. the caller's own profile, by account id (community.user_id =
--      auth.uid()), always wins. community.user_id is unique, so there is
--      at most one;
--   2. only when the caller has no profile of their own, an unclaimed
--      legacy profile (user_id is null) whose email equals the confirmed
--      sign-in email, compared case-insensitively and ignoring surrounding
--      spaces (as claim_community_profile_by_email does). Oldest first, then
--      by id, so the choice is deterministic. Members cannot edit unclaimed
--      rows, so that email is not member-editable;
--   3. otherwise null.
-- The eight rules, the function's grants and every other rule are
-- unchanged. Connection changes are additionally checked by the
-- enforce_connection_authorization trigger, which already uses account id.
--
-- Preconditions (else nothing changes): the right project; the function
-- exists, is SECURITY DEFINER and is either the live email-matching
-- version or this version (re-running is a no-op).
--
-- Apply by hand in the SQL Editor (see scripts/check-migrations.js).
-- Idempotent. Rollback:
--   supabase/sql/rollback/20261129f_identity_by_account_id_rollback.sql
-- Test: scripts/tests/identity-by-account-id-db.sql (in run-db-tests.sh)
-- ============================================================

begin;

do $guard$
declare
  v_src text;
begin
  if to_regclass('public.community') is null or to_regclass('public.event_attendees') is not null then
    raise exception 'WRONG PROJECT: this file is for BUILDSPACE (mqbsjlgnsirqsmfnreqd). Nothing was changed.';
  end if;
  if to_regprocedure('public.get_community_id_from_auth()') is null then
    raise exception 'public.get_community_id_from_auth() not found. Nothing was changed.';
  end if;
  select btrim(regexp_replace(prosrc, '\s+', ' ', 'g')) into v_src
    from pg_proc where oid = 'public.get_community_id_from_auth()'::regprocedure and prosecdef;
  if v_src is null then
    raise exception 'public.get_community_id_from_auth() is not SECURITY DEFINER. Nothing was changed.';
  end if;
  if v_src <> 'SELECT id FROM community WHERE email = auth.email() LIMIT 1;'
     and v_src !~ 'c\.user_id = auth\.uid\(\)' then
    raise exception 'public.get_community_id_from_auth() differs from the reviewed live version. Nothing was changed.';
  end if;
end $guard$;

create or replace function public.get_community_id_from_auth()
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $function$
  select coalesce(
    (select c.id from public.community c
      where c.user_id = auth.uid()
      order by c.created_at nulls last, c.id
      limit 1),
    (select c.id from public.community c
      where c.user_id is null
        and auth.uid() is not null
        and lower(btrim(c.email)) = lower(btrim(auth.email()))
        and exists (select 1 from auth.users u
                     where u.id = auth.uid()
                       and lower(btrim(u.email)) = lower(btrim(auth.email()))
                       and u.email_confirmed_at is not null)
      order by c.created_at nulls last, c.id
      limit 1)
  );
$function$;

do $check$ begin
  if pg_get_functiondef('public.get_community_id_from_auth()'::regprocedure) !~ 'c\.user_id = auth\.uid\(\)' then
    raise exception 'Self-check failed: get_community_id_from_auth() does not resolve by account id. Nothing was changed.';
  end if;
  if not exists (select 1 from pg_proc where oid = 'public.get_community_id_from_auth()'::regprocedure
                   and prosecdef and provolatile = 's') then
    raise exception 'Self-check failed: get_community_id_from_auth() must stay STABLE SECURITY DEFINER. Nothing was changed.';
  end if;
end $check$;

commit;
