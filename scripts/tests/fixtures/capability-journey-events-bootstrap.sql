-- Fixture: product_events as live on 2026-11-29 (constraint and policies from
-- 20260820_retention_instrumentation.sql, matching the live catalog).
-- Synthetic test member only. Throwaway clusters only.
DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE service_role NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
CREATE TABLE public.community (id uuid PRIMARY KEY);
CREATE TABLE public.product_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  community_id uuid REFERENCES public.community(id) ON DELETE SET NULL,
  session_id uuid,
  event_type text NOT NULL,
  entity_type text,
  entity_id uuid,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT product_events_event_type_check CHECK (event_type IN (
    'session_started', 'person_viewed', 'connection_requested', 'connection_accepted',
    'opportunity_viewed', 'message_sent', 'reflection_viewed'))
);
ALTER TABLE public.product_events ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON public.product_events TO authenticated;
CREATE POLICY "insert own events" ON public.product_events FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY "select own events" ON public.product_events FOR SELECT TO authenticated USING (user_id = auth.uid());
INSERT INTO auth.users VALUES ('aaaaaaaa-0000-4000-8000-00000000000a'), ('bbbbbbbb-0000-4000-8000-00000000000b');
INSERT INTO public.community VALUES ('cccccccc-0000-4000-8000-00000000000a');
INSERT INTO public.product_events (user_id, event_type) VALUES ('aaaaaaaa-0000-4000-8000-00000000000a', 'session_started');
