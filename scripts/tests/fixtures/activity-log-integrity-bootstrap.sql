-- Fixture: activity_log, its rules and table privileges as live on
-- 2026-11-29, plus the community/projects/project_members shapes those rules
-- read. Synthetic members only. Throwaway clusters only.
DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE service_role NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;

CREATE TABLE public.community (
  id uuid PRIMARY KEY, user_id uuid UNIQUE, name text, role text,
  user_role text NOT NULL DEFAULT 'Member', is_disabled boolean DEFAULT false);
ALTER TABLE public.community ENABLE ROW LEVEL SECURITY;
GRANT SELECT, UPDATE ON public.community TO authenticated;
CREATE POLICY community_select ON public.community FOR SELECT TO authenticated USING (true);
CREATE POLICY community_update_self ON public.community FOR UPDATE TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE SCHEMA IF NOT EXISTS private;
GRANT USAGE ON SCHEMA private TO authenticated;
CREATE FUNCTION private.is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.community AS c
    WHERE c.user_id = (SELECT auth.uid()) AND c.user_role = 'Admin' AND COALESCE(c.is_disabled, false) = false); $$;
GRANT EXECUTE ON FUNCTION private.is_admin() TO authenticated;

CREATE TABLE public.projects (id uuid PRIMARY KEY, creator_id uuid REFERENCES public.community(id), title text);
CREATE TABLE public.project_members (project_id uuid REFERENCES public.projects(id), user_id uuid REFERENCES public.community(id), role text);
GRANT SELECT ON public.projects, public.project_members TO authenticated;

CREATE TABLE public.activity_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  community_user_id uuid REFERENCES public.community(id) ON DELETE SET NULL,
  idea_id uuid,
  action_type text NOT NULL,
  details jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  project_id uuid GENERATED ALWAYS AS (((details ->> 'project_id'))::uuid) STORED);
ALTER TABLE public.activity_log ENABLE ROW LEVEL SECURITY;
GRANT INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.activity_log TO anon, authenticated, service_role;
CREATE POLICY "Admins can view activity" ON public.activity_log FOR SELECT TO public
  USING ((auth.uid() IN (SELECT community.user_id FROM community WHERE (community.role = 'admin'::text))));
CREATE POLICY "Anyone can insert activity" ON public.activity_log FOR INSERT TO public WITH CHECK (true);
CREATE POLICY "System can log activity" ON public.activity_log FOR INSERT TO public WITH CHECK ((auth_user_id = auth.uid()));
CREATE POLICY "Users can view own activity" ON public.activity_log FOR SELECT TO public USING ((auth_user_id = auth.uid()));

-- Members: Ana (creator of P1), Ben (member of P1), Cal (pending on P1),
-- Dee (unrelated), Eve (a real admin: user_role Admin).
INSERT INTO auth.users VALUES
  ('a0000000-0000-4000-8000-000000000001'), ('b0000000-0000-4000-8000-000000000002'),
  ('c0000000-0000-4000-8000-000000000003'), ('d0000000-0000-4000-8000-000000000004'),
  ('e0000000-0000-4000-8000-000000000005');
INSERT INTO public.community (id, user_id, name, user_role) VALUES
  ('a1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'Ana', 'Member'),
  ('b1000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000002', 'Ben', 'Member'),
  ('c1000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000003', 'Cal', 'Member'),
  ('d1000000-0000-4000-8000-000000000004', 'd0000000-0000-4000-8000-000000000004', 'Dee', 'Member'),
  ('e1000000-0000-4000-8000-000000000005', 'e0000000-0000-4000-8000-000000000005', 'Eve', 'Admin');
INSERT INTO public.projects VALUES ('11110000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'P1');
INSERT INTO public.project_members VALUES
  ('11110000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000002', 'member'),
  ('11110000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000003', 'pending');
-- A team-only task event Ana logged.
INSERT INTO public.activity_log (auth_user_id, action_type, details) VALUES
  ('a0000000-0000-4000-8000-000000000001', 'task_completed',
   '{"project_id":"11110000-0000-4000-8000-000000000001","task_id":"t1","title":"Team-only task","completion_note":"internal note"}');
