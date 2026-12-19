-- THROWAWAY LOCAL STACK / SCRATCH DATABASE ONLY. For the browser end-to-end
-- test: members may read their own profile row (name, is_disabled, role, user_role), as the
-- Clubhouse page does in production. Never run against a project.
ALTER TABLE public.community ADD COLUMN IF NOT EXISTS role text;
ALTER TABLE public.community ADD COLUMN IF NOT EXISTS user_role text;
GRANT SELECT (id, user_id, name, is_disabled, role, user_role) ON public.community TO authenticated;
DROP POLICY IF EXISTS e2e_own_profile ON public.community;
CREATE POLICY e2e_own_profile ON public.community FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
