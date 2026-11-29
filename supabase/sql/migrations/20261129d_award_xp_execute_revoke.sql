-- ============================================================
-- Innovation Engine: retire the unused award_xp RPC for members
-- Project: mqbsjlgnsirqsmfnreqd
--
-- Finding I1 of the 2026-11-29 reconciliation report.
-- public.award_xp(integer, text, jsonb) is SECURITY DEFINER, executable by
-- signed-in members, adds any amount to the caller's XP and writes an
-- activity_log row with a caller-chosen action_type and details.
--
-- Nothing calls it: no website code (the XP feature in
-- assets/js/daily-engagement.js updates community.xp/level directly), no
-- Edge Function, no database function, view or policy, and no API request
-- in the 24 hours before 2026-11-29. This file only removes the signed-in
-- grant; the function body is unchanged and the service role keeps access.
--
-- This does NOT make XP trustworthy, and is not meant to: members can still
-- set their own community.xp and community.level directly, which is how the
-- existing XP feature works and is deliberately preserved. XP and level are
-- untrusted, member-editable display data (docs/XP_UNTRUSTED_DISPLAY_DATA.md)
-- and must never be used as evidence, capability, reputation, contribution
-- verification or recommendation input
-- (scripts/tests/test-xp-not-evidence.js).
--
-- Execute privilege, live on 2026-11-29 (compared as a set, not as text):
--   before: postgres, authenticated, service_role   (anon and PUBLIC: none)
--   after:  postgres, service_role
-- If the live privilege differs from "before", this file stops without
-- changing anything, so the rollback stays exact.
--
-- Apply by hand in the SQL Editor (see scripts/check-migrations.js).
-- Idempotent. Rollback:
--   supabase/sql/rollback/20261129d_award_xp_execute_revoke_rollback.sql
-- Test: scripts/tests/award-xp-db.sql (in run-db-tests.sh)
-- ============================================================

begin;

do $guard$
declare
  grants text[] := (select array_agg(pg_get_userbyid(a.grantee) || '=' || a.privilege_type
                                     order by pg_get_userbyid(a.grantee), a.privilege_type)
                    from pg_proc p, aclexplode(p.proacl) a
                    where p.oid = to_regprocedure('public.award_xp(integer, text, jsonb)'));
begin
  if to_regclass('public.community') is null or to_regclass('public.event_attendees') is not null then
    raise exception 'WRONG PROJECT: this file is for BUILDSPACE (mqbsjlgnsirqsmfnreqd). Nothing was changed.';
  end if;
  if to_regprocedure('public.award_xp(integer, text, jsonb)') is null then
    raise exception 'public.award_xp(integer, text, jsonb) not found. Nothing was changed.';
  end if;
  if grants is distinct from array['authenticated=EXECUTE','postgres=EXECUTE','service_role=EXECUTE']
     and grants is distinct from array['postgres=EXECUTE','service_role=EXECUTE'] then
    raise exception 'Unexpected execute privilege on award_xp: %. Review before applying. Nothing was changed.', grants;
  end if;
end $guard$;

-- PUBLIC and anon hold nothing today; naming them keeps the intended state
-- true even if a default grant is ever added back.
revoke execute on function public.award_xp(integer, text, jsonb) from public, anon, authenticated;

do $check$ begin
  if has_function_privilege('authenticated', 'public.award_xp(integer, text, jsonb)', 'execute')
     or has_function_privilege('anon', 'public.award_xp(integer, text, jsonb)', 'execute') then
    raise exception 'Self-check failed: visitors or members can still run award_xp. Nothing was changed.';
  end if;
  if not has_function_privilege('service_role', 'public.award_xp(integer, text, jsonb)', 'execute') then
    raise exception 'Self-check failed: service role lost access. Nothing was changed.';
  end if;
end $check$;

commit;
