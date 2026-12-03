-- Fixture: public.product_events as live on 2026-11-29, after 20261129c:
-- columns, the 13-type event check, the two own-row rules, and the table
-- grants (ALL to anon, authenticated and service_role, from Supabase's
-- default privileges; on PostgreSQL 17 ALL also includes MAINTAIN). Plus a
-- stand-in for get_admin_retention_analytics (SECURITY DEFINER, owned by
-- postgres), the only database function that reads the table.
-- Synthetic members only. Throwaway clusters only.
DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE service_role NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
CREATE TABLE public.community (id uuid PRIMARY KEY);
CREATE TABLE public.product_sessions (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
CREATE TABLE public.product_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  community_id uuid REFERENCES public.community(id) ON DELETE SET NULL,
  session_id uuid REFERENCES public.product_sessions(id) ON DELETE SET NULL,
  event_type text NOT NULL,
  entity_type text,
  entity_id uuid,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT product_events_event_type_check CHECK (event_type = ANY (ARRAY[
    'session_started', 'person_viewed', 'connection_requested', 'connection_accepted',
    'opportunity_viewed', 'message_sent', 'reflection_viewed',
    'capability_goal_entered', 'capability_viewed', 'capability_selected',
    'capability_saved', 'capability_tasks_imported', 'capability_outcome_recorded']))
);
ALTER TABLE public.product_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "insert own events" ON public.product_events FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY "select own events" ON public.product_events FOR SELECT TO authenticated USING (user_id = auth.uid());
GRANT ALL ON public.product_events TO anon, authenticated, service_role;
GRANT ALL ON public.product_sessions TO anon, authenticated, service_role;

-- Stand-in for the admin retention report: runs as its owner (postgres).
CREATE FUNCTION public.get_admin_retention_analytics(p_days integer DEFAULT 30) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('events', count(*), 'users', count(DISTINCT user_id))
  FROM public.product_events WHERE occurred_at > now() - make_interval(days => p_days)
$$;
GRANT EXECUTE ON FUNCTION public.get_admin_retention_analytics(integer) TO authenticated;

INSERT INTO auth.users VALUES ('aaaaaaaa-0000-4000-8000-00000000000a'), ('bbbbbbbb-0000-4000-8000-00000000000b');
INSERT INTO public.community VALUES ('cccccccc-0000-4000-8000-00000000000a');
INSERT INTO public.product_events (user_id, event_type) VALUES
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'session_started'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', 'message_sent');
