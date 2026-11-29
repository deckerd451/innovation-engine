-- ============================================================
-- Innovation Engine: store Nearify event presence only while authorized
-- Project: mqbsjlgnsirqsmfnreqd
--
-- ingest_nearify_event_presence() and set_nearify_event_live_presence() are
-- how the Nearify app records a member's event presence here. Neither
-- checked the member's Nearify authorization, so presence kept being stored
-- after a member revoked it (the app pushes presence whenever it still holds
-- a session). Now, unless community_experience_authorizations says
-- 'authorized':
--   - no presence row is created or updated, and nothing becomes live;
--   - a "left" signal still closes an existing row (status left, not live),
--     and turning live off is still allowed -- both only reduce what is held.
-- Callers get success=false with "Nearify authorization is not active"; the
-- app already treats these calls as best-effort. Behaviour for authorized
-- members is unchanged. Grants and settings are unchanged.
--
-- Apply by hand in the SQL Editor (see scripts/check-migrations.js).
-- Idempotent. Rollback:
--   supabase/sql/rollback/20261129g_nearify_presence_requires_authorization_rollback.sql
-- Test: scripts/tests/nearify-presence-authorization-db.sql (in run-db-tests.sh)
-- ============================================================

begin;

do $guard$ begin
  if to_regclass('public.community') is null or to_regclass('public.event_attendees') is not null then
    raise exception 'WRONG PROJECT: this file is for BUILDSPACE (mqbsjlgnsirqsmfnreqd). Nothing was changed.';
  end if;
  if to_regclass('public.community_experience_authorizations') is null then
    raise exception 'community_experience_authorizations not found. Nothing was changed.';
  end if;
end $guard$;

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
  v_authorization TEXT;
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

  -- Nearify presence is stored only while the member's Nearify
  -- authorization is active. Without it (revoked, needs_reconfirmation or
  -- none) nothing new is stored; a "left" signal may still close an existing
  -- row (status left, no longer live) because that only reduces what is held.
  SELECT status INTO v_authorization
  FROM public.community_experience_authorizations
  WHERE community_id = v_community_id AND experience = 'nearify';
  IF v_authorization IS DISTINCT FROM 'authorized' THEN
    IF p_status = 'left' THEN
      UPDATE public.nearify_event_presence
      SET status = 'left', is_live = false, updated_at = now()
      WHERE community_id = v_community_id
        AND nearify_event_id = trim(p_nearify_event_id);
    END IF;
    RETURN jsonb_build_object('success', false, 'error', 'Nearify authorization is not active');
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
  v_authorization TEXT;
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

  -- Becoming live requires an active Nearify authorization; turning live
  -- off is always allowed because it only reduces what is shared.
  IF COALESCE(p_is_live, false) THEN
    SELECT status INTO v_authorization
    FROM public.community_experience_authorizations
    WHERE community_id = v_community_id AND experience = 'nearify';
    IF v_authorization IS DISTINCT FROM 'authorized' THEN
      RETURN jsonb_build_object('success', false, 'error', 'Nearify authorization is not active');
    END IF;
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

do $check$ begin
  if pg_get_functiondef('public.ingest_nearify_event_presence(text,text,timestamp with time zone,text,uuid,uuid,text)'::regprocedure) !~ 'community_experience_authorizations'
     or pg_get_functiondef('public.set_nearify_event_live_presence(text,text,timestamp with time zone,boolean)'::regprocedure) !~ 'community_experience_authorizations' then
    raise exception 'Self-check failed: presence functions do not check authorization. Nothing was changed.';
  end if;
end $check$;

commit;
