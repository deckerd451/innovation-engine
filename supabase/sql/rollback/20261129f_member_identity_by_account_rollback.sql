-- Rollback for 20261129f_member_identity_by_account.sql.
-- Restores the eight rules exactly as they were live on 2026-11-29 (member
-- found by get_community_id_from_auth(), which matches profile email).
begin;
drop policy if exists "Connections: receiver can update" on public.connections;
create policy "Connections: receiver can update" on public.connections
  for update to authenticated
  using (to_user_id = get_community_id_from_auth())
  with check (to_user_id = get_community_id_from_auth());
drop policy if exists "Connections: sender can cancel pending" on public.connections;
create policy "Connections: sender can cancel pending" on public.connections
  for update to authenticated
  using (from_user_id = get_community_id_from_auth())
  with check (from_user_id = get_community_id_from_auth());
drop policy if exists "Users can cancel sent connection requests" on public.connections;
create policy "Users can cancel sent connection requests" on public.connections
  for update to public
  using ((from_user_id = get_community_id_from_auth()) and (status = 'pending'::text))
  with check ((from_user_id = get_community_id_from_auth()) and (status = any (array['pending'::text, 'canceled'::text])));
drop policy if exists "Users can cancel sent requests" on public.connections;
create policy "Users can cancel sent requests" on public.connections
  for update to public
  using ((from_user_id = get_community_id_from_auth()) and (status = 'pending'::text))
  with check ((from_user_id = get_community_id_from_auth()) and (status = 'canceled'::text));
drop policy if exists "Users can create connection requests" on public.connections;
create policy "Users can create connection requests" on public.connections
  for insert to public
  with check (from_user_id = get_community_id_from_auth());
drop policy if exists "Creators can delete their projects" on public.projects;
create policy "Creators can delete their projects" on public.projects
  for delete to public
  using (creator_id = get_community_id_from_auth());
drop policy if exists "Creators can update their projects" on public.projects;
create policy "Creators can update their projects" on public.projects
  for update to public
  using (creator_id = get_community_id_from_auth());
drop policy if exists "Users can create projects" on public.projects;
create policy "Users can create projects" on public.projects
  for insert to public
  with check (creator_id = get_community_id_from_auth());
commit;
