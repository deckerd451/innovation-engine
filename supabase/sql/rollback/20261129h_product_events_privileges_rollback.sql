-- Rollback for 20261129h_product_events_privileges.sql.
-- Restores the table privileges of public.product_events as live on
-- 2026-11-29: every privilege for anon and authenticated (on PostgreSQL 17
-- that includes MAINTAIN). Rules, rows, service_role and the owner are
-- unchanged by either file. Note: this re-opens the unused privileges.
begin;
grant select, insert, update, delete, truncate, references, trigger on table public.product_events to anon;
grant update, delete, truncate, references, trigger on table public.product_events to authenticated;
do $maintain$ begin
  if current_setting('server_version_num')::int >= 170000 then
    execute 'grant maintain on table public.product_events to anon, authenticated';
  end if;
end $maintain$;
commit;
