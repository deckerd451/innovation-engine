-- DISPOSABLE LOCAL DATABASE ONLY. The Supabase surface the hackathon
-- projects migration expects: roles, auth.uid(), pgcrypto in schema
-- extensions, private.is_admin() as in production, and community.
-- Never run this against a Supabase project.
\set ON_ERROR_STOP 1
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS private;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth, public, private TO authenticated, anon;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated, anon;
CREATE TABLE public.community (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, name text, email text,
  user_role text, is_disabled boolean, is_hidden boolean, created_at timestamptz DEFAULT now());
GRANT SELECT (id, user_id, name) ON public.community TO authenticated;
-- As deployed (checked 2026-12-07).
CREATE FUNCTION private.is_admin()
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.community AS c
    WHERE c.user_id = (SELECT auth.uid())
      AND c.user_role = 'Admin'
      AND COALESCE(c.is_disabled, false) = false
  );
$function$;
GRANT EXECUTE ON FUNCTION private.is_admin() TO authenticated;
-- Members: an admin, two teammates (Ana, Ben), an outsider (Cy), a disabled
-- member (Dee) and a hidden member (Eve).
INSERT INTO public.community (id, user_id, name, email, user_role, is_disabled, is_hidden) VALUES
  ('a0000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'Admin Owner', 'admin@example.test', 'Admin', false, false),
  ('a0000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'Ana Team', 'ana@example.test', 'Member', false, false),
  ('a0000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000003', 'Ben Team', 'ben@example.test', 'Member', false, false),
  ('a0000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000004', 'Cy Outside', 'cy@example.test', 'Member', false, false),
  ('a0000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000005', 'Dee Disabled', 'dee@example.test', 'Admin', true, false),
  ('a0000000-0000-4000-8000-000000000006', '10000000-0000-4000-8000-000000000006', 'Eve Hidden', 'eve@example.test', 'Member', false, true);
