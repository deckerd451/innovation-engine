-- Rollback for 20261129e_activity_log_integrity.sql.
-- Restores the activity_log rules and table privileges exactly as they were
-- live on 2026-11-29. Note: this re-opens the issues the migration closed.
begin;
drop policy if exists "Members log their own project activity" on public.activity_log;
drop policy if exists "Anyone can insert activity" on public.activity_log;
drop policy if exists "System can log activity" on public.activity_log;
drop policy if exists "Admins can view activity" on public.activity_log;
create policy "Anyone can insert activity" on public.activity_log
  for insert to public with check (true);
create policy "System can log activity" on public.activity_log
  for insert to public with check ((auth_user_id = auth.uid()));
create policy "Admins can view activity" on public.activity_log
  for select to public
  using ((auth.uid() in (select community.user_id from public.community where (community.role = 'admin'::text))));
grant insert, select, update, delete, truncate, references, trigger on table public.activity_log to anon;
grant truncate, references, trigger on table public.activity_log to authenticated;
commit;
