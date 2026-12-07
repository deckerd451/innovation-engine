-- DISPOSABLE LOCAL DATABASE ONLY. Never run this against a Supabase project.
--
-- Fourth part of the baseline for 20261207b (after the three
-- *-prod-baseline.sql files and the helpers): the Nearify objects that
-- migration reads, as production had them on 2026-12-07.
--   - community_experience_authorizations (columns and checks as in
--     supabase/sql/community_experience_authorizations.sql);
--   - nearify_event_presence with its own-rows SELECT policy only (the
--     co-attendee policy was not in production on 2026-12-07);
--   - get_nearify_event_recommendations(text, integer): a stand-in carrying
--     the two authorization gates the migration checks for, with no EXECUTE
--     for authenticated, as in production. Its scoring is not under test.
-- Used by run-authz-db.sh section 8.

CREATE TABLE IF NOT EXISTS public.community_experience_authorizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  community_id uuid REFERENCES public.community(id) ON DELETE CASCADE,
  experience text,
  status text CHECK (status = ANY (ARRAY['authorized','needs_reconfirmation','revoked'])),
  authorized_at timestamptz, revoked_at timestamptz,
  created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
  CONSTRAINT cea_community_experience_unique UNIQUE (community_id, experience));
ALTER TABLE public.community_experience_authorizations ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.nearify_event_presence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  community_id uuid REFERENCES public.community(id) ON DELETE CASCADE,
  nearify_event_id text, event_name text, event_starts_at timestamptz,
  status text DEFAULT 'joined' CHECK (status = ANY (ARRAY['joined','left'])),
  is_live boolean DEFAULT false,
  CONSTRAINT nep_community_event_unique UNIQUE (community_id, nearify_event_id));
ALTER TABLE public.nearify_event_presence ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can view their own event presence" ON public.nearify_event_presence;
CREATE POLICY "Users can view their own event presence" ON public.nearify_event_presence
  FOR SELECT TO authenticated
  USING (community_id IN (SELECT community.id FROM community WHERE community.user_id = auth.uid()));
GRANT SELECT ON public.nearify_event_presence TO authenticated;

CREATE OR REPLACE FUNCTION public.get_nearify_event_recommendations(p_nearify_event_id text, p_limit integer DEFAULT 3)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_community_id  uuid;
  v_caller_status text;
BEGIN
  SELECT id INTO v_community_id FROM community WHERE user_id = auth.uid() LIMIT 1;
  SELECT status INTO v_caller_status FROM community_experience_authorizations
  WHERE community_id = v_community_id AND experience = 'nearify';
  IF v_caller_status IS NULL OR v_caller_status = 'revoked' THEN
    RETURN jsonb_build_object('success', true, 'recommendations', '[]'::jsonb);
  END IF;
  RETURN jsonb_build_object('success', true, 'recommendations', COALESCE((
    SELECT jsonb_agg(p.community_id)
    FROM nearify_event_presence p
    JOIN community_experience_authorizations cea
      ON cea.community_id = p.community_id AND cea.experience = 'nearify' AND cea.status = 'authorized'
    WHERE p.nearify_event_id = p_nearify_event_id AND p.is_live AND p.community_id <> v_community_id), '[]'::jsonb));
END;
$$;
REVOKE ALL ON FUNCTION public.get_nearify_event_recommendations(text, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_nearify_event_recommendations(text, integer) FROM anon, authenticated;
