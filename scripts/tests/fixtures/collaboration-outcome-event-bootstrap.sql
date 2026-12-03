-- Fixture: public.product_events as live on 2026-11-29 (after 20261129c):
-- columns, the 13-value allow-list (its only check constraint), the two
-- own-row rules and the table grants; plus connections between synthetic
-- members (Ana-Bob is Ana's; Bob-Cy is not). Throwaway clusters only.
DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE service_role NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
CREATE TABLE public.community (id uuid PRIMARY KEY, user_id uuid UNIQUE);
CREATE TABLE public.connections (id uuid PRIMARY KEY, from_user_id uuid, to_user_id uuid, status text, context_outcome text);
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
    'opportunity_viewed', 'message_sent', 'reflection_viewed',
    'capability_goal_entered', 'capability_viewed', 'capability_selected',
    'capability_saved', 'capability_tasks_imported', 'capability_outcome_recorded'))
);
ALTER TABLE public.product_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "insert own events" ON public.product_events FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY "select own events" ON public.product_events FOR SELECT TO authenticated USING (user_id = auth.uid());
GRANT ALL ON public.product_events TO anon, authenticated, service_role;

INSERT INTO auth.users VALUES ('aaaaaaaa-0000-4000-8000-00000000000a'), ('bbbbbbbb-0000-4000-8000-00000000000b'), ('cccccccc-0000-4000-8000-00000000000c');
INSERT INTO public.community VALUES
  ('a1000000-0000-4000-8000-00000000000a', 'aaaaaaaa-0000-4000-8000-00000000000a'),
  ('b1000000-0000-4000-8000-00000000000b', 'bbbbbbbb-0000-4000-8000-00000000000b'),
  ('c1000000-0000-4000-8000-00000000000c', 'cccccccc-0000-4000-8000-00000000000c');
INSERT INTO public.connections VALUES
  ('ab000000-0000-4000-8000-0000000000ab', 'a1000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000b', 'accepted', 'learned_something'),
  ('bc000000-0000-4000-8000-0000000000bc', 'b1000000-0000-4000-8000-00000000000b', 'c1000000-0000-4000-8000-00000000000c', 'accepted', NULL);
INSERT INTO public.product_events (user_id, event_type, entity_type, entity_id) VALUES
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'person_viewed', 'person', 'b1000000-0000-4000-8000-00000000000b');
