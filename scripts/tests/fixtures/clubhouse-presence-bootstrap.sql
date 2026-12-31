-- DISPOSABLE LOCAL DATABASE ONLY. The production surface that
-- 20261215_clubhouse_presence_registry.sql depends on: Supabase roles,
-- auth.uid() from the request claims, the public.community columns it reads,
-- and the deployed private.current_active_community_id() helper, copied
-- verbatim (its pg_get_functiondef md5 is checked against production's in
-- run-db-tests.sh). Synthetic members only. Never run against a Supabase project.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE service_role NOLOGIN BYPASSRLS; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS private;
-- Supabase's own definitions of auth.uid() and auth.jwt().
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                  (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $$;
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT coalesce(nullif(current_setting('request.jwt.claim', true), ''),
                  nullif(current_setting('request.jwt.claims', true), ''))::jsonb $$;
-- The auth.sessions columns the presence check reads (Auth deletes a row at sign-out).
CREATE TABLE IF NOT EXISTS auth.sessions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  not_after timestamptz
);
GRANT USAGE ON SCHEMA auth, public TO authenticated, anon, service_role;
GRANT EXECUTE ON FUNCTION auth.uid(), auth.jwt() TO authenticated, anon, service_role;

-- Supabase grants new public functions to the API roles by default.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.community (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid UNIQUE,
  name text,
  is_disabled boolean DEFAULT false,
  is_hidden boolean DEFAULT false,
  onboarding_completed boolean DEFAULT false,
  profile_completed boolean DEFAULT false,
  user_role text
);
GRANT SELECT ON public.community TO authenticated;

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
REVOKE ALL ON FUNCTION private.current_active_community_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_active_community_id() TO authenticated;

-- A publication like Supabase's, to prove the registry never joins one.
SET client_min_messages = error;
DO $$ BEGIN CREATE PUBLICATION supabase_realtime; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Synthetic members (user ids 1000...0001 to 0008).
INSERT INTO public.community (id, user_id, name, is_disabled, is_hidden, onboarding_completed, profile_completed) VALUES
  ('c0000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'Ada Test',     false, false, true, true),
  ('c0000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'Ben Test',     false, false, true, true),
  ('c0000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000003', 'Cy Disabled',  true,  false, true, true),
  ('c0000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000004', 'Di Hidden',    false, true,  true, true),
  ('c0000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000005', 'Ed Incomplete',false, false, true, false),
  ('c0000000-0000-4000-8000-000000000006', '10000000-0000-4000-8000-000000000006', E'  　 ', false, false, true, true),
  ('c0000000-0000-4000-8000-000000000007', '10000000-0000-4000-8000-000000000007', 'Flo Test',     false, false, true, true),
  ('c0000000-0000-4000-8000-000000000008', '10000000-0000-4000-8000-000000000008', '<b>Gus</b>',   false, false, true, true)
ON CONFLICT (id) DO NOTHING;

-- One live session per synthetic member (session id = user id, for brevity).
INSERT INTO auth.sessions (id, user_id) SELECT user_id, user_id FROM public.community WHERE user_id IS NOT NULL ON CONFLICT (id) DO NOTHING;
