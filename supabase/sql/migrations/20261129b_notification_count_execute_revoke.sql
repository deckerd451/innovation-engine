-- ============================================================
-- Innovation Engine: unread-notification count, server-side only
-- Project: mqbsjlgnsirqsmfnreqd
--
-- Fixes finding S1 of the 2026-11-29 reconciliation report.
-- public.get_unread_notification_count(uuid) is SECURITY DEFINER and counts
-- unread notifications for whatever member id it is given, so any signed-in
-- member could read another member's unread count.
--
-- Nothing calls it: no website, Edge Function, database function, view or
-- policy in this repository or the live database, and no API request in the
-- 24 hours before 2026-11-29. The notification bell
-- (assets/js/notification-bell.js) reads the notifications and messages
-- tables directly. This file only removes the signed-in grant; the function
-- body, the notifications table and its policies are unchanged, and the
-- service role keeps access.
--
-- Execute privilege, live on 2026-11-29:
--   before: {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}
--           (anon and PUBLIC: none)
--   after:  {postgres=X/postgres,service_role=X/postgres}
-- (Compared as a set of grantee=privilege, not as text, because Postgres
-- does not keep ACL entries in a fixed order.)
-- If the live privilege differs from "before", this file stops without
-- changing anything, so the rollback below stays exact.
--
-- Apply by hand in the SQL Editor (see scripts/check-migrations.js).
-- Idempotent: re-running after it has been applied changes nothing.
-- Rollback: supabase/sql/rollback/20261129b_notification_count_execute_revoke_rollback.sql
-- Test: scripts/tests/notification-count-db.sql (in run-db-tests.sh)
-- ============================================================

begin;

do $guard$ begin
  if to_regclass('public.community') is null or to_regclass('public.event_attendees') is not null then
    raise exception 'WRONG PROJECT: this file is for BUILDSPACE (mqbsjlgnsirqsmfnreqd). Nothing was changed.';
  end if;
  if to_regprocedure('public.get_unread_notification_count(uuid)') is null then
    raise exception 'public.get_unread_notification_count(uuid) not found. Nothing was changed.';
  end if;
  if (select array_agg(pg_get_userbyid(a.grantee) || '=' || a.privilege_type order by pg_get_userbyid(a.grantee), a.privilege_type) from pg_proc p, aclexplode(p.proacl) a where p.oid = 'public.get_unread_notification_count(uuid)'::regprocedure)
     not in (array['authenticated=EXECUTE','postgres=EXECUTE','service_role=EXECUTE'], array['postgres=EXECUTE','service_role=EXECUTE']) then
    raise exception 'Unexpected execute privilege on get_unread_notification_count: %. Review before applying. Nothing was changed.',
      (select array_agg(pg_get_userbyid(a.grantee) || '=' || a.privilege_type order by pg_get_userbyid(a.grantee), a.privilege_type) from pg_proc p, aclexplode(p.proacl) a where p.oid = 'public.get_unread_notification_count(uuid)'::regprocedure);
  end if;
end $guard$;

-- PUBLIC and anon hold nothing today; naming them keeps the intended state
-- true even if a default grant is ever added back.
revoke execute on function public.get_unread_notification_count(uuid) from public, anon, authenticated;

do $check$ begin
  if has_function_privilege('authenticated', 'public.get_unread_notification_count(uuid)', 'execute')
     or has_function_privilege('anon', 'public.get_unread_notification_count(uuid)', 'execute') then
    raise exception 'Self-check failed: visitors or members can still run get_unread_notification_count. Nothing was changed.';
  end if;
  if not has_function_privilege('service_role', 'public.get_unread_notification_count(uuid)', 'execute') then
    raise exception 'Self-check failed: service role lost access. Nothing was changed.';
  end if;
end $check$;

commit;
