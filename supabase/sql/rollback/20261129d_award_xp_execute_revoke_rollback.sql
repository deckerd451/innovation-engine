-- Rollback for 20261129d_award_xp_execute_revoke.sql.
-- Restores the execute privilege exactly as it was live on 2026-11-29:
--   postgres, authenticated, service_role
-- Only authenticated is re-granted. anon and PUBLIC had no execute privilege
-- before the change, so they are deliberately not granted here.
-- Note: this re-opens finding I1 (any signed-in member can call award_xp with
-- any amount and write activity_log rows with a chosen action_type).
begin;
grant execute on function public.award_xp(integer, text, jsonb) to authenticated;

do $check$
declare
  grants text[] := (select array_agg(pg_get_userbyid(a.grantee) || '=' || a.privilege_type
                                     order by pg_get_userbyid(a.grantee), a.privilege_type)
                    from pg_proc p, aclexplode(p.proacl) a
                    where p.oid = 'public.award_xp(integer, text, jsonb)'::regprocedure);
begin
  if grants is distinct from array['authenticated=EXECUTE','postgres=EXECUTE','service_role=EXECUTE'] then
    raise exception 'Rollback self-check failed: privilege is %, expected the 2026-11-29 state. Nothing was changed.', grants;
  end if;
end $check$;
commit;
