-- Rollback for 20261129b_notification_count_execute_revoke.sql.
-- Restores the execute privilege exactly as it was live on 2026-11-29:
--   {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}
-- Only authenticated is re-granted. anon and PUBLIC had no execute privilege
-- before the change, so they are deliberately not granted here.
-- Note: this re-opens finding S1 (any signed-in member can read another
-- member's unread-notification count).
begin;
grant execute on function public.get_unread_notification_count(uuid) to authenticated;

do $check$ begin
  if (select array_agg(pg_get_userbyid(a.grantee) || '=' || a.privilege_type order by pg_get_userbyid(a.grantee), a.privilege_type) from pg_proc p, aclexplode(p.proacl) a where p.oid = 'public.get_unread_notification_count(uuid)'::regprocedure)
     <> array['authenticated=EXECUTE','postgres=EXECUTE','service_role=EXECUTE'] then
    raise exception 'Rollback self-check failed: privilege is %, expected the 2026-11-29 state. Nothing was changed.',
      (select array_agg(pg_get_userbyid(a.grantee) || '=' || a.privilege_type order by pg_get_userbyid(a.grantee), a.privilege_type) from pg_proc p, aclexplode(p.proacl) a where p.oid = 'public.get_unread_notification_count(uuid)'::regprocedure);
  end if;
end $check$;
commit;
