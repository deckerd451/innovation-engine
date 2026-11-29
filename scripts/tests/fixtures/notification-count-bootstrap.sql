-- Fixture: get_unread_notification_count as live on 2026-11-29 (body and
-- execute privilege copied from the live catalog). Synthetic test members and
-- notifications only. Throwaway clusters only.
DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE service_role NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
CREATE TABLE public.community (id uuid PRIMARY KEY);
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, read boolean NOT NULL DEFAULT false);
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION public.get_unread_notification_count(user_id_param uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
  count INTEGER;
BEGIN
  SELECT COUNT(*)::INTEGER INTO count
  FROM notifications
  WHERE user_id = user_id_param AND read = false;

  RETURN COALESCE(count, 0);
END;
$function$;
REVOKE ALL ON FUNCTION public.get_unread_notification_count(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_unread_notification_count(uuid) TO authenticated, service_role;

-- Test member A (2 unread, 1 read) and test member B (3 unread).
INSERT INTO public.community VALUES ('aaaaaaaa-0000-4000-8000-00000000000a'), ('bbbbbbbb-0000-4000-8000-00000000000b');
INSERT INTO public.notifications (user_id, read) VALUES
  ('aaaaaaaa-0000-4000-8000-00000000000a', false), ('aaaaaaaa-0000-4000-8000-00000000000a', false),
  ('aaaaaaaa-0000-4000-8000-00000000000a', true),
  ('bbbbbbbb-0000-4000-8000-00000000000b', false), ('bbbbbbbb-0000-4000-8000-00000000000b', false),
  ('bbbbbbbb-0000-4000-8000-00000000000b', false);
