-- Rollback for 20261129h_product_events_privileges.sql.
-- Restores the table privileges of public.product_events as live on
-- 2026-11-29: SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES and
-- TRIGGER for anon and authenticated. MAINTAIN (PostgreSQL 17) is changed by
-- neither file. Rules, rows, service_role and the owner are unchanged.
-- Note: this re-opens the unused privileges.
begin;
grant select, insert, update, delete, truncate, references, trigger on table public.product_events to anon;
grant update, delete, truncate, references, trigger on table public.product_events to authenticated;
commit;
