-- THROWAWAY LOCAL SUPABASE STACK ONLY. Loaded after
-- ../clubhouse-presence/stack-fixtures.sql. The one further production object
-- the social migration depends on: private.is_admin(), verbatim from
-- production (read-only, 14 Dec 2026). Never run against a project.
CREATE OR REPLACE FUNCTION private.is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.community AS c
    WHERE c.user_id = (SELECT auth.uid())
      AND c.user_role = 'Admin'
      AND COALESCE(c.is_disabled, false) = false
  );
$function$;
REVOKE ALL ON FUNCTION private.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_admin() TO authenticated;
GRANT USAGE ON SCHEMA private TO authenticated;
