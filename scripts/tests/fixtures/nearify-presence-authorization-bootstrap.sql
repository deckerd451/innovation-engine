-- Fixture: Nearify presence ingestion as live on 2026-11-29 (function
-- definitions byte-identical to production; md5 947b67db... and a22336c1...).
-- Synthetic members only. Throwaway clusters only.
DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE service_role NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
CREATE TABLE public.community (id uuid PRIMARY KEY, user_id uuid, name text);
CREATE TABLE public.nearify_identity_map (community_id uuid REFERENCES public.community(id), nearify_user_id text);
CREATE TABLE public.community_experience_authorizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), community_id uuid REFERENCES public.community(id) ON DELETE CASCADE,
  experience text, status text CHECK (status = ANY (ARRAY['authorized','needs_reconfirmation','revoked'])),
  authorized_at timestamptz, revoked_at timestamptz, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
  CONSTRAINT cea_community_experience_unique UNIQUE (community_id, experience));
CREATE TABLE public.nearify_event_presence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), community_id uuid REFERENCES public.community(id) ON DELETE CASCADE,
  nearify_event_id text, event_name text, event_starts_at timestamptz,
  status text DEFAULT 'joined' CHECK (status = ANY (ARRAY['joined','left'])),
  last_seen_at timestamptz DEFAULT now(), created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
  is_live boolean DEFAULT false, CONSTRAINT nep_community_event_unique UNIQUE (community_id, nearify_event_id));
ALTER TABLE public.nearify_event_presence ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.ingest_nearify_event_presence(p_nearify_event_id text, p_event_name text DEFAULT NULL::text, p_event_starts_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_status text DEFAULT 'joined'::text, p_from_community_id uuid DEFAULT NULL::uuid, p_from_auth_user_id uuid DEFAULT NULL::uuid, p_from_nearify_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_community_id UUID;
  v_row_id       UUID;
  v_created      BOOLEAN := false;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to update event participation' USING ERRCODE = '42501';
  END IF;

  IF p_nearify_event_id IS NULL OR trim(p_nearify_event_id) = '' THEN
    RETURN jsonb_build_object('success', false, 'error', 'nearify_event_id is required');
  END IF;

  IF p_status IS NULL OR p_status NOT IN ('joined', 'left') THEN
    RETURN jsonb_build_object('success', false, 'error', 'status must be joined or left');
  END IF;

  -- Identity parameters remain for native-client compatibility, but are
  -- assertions only. Resolve the actor exclusively from the signed-in session.
  SELECT id INTO v_community_id
  FROM public.community WHERE user_id = auth.uid() LIMIT 1;
  IF v_community_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'No community profile found for current user');
  END IF;

  IF (p_from_community_id IS NOT NULL AND p_from_community_id <> v_community_id)
     OR (p_from_auth_user_id IS NOT NULL AND p_from_auth_user_id <> auth.uid())
     OR (p_from_nearify_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.nearify_identity_map nim
       WHERE nim.community_id = v_community_id
         AND lower(nim.nearify_user_id) = lower(trim(p_from_nearify_id))
     )) THEN
    RAISE EXCEPTION 'Identity does not match signed-in member' USING ERRCODE = '42501';
  END IF;

  INSERT INTO nearify_event_presence (
    community_id, nearify_event_id, event_name, event_starts_at, status, last_seen_at, updated_at
  ) VALUES (
    v_community_id, trim(p_nearify_event_id), p_event_name, p_event_starts_at, p_status, now(), now()
  )
  ON CONFLICT (community_id, nearify_event_id) DO UPDATE
    SET status          = EXCLUDED.status,
        event_name      = COALESCE(EXCLUDED.event_name, nearify_event_presence.event_name),
        event_starts_at = COALESCE(EXCLUDED.event_starts_at, nearify_event_presence.event_starts_at),
        last_seen_at    = now(),
        updated_at      = now()
  RETURNING id, (xmax = 0)
  INTO v_row_id, v_created;

  RETURN jsonb_build_object(
    'success',      true,
    'community_id', v_community_id,
    'presence_id',  v_row_id,
    'status',       p_status,
    'created',      v_created
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_nearify_event_live_presence(p_nearify_event_id text, p_event_name text DEFAULT NULL::text, p_event_starts_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_is_live boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_community_id UUID;
  v_row_id UUID;
  v_status TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Authentication required');
  END IF;
  IF p_nearify_event_id IS NULL OR trim(p_nearify_event_id) = '' THEN
    RETURN jsonb_build_object('success', false, 'error', 'nearify_event_id is required');
  END IF;

  SELECT id INTO v_community_id
  FROM public.community
  WHERE user_id = auth.uid()
  LIMIT 1;

  IF v_community_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'No linked community profile found');
  END IF;

  SELECT status INTO v_status
  FROM public.nearify_event_presence
  WHERE community_id = v_community_id
    AND nearify_event_id = trim(p_nearify_event_id)
  FOR UPDATE;

  IF v_status IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Event commitment not found');
  END IF;
  IF p_is_live AND v_status <> 'joined' THEN
    RETURN jsonb_build_object('success', false, 'error', 'A left event cannot become live without rejoining');
  END IF;

  UPDATE public.nearify_event_presence
  SET is_live = COALESCE(p_is_live, false),
      event_name = COALESCE(p_event_name, event_name),
      event_starts_at = COALESCE(p_event_starts_at, event_starts_at),
      last_seen_at = now(),
      updated_at = now()
  WHERE community_id = v_community_id
    AND nearify_event_id = trim(p_nearify_event_id)
  RETURNING id INTO v_row_id;

  RETURN jsonb_build_object(
    'success', true,
    'community_id', v_community_id,
    'presence_id', v_row_id,
    'is_live', COALESCE(p_is_live, false),
    'status', v_status
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.ingest_nearify_event_presence(text,text,timestamp with time zone,text,uuid,uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_nearify_event_live_presence(text,text,timestamp with time zone,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ingest_nearify_event_presence(text,text,timestamp with time zone,text,uuid,uuid,text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_nearify_event_live_presence(text,text,timestamp with time zone,boolean) TO authenticated, service_role;

-- Members by Nearify authorization: Ann authorized, Rev revoked, Rec needs
-- reconfirmation, Non never authorized. Each is live at event ev1.
INSERT INTO public.community VALUES
  ('c0000000-0000-4000-8000-0000000000a1', 'a0000000-0000-4000-8000-0000000000a1', 'Ann'),
  ('c0000000-0000-4000-8000-0000000000a2', 'a0000000-0000-4000-8000-0000000000a2', 'Rev'),
  ('c0000000-0000-4000-8000-0000000000a3', 'a0000000-0000-4000-8000-0000000000a3', 'Rec'),
  ('c0000000-0000-4000-8000-0000000000a4', 'a0000000-0000-4000-8000-0000000000a4', 'Non');
INSERT INTO public.community_experience_authorizations (community_id, experience, status) VALUES
  ('c0000000-0000-4000-8000-0000000000a1', 'nearify', 'authorized'),
  ('c0000000-0000-4000-8000-0000000000a2', 'nearify', 'revoked'),
  ('c0000000-0000-4000-8000-0000000000a3', 'nearify', 'needs_reconfirmation');
INSERT INTO public.nearify_event_presence (community_id, nearify_event_id, event_name, status, is_live)
  SELECT id, 'ev1', 'Hack Night', 'joined', true FROM public.community;
