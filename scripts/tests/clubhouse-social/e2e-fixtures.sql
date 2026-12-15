-- THROWAWAY LOCAL STACK / SCRATCH DATABASE ONLY. For the browser end-to-end
-- test: members may read their own profile row (name, is_disabled), as the
-- Clubhouse page does in production. Never run against a project.
GRANT SELECT (id, user_id, name, is_disabled) ON public.community TO authenticated;
DROP POLICY IF EXISTS e2e_own_profile ON public.community;
CREATE POLICY e2e_own_profile ON public.community FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
