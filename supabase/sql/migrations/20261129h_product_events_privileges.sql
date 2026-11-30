-- ============================================================
-- Innovation Engine: product_events keeps only the privileges it uses
-- Project: mqbsjlgnsirqsmfnreqd
--
-- public.product_events (first-party telemetry) holds every table privilege
-- for anon and authenticated, from Supabase's default privileges. Its row
-- rules already allow only: a signed-in member inserting their own events
-- and reading their own events. The other privileges are unused and only
-- widen what a future rule change could expose. This file:
--   - revokes SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES and
--     TRIGGER from anon (signed-out visitors never write or read telemetry:
--     telemetry.js does nothing without a signed-in user);
--   - revokes UPDATE, DELETE, TRUNCATE, REFERENCES and TRIGGER from
--     authenticated.
-- MAINTAIN (PostgreSQL 17) is deliberately left unchanged for both roles:
-- removing it is a separate future hardening item that needs PostgreSQL 17
-- testing first.
-- Kept: authenticated INSERT and SELECT, still limited by the unchanged
-- rules "insert own events" and "select own events". service_role, the
-- owner (postgres) and get_admin_retention_analytics (SECURITY DEFINER,
-- owned by postgres) are unaffected. product_sessions is not changed here.
--
-- Preconditions (else nothing changes): the right project; RLS on; exactly
-- the two own-row rules; ignoring MAINTAIN, anon and authenticated hold
-- either every privilege (as live on 2026-11-29) or exactly what this file
-- leaves (re-run).
--
-- Apply by hand in the SQL Editor (see scripts/check-migrations.js).
-- Idempotent. Rollback:
--   supabase/sql/rollback/20261129h_product_events_privileges_rollback.sql
-- Test: scripts/tests/product-events-privileges-db.sql (in run-db-tests.sh)
-- ============================================================

begin;

do $guard$
declare
  v_full constant text := 'DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE';
  v_anon text;
  v_auth text;
  v_rules text;
begin
  if to_regclass('public.community') is null or to_regclass('public.event_attendees') is not null then
    raise exception 'WRONG PROJECT: this file is for BUILDSPACE (mqbsjlgnsirqsmfnreqd). Nothing was changed.';
  end if;
  if to_regclass('public.product_events') is null then
    raise exception 'public.product_events not found. Nothing was changed.';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.product_events'::regclass) then
    raise exception 'Row level security is off on public.product_events. Nothing was changed.';
  end if;
  select string_agg(polname || '|' || polcmd::text || '|' || array_to_string(array(select rolname from pg_roles where oid = any(polroles) order by rolname), ',')
                    || '|' || coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), ''), ';' order by polname)
    into v_rules from pg_policy where polrelid = 'public.product_events'::regclass;
  if v_rules is distinct from 'insert own events|a|authenticated||(user_id = auth.uid());select own events|r|authenticated|(user_id = auth.uid())|' then
    raise exception 'public.product_events rules differ from the reviewed ones (%). Nothing was changed.', v_rules;
  end if;
  -- Privileges compared as sets, ignoring MAINTAIN (PostgreSQL 17), which
  -- this file does not change.
  select coalesce(string_agg(a.privilege_type, ',' order by a.privilege_type) filter (where a.grantee = 'anon'::regrole and a.privilege_type <> 'MAINTAIN'), ''),
         coalesce(string_agg(a.privilege_type, ',' order by a.privilege_type) filter (where a.grantee = 'authenticated'::regrole and a.privilege_type <> 'MAINTAIN'), '')
    into v_anon, v_auth
    from pg_class c, aclexplode(c.relacl) a where c.oid = 'public.product_events'::regclass;
  if v_anon not in (v_full, '') or v_auth not in (v_full, 'INSERT,SELECT') then
    raise exception 'public.product_events privileges differ from the reviewed state (anon: %, authenticated: %). Nothing was changed.', v_anon, v_auth;
  end if;
end $guard$;

revoke select, insert, update, delete, truncate, references, trigger on table public.product_events from anon;
revoke update, delete, truncate, references, trigger on table public.product_events from authenticated;

do $check$
declare
  v_anon text;
  v_auth text;
begin
  select coalesce(string_agg(a.privilege_type, ',' order by a.privilege_type) filter (where a.grantee = 'anon'::regrole and a.privilege_type <> 'MAINTAIN'), ''),
         coalesce(string_agg(a.privilege_type, ',' order by a.privilege_type) filter (where a.grantee = 'authenticated'::regrole and a.privilege_type <> 'MAINTAIN'), '')
    into v_anon, v_auth
    from pg_class c, aclexplode(c.relacl) a where c.oid = 'public.product_events'::regclass;
  if v_anon <> '' or v_auth <> 'INSERT,SELECT' then
    raise exception 'Self-check failed (anon: %, authenticated: %). Nothing was changed.', v_anon, v_auth;
  end if;
end $check$;

commit;
