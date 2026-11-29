-- DISPOSABLE LOCAL DATABASE ONLY. Project rules as live on 2026-11-29 that the
-- authorization baselines do not include, so member-identity-db.sql exercises
-- every permissive project rule production has. Applied after the baselines,
-- helpers and 20261013/20261013b/20261028.
CREATE OR REPLACE FUNCTION public.current_community_id() RETURNS uuid LANGUAGE sql STABLE AS $$
  select c.id from public.community c where c.user_id = auth.uid() limit 1 $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.projects TO authenticated;
DROP POLICY IF EXISTS "Creators can delete their projects" ON public.projects;
CREATE POLICY "Creators can delete their projects" ON public.projects FOR DELETE TO public
  USING (creator_id = get_community_id_from_auth());
DROP POLICY IF EXISTS "Creators can update their projects" ON public.projects;
CREATE POLICY "Creators can update their projects" ON public.projects FOR UPDATE TO public
  USING (creator_id = get_community_id_from_auth());
DROP POLICY IF EXISTS projects_delete_creator_only ON public.projects;
CREATE POLICY projects_delete_creator_only ON public.projects FOR DELETE TO authenticated
  USING (creator_id = current_community_id());
DROP POLICY IF EXISTS projects_insert_creator_only ON public.projects;
CREATE POLICY projects_insert_creator_only ON public.projects FOR INSERT TO authenticated
  WITH CHECK (creator_id = current_community_id());
DROP POLICY IF EXISTS projects_update_creator_only ON public.projects;
CREATE POLICY projects_update_creator_only ON public.projects FOR UPDATE TO authenticated
  USING (creator_id = current_community_id()) WITH CHECK (creator_id = current_community_id());
