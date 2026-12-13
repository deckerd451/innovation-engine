-- Only in run-db-tests.sh's throwaway cluster. No real identities or messages.
ALTER TABLE community ADD COLUMN is_disabled boolean DEFAULT false;
ALTER TABLE community ADD COLUMN user_role text DEFAULT 'Member';
ALTER TABLE community ADD COLUMN onboarding_completed boolean DEFAULT false;
ALTER TABLE community ADD COLUMN profile_completed boolean DEFAULT false;
INSERT INTO community (id, user_id, name, is_disabled, user_role)
SELECT md5('profile-' || n)::uuid, md5('auth-' || n)::uuid,
       'Person ' || n, n = 2, CASE WHEN n = 3 THEN 'Admin' ELSE 'Member' END
FROM generate_series(1,3) n;
UPDATE community SET onboarding_completed=true, profile_completed=true;

-- Minimal private helper equivalents for the policy DDL in buildspace_schema.sql.
CREATE SCHEMA private;
GRANT USAGE ON SCHEMA private TO authenticated;
CREATE FUNCTION private.current_active_community_id() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT id FROM public.community WHERE user_id = (SELECT auth.uid())
    AND NOT coalesce(is_disabled,false) LIMIT 1
$$;
CREATE FUNCTION private.current_active_community_name() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT name FROM public.community WHERE id = private.current_active_community_id()
$$;
CREATE FUNCTION private.is_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT FROM public.community
    WHERE id = private.current_active_community_id() AND user_role = 'Admin')
$$;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA private FROM PUBLIC;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA private TO authenticated;

-- Stubs required only by the November presence and BBS migration.
CREATE TABLE presence_sessions ();
CREATE TABLE bbs_online ();
CREATE TABLE bbs_presence ();
