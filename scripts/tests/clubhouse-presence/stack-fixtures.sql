-- THROWAWAY LOCAL SUPABASE STACK ONLY (supabase start on a CI runner).
-- The production objects the Clubhouse presence migrations depend on: the
-- public.community columns they read and the deployed
-- private.current_active_community_id() helper, verbatim. Members are created
-- by the integration script through local Auth. Never run against a project.
CREATE SCHEMA IF NOT EXISTS private;
CREATE TABLE IF NOT EXISTS public.community (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid UNIQUE REFERENCES auth.users (id) ON DELETE CASCADE,
  name text,
  is_disabled boolean DEFAULT false,
  is_hidden boolean DEFAULT false,
  onboarding_completed boolean DEFAULT false,
  profile_completed boolean DEFAULT false,
  user_role text
);
ALTER TABLE public.community ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.community FROM anon, authenticated;

CREATE OR REPLACE FUNCTION private.current_active_community_id()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT c.id
  FROM public.community AS c
  WHERE c.user_id = (SELECT auth.uid())
    AND COALESCE(c.is_disabled, false) = false
  LIMIT 1;
$function$;
REVOKE ALL ON FUNCTION private.current_active_community_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.current_active_community_id() TO authenticated;
