-- Separate Nearify permissions (Phase 3 of the Nearify x Innovation Engine
-- review, 2026-12-07; defaults approved by the owner the same day).
--
-- Until now one status ('authorized') meant everything: linked, Nearify may
-- send activity to Innovation Engine, Innovation Engine may help in Nearify,
-- and the member may be shown to other members. Linking stays as it is
-- (status). Three choices are added to the member's own Nearify row in
-- community_experience_authorizations, each independently revocable:
--
--   share_presence  "Share my Nearify activity with Innovation Engine":
--                   event check-ins and live status are stored, and People
--                   you met is shown to the member.
--   use_context     "Use my Innovation Engine profile to help me in Nearify":
--                   recommendations, live signals, relationship enrichment
--                   and between-events intelligence are served to the member.
--                   Recommendations also need share_presence (they start
--                   from the member's own live check-in).
--   discoverable    "Let Nearify show me to other members": the member can be
--                   a candidate in other members' recommendations, live
--                   signals, enrichment, between-events intelligence and
--                   People you met.
--   choices_confirmed_at  when the member last chose; NULL means Innovation
--                   Engine asks them once.
--
-- Defaults (owner decision, 2026-12-07): existing links keep use_context
-- only and are asked once about share_presence and discoverable. A new link,
-- or a link after Disconnect, starts the same way. Re-linking an active link
-- keeps the member's choices.
--
-- Effect on today's links: until a member opts in, nothing new from Nearify
-- is stored for them, they are not shown to others, and recommendations
-- return empty for them. Existing check-ins are kept but not used; turning
-- share_presence off later deletes the member's check-ins, as Disconnect does.
--
-- New RPCs (members only): get_nearify_permissions(),
-- set_nearify_permissions(share_presence, use_context, discoverable).
-- New helper: nearify_scope_allowed(community_id, scope), not executable by
-- members. get_nearify_authorization_status and reconfirm are unchanged.
--
-- Eight functions are replaced with their production text plus the scope
-- checks only. Guarded: stops, changing nothing, unless each deployed
-- definition is production's of 2026-12-07 (md5 below) or already this
-- migration's.
--
-- Rollback: supabase/sql/rollback/20261207d_nearify_separate_permissions_rollback.sql
-- (restores all eight byte for byte, removes the new RPCs, helper and
-- columns; members' choices are lost). Idempotent.

BEGIN;

DO $$
DECLARE
  r record;
  v_def text;
BEGIN
  IF to_regclass('public.community_experience_authorizations') IS NULL
     OR to_regclass('public.nearify_event_presence') IS NULL THEN
    RAISE EXCEPTION 'Nearify tables are missing; not applying';
  END IF;
  FOR r IN SELECT * FROM (VALUES
    ('link_nearify_account(text)', 'f1fe887cc68aeee009360d3b9c4a4a41'),
    ('ingest_nearify_event_presence(text,text,timestamp with time zone,text,uuid,uuid,text)', '208ab5f26ef517265f3e0f8283de6e14'),
    ('set_nearify_event_live_presence(text,text,timestamp with time zone,boolean)', '8df5b351601b90de172da94cf3bbac82'),
    ('get_nearify_event_peers()', '043be19c968eee91750cdee1c8876179'),
    ('get_nearify_event_recommendations(text,integer)', '61c2f597737c2ccc22319046e3bc66cb'),
    ('get_nearify_live_attendee_signals(text[])', '64c058d37ab192e41d5c045934634be3'),
    ('get_nearify_relationship_enrichment(text[])', '978034e7382c442c63a236d4d64c8ad8'),
    ('get_nearify_between_intelligence(text[])', 'ca63f328fb6b800236b4eb8f07358e77')
  ) AS t(fn, md5) LOOP
    IF to_regprocedure('public.' || r.fn) IS NULL THEN
      RAISE EXCEPTION '% is missing; not applying', r.fn;
    END IF;
    v_def := pg_get_functiondef(('public.' || r.fn)::regprocedure);
    IF md5(v_def) <> r.md5 AND v_def NOT LIKE '%nearify_scope_allowed%' AND v_def NOT LIKE '%choices_confirmed_at%' THEN
      RAISE EXCEPTION '% is not the reviewed definition (md5 %); not applying', r.fn, md5(v_def);
    END IF;
  END LOOP;
END $$;

-- Columns, added and backfilled once (a re-run never resets choices).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
                 AND table_name = 'community_experience_authorizations' AND column_name = 'share_presence') THEN
    ALTER TABLE public.community_experience_authorizations
      ADD COLUMN share_presence boolean NOT NULL DEFAULT false,
      ADD COLUMN use_context boolean NOT NULL DEFAULT false,
      ADD COLUMN discoverable boolean NOT NULL DEFAULT false,
      ADD COLUMN choices_confirmed_at timestamptz;
    UPDATE public.community_experience_authorizations
    SET use_context = true
    WHERE experience = 'nearify' AND status IN ('authorized', 'needs_reconfirmation');
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.nearify_scope_allowed(p_community_id uuid, p_scope text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT COALESCE((
    SELECT CASE p_scope
             WHEN 'share_presence' THEN a.share_presence
             WHEN 'use_context'    THEN a.use_context
             WHEN 'discoverable'   THEN a.discoverable
           END
    FROM community_experience_authorizations a
    WHERE a.community_id = p_community_id AND a.experience = 'nearify'
  ), false);
$function$;
REVOKE ALL ON FUNCTION public.nearify_scope_allowed(uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_nearify_permissions()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_community_id uuid;
  v_row community_experience_authorizations%ROWTYPE;
BEGIN
  SELECT id INTO v_community_id FROM community WHERE user_id = auth.uid() LIMIT 1;
  IF v_community_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'No community profile found');
  END IF;
  SELECT * INTO v_row FROM community_experience_authorizations
  WHERE community_id = v_community_id AND experience = 'nearify';
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', true, 'status', 'none',
      'share_presence', false, 'use_context', false, 'discoverable', false, 'choices_confirmed', false);
  END IF;
  RETURN jsonb_build_object('success', true, 'status', v_row.status,
    'share_presence', v_row.share_presence, 'use_context', v_row.use_context,
    'discoverable', v_row.discoverable, 'choices_confirmed', v_row.choices_confirmed_at IS NOT NULL);
END;
$function$;
REVOKE ALL ON FUNCTION public.get_nearify_permissions() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_nearify_permissions() TO authenticated;

-- NULL leaves a choice as it is. Only while linked (authorized or asked to
-- reconfirm). Turning share_presence off deletes the member's own
-- check-ins, as Disconnect does.
CREATE OR REPLACE FUNCTION public.set_nearify_permissions(
  p_share_presence boolean DEFAULT NULL,
  p_use_context boolean DEFAULT NULL,
  p_discoverable boolean DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_community_id uuid;
  v_status text;
  v_removed int := 0;
BEGIN
  SELECT id INTO v_community_id FROM community WHERE user_id = auth.uid() LIMIT 1;
  IF v_community_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'No community profile found');
  END IF;
  SELECT status INTO v_status FROM community_experience_authorizations
  WHERE community_id = v_community_id AND experience = 'nearify'
  FOR UPDATE;
  IF v_status IS NULL OR v_status NOT IN ('authorized', 'needs_reconfirmation') THEN
    RETURN jsonb_build_object('success', false, 'error', 'Nearify is not connected');
  END IF;

  UPDATE community_experience_authorizations
  SET share_presence = COALESCE(p_share_presence, share_presence),
      use_context    = COALESCE(p_use_context, use_context),
      discoverable   = COALESCE(p_discoverable, discoverable),
      choices_confirmed_at = now(),
      updated_at     = now()
  WHERE community_id = v_community_id AND experience = 'nearify';

  IF p_share_presence IS FALSE THEN
    DELETE FROM nearify_event_presence WHERE community_id = v_community_id;
    GET DIAGNOSTICS v_removed = ROW_COUNT;
  END IF;

  RETURN public.get_nearify_permissions() || jsonb_build_object('presence_removed', v_removed);
END;
$function$;
REVOKE ALL ON FUNCTION public.set_nearify_permissions(boolean, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_nearify_permissions(boolean, boolean, boolean) TO authenticated;

-- link_nearify_account: production text plus the scope checks.
CREATE OR REPLACE FUNCTION public.link_nearify_account(
  p_nearify_user_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_community_id UUID;
  v_existing_id  TEXT;
BEGIN
  IF p_nearify_user_id IS NULL OR trim(p_nearify_user_id) = '' THEN
    RETURN jsonb_build_object('success', false, 'error', 'nearify_user_id is required');
  END IF;

  SELECT id INTO v_community_id
  FROM community
  WHERE user_id = auth.uid()
  LIMIT 1;

  IF v_community_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'No community profile found for current user');
  END IF;

  SELECT nearify_user_id INTO v_existing_id
  FROM nearify_identity_map
  WHERE community_id = v_community_id
  LIMIT 1;

  IF v_existing_id IS NOT NULL AND v_existing_id <> trim(p_nearify_user_id) THEN
    RETURN jsonb_build_object('success', false, 'error', 'already_linked_to_different_identity');
  END IF;

  INSERT INTO nearify_identity_map (community_id, nearify_user_id, linked_at, updated_at)
  VALUES (v_community_id, trim(p_nearify_user_id), now(), now())
  ON CONFLICT (community_id) DO UPDATE
    SET nearify_user_id = trim(p_nearify_user_id),
        updated_at      = now();

  -- A new link, or a link after Disconnect, starts with the narrow default:
  -- only "use my Innovation Engine profile to help me in Nearify". Sharing
  -- Nearify activity and appearing to others stay off until the member
  -- chooses them (set_nearify_permissions). Re-linking an active link keeps
  -- the member's choices.
  INSERT INTO community_experience_authorizations
    (community_id, experience, status, authorized_at, updated_at,
     share_presence, use_context, discoverable, choices_confirmed_at)
  VALUES (v_community_id, 'nearify', 'authorized', now(), now(), false, true, false, NULL)
  ON CONFLICT (community_id, experience) DO UPDATE
    SET share_presence = CASE WHEN community_experience_authorizations.status = 'revoked' THEN false ELSE community_experience_authorizations.share_presence END,
        use_context    = CASE WHEN community_experience_authorizations.status = 'revoked' THEN true  ELSE community_experience_authorizations.use_context END,
        discoverable   = CASE WHEN community_experience_authorizations.status = 'revoked' THEN false ELSE community_experience_authorizations.discoverable END,
        choices_confirmed_at = CASE WHEN community_experience_authorizations.status = 'revoked' THEN NULL ELSE community_experience_authorizations.choices_confirmed_at END,
        status        = 'authorized',
        authorized_at = now(),
        revoked_at    = NULL,
        updated_at    = now();

  RETURN jsonb_build_object(
    'success',          true,
    'community_id',     v_community_id,
    'nearify_user_id',  trim(p_nearify_user_id)
  );
END;
$$;

-- ingest_nearify_event_presence: production text plus the scope checks.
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
  IF v_authorization IS DISTINCT FROM 'authorized'
     OR NOT public.nearify_scope_allowed(v_community_id, 'share_presence') THEN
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

-- set_nearify_event_live_presence: production text plus the scope checks.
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
    IF v_authorization IS DISTINCT FROM 'authorized'
       OR NOT public.nearify_scope_allowed(v_community_id, 'share_presence') THEN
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

-- get_nearify_event_peers: production text plus the scope checks.
CREATE OR REPLACE FUNCTION public.get_nearify_event_peers()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_community_id  UUID;
  v_caller_status TEXT;
  v_result        JSONB;
BEGIN
  -- Resolve current user's community ID
  SELECT id INTO v_community_id
  FROM community
  WHERE user_id = auth.uid()
  LIMIT 1;

  IF v_community_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'No community profile found');
  END IF;

  -- Caller-side Nearify authorization, as in the other Nearify read RPCs:
  -- revoked or never linked sees nothing (the normal empty shape).
  SELECT status INTO v_caller_status
  FROM community_experience_authorizations
  WHERE community_id = v_community_id AND experience = 'nearify';
  IF v_caller_status IS NULL OR v_caller_status = 'revoked'
     OR NOT public.nearify_scope_allowed(v_community_id, 'share_presence') THEN
    RETURN jsonb_build_object('success', true, 'community_id', v_community_id, 'events', '[]'::jsonb);
  END IF;

  -- Build event → peers structure
  WITH my_edges AS (
    SELECT
      ie.id          AS edge_id,
      CASE
        WHEN ie.from_user_id = v_community_id THEN ie.to_user_id
        ELSE ie.from_user_id
      END            AS peer_id,
      ie.status,
      ie.confidence,
      ie.created_at  AS interacted_at,
      ie.meta->>'event_id'    AS event_id,
      ie.meta->>'event_name'  AS event_name,
      ie.meta->>'signal_type' AS signal_type,
      (ie.meta->>'occurred_at') AS occurred_at
    FROM interaction_edges ie
    WHERE (ie.from_user_id = v_community_id OR ie.to_user_id = v_community_id)
      AND ie.status NOT IN ('ignored', 'blocked')
  ),
  -- Only peers whose own Nearify authorization is active. A member who
  -- disconnected Nearify disappears from everyone's People you met.
  authorized_edges AS (
    SELECT e.*
    FROM my_edges e
    WHERE EXISTS (
            SELECT 1 FROM community_experience_authorizations a
            WHERE a.community_id = e.peer_id
              AND a.experience = 'nearify'
              AND a.status = 'authorized'
              AND a.discoverable)
  ),
  -- A member hidden from discovery appears only to their accepted
  -- connections: nobody else gets their name, bio, photo, profile id, edge
  -- id or the events they were at. The encounters themselves are kept.
  visible_edges AS (
    SELECT e.*
    FROM authorized_edges e
    WHERE NOT EXISTS (
            SELECT 1 FROM community h
            WHERE h.id = e.peer_id AND h.is_hidden IS TRUE)
       OR EXISTS (
            SELECT 1 FROM connections k
            WHERE k.status = 'accepted'
              AND ((k.from_user_id = v_community_id AND k.to_user_id = e.peer_id)
                OR (k.to_user_id = v_community_id AND k.from_user_id = e.peer_id)))
  ),
  -- One row per (event_group, peer) — keep best edge (QR > BLE, then highest confidence)
  best_edges AS (
    SELECT DISTINCT ON (COALESCE(event_id, 'unknown'), peer_id)
      edge_id, peer_id, status, confidence, interacted_at,
      event_id, event_name, signal_type, occurred_at
    FROM visible_edges
    ORDER BY
      COALESCE(event_id, 'unknown'),
      peer_id,
      CASE WHEN signal_type = 'qr_confirmed' THEN 0 ELSE 1 END,
      confidence DESC NULLS LAST
  ),
  peer_profiles AS (
    SELECT
      e.edge_id,
      e.peer_id,
      e.status,
      e.confidence,
      e.interacted_at,
      e.event_id,
      COALESCE(e.event_name, 'Nearify Event') AS event_name,
      COALESCE(e.signal_type, 'proximity')    AS signal_type,
      COALESCE(e.occurred_at::text, e.interacted_at::text) AS occurred_at,
      c.name        AS full_name,
      regexp_split_to_array(btrim(c.name), '\s+') AS name_parts,
      c.image_url,
      c.bio,
      EXISTS (
        SELECT 1 FROM connections k
        WHERE k.status = 'accepted'
          AND ((k.from_user_id = v_community_id AND k.to_user_id = e.peer_id)
            OR (k.to_user_id = v_community_id AND k.from_user_id = e.peer_id))
      ) AS is_connected
    FROM best_edges e
    LEFT JOIN community c ON c.id = e.peer_id
  ),
  -- Full name, photo URL and bio for accepted connections only; everyone
  -- else is "First L." (as search, Explore and the profile preview show
  -- people the member is not connected to).
  shown_profiles AS (
    SELECT
      p.*,
      CASE
        WHEN p.is_connected THEN p.full_name
        WHEN p.full_name IS NULL OR btrim(p.full_name) = '' THEN NULL
        WHEN array_length(p.name_parts, 1) < 2 THEN p.name_parts[1]
        ELSE p.name_parts[1] || ' ' || left(p.name_parts[array_length(p.name_parts, 1)], 1) || '.'
      END AS peer_name,
      CASE WHEN p.is_connected THEN p.image_url END AS peer_avatar,
      CASE WHEN p.is_connected THEN p.bio END       AS peer_headline
    FROM peer_profiles p
  ),
  grouped AS (
    SELECT
      COALESCE(event_id, 'unknown') AS ev_id,
      event_name,
      MIN(occurred_at) AS earliest_interaction,
      jsonb_agg(
        jsonb_build_object(
          'edge_id',      edge_id,
          'community_id', peer_id,
          'name',         COALESCE(peer_name, 'Unknown'),
          'avatar_url',   peer_avatar,
          'headline',     peer_headline,
          'signal_type',  signal_type,
          'status',       status,
          'confidence',   confidence,
          'occurred_at',  occurred_at
        )
        ORDER BY occurred_at DESC
      ) AS peers
    FROM shown_profiles
    GROUP BY ev_id, event_name
  )
  SELECT jsonb_build_object(
    'success', true,
    'community_id', v_community_id,
    'events', COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'event_id',   ev_id,
          'event_name', event_name,
          'occurred_at', earliest_interaction,
          'peers',      peers
        )
        ORDER BY earliest_interaction DESC
      ),
      '[]'::jsonb
    )
  )
  INTO v_result
  FROM grouped;

  RETURN COALESCE(v_result, jsonb_build_object('success', true, 'events', '[]'::jsonb));
END;
$$;

-- get_nearify_event_recommendations: production text plus the scope checks.
CREATE OR REPLACE FUNCTION public.get_nearify_event_recommendations(
  p_nearify_event_id TEXT,
  p_limit INT DEFAULT 3
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_community_id  UUID;
  v_caller_status TEXT;
  v_limit INT;
  v_result JSONB;
BEGIN
  IF p_nearify_event_id IS NULL OR trim(p_nearify_event_id) = '' THEN
    RETURN jsonb_build_object('success', false, 'error', 'nearify_event_id is required');
  END IF;

  -- Identity resolved server-side from the caller's own authenticated
  -- session only — see header comment.
  SELECT id INTO v_community_id FROM community WHERE user_id = auth.uid() LIMIT 1;
  IF v_community_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'No linked community profile found for current user');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM nearify_event_presence
    WHERE community_id = v_community_id
      AND nearify_event_id = trim(p_nearify_event_id)
      AND status = 'joined'
      AND is_live = true
  ) THEN
    RETURN jsonb_build_object('success', true, 'nearify_event_id', p_nearify_event_id, 'recommendations', '[]'::jsonb);
  END IF;

  -- Caller-side authorization gate — same semantics as
  -- get_nearify_live_attendee_signals: 'authorized' and
  -- 'needs_reconfirmation' both continue serving personalization FOR
  -- the caller (the latter exists to preserve what was already
  -- disclosed to existing links during the migration window);
  -- 'revoked' or no row ('none') yields no recommendations, returned
  -- as the same empty shape the client already treats as a normal
  -- cold-start/no-candidates outcome — never a distinct error.
  SELECT status INTO v_caller_status
  FROM community_experience_authorizations
  WHERE community_id = v_community_id AND experience = 'nearify';
  IF v_caller_status IS NULL OR v_caller_status = 'revoked'
     OR NOT public.nearify_scope_allowed(v_community_id, 'use_context')
     OR NOT public.nearify_scope_allowed(v_community_id, 'share_presence') THEN
    RETURN jsonb_build_object('success', true, 'nearify_event_id', p_nearify_event_id, 'recommendations', '[]'::jsonb);
  END IF;

  -- Hard server-side cap regardless of what the caller requests — this
  -- answers "who should I meet," not an attendee directory.
  v_limit := LEAST(GREATEST(COALESCE(p_limit, 3), 1), 5);

  WITH me AS (
    SELECT id, skills FROM community WHERE id = v_community_id
  ),
  my_skills AS (
    SELECT DISTINCT trim(lower(s)) AS skill
    FROM me, unnest(string_to_array(coalesce(me.skills, ''), ',')) AS s
    WHERE trim(s) <> ''
  ),
  my_projects AS (
    SELECT DISTINCT project_id FROM project_members WHERE user_id = v_community_id
  ),
  my_orgs AS (
    SELECT DISTINCT organization_id FROM organization_members WHERE community_id = v_community_id
  ),
  my_partners AS (
    SELECT DISTINCT CASE WHEN from_user_id = v_community_id THEN to_user_id ELSE from_user_id END AS partner
    FROM connections
    WHERE status = 'accepted' AND (from_user_id = v_community_id OR to_user_id = v_community_id)
  ),
  -- Candidate generation: other linked users currently joined to the
  -- same event. RLS on nearify_event_presence already scopes what a
  -- normal client query could see, but this RPC is SECURITY DEFINER
  -- and explicitly excludes self here regardless.
  co_attendees AS (
    SELECT DISTINCT community_id
    FROM nearify_event_presence
    WHERE nearify_event_id = p_nearify_event_id
      AND status = 'joined'
      AND is_live = true
      AND community_id <> v_community_id
  ),
  -- Exclude anyone already meaningfully connected, and require the
  -- candidate to be 'authorized' for the nearify experience — a
  -- candidate merely 'needs_reconfirmation' or 'revoked' (or with no
  -- authorization row at all) must never be recommended to, or
  -- explained via, another Nearify participant. This narrows
  -- candidate generation; it never broadens it beyond the existing
  -- co-attendee-and-not-already-connected set.
  eligible AS (
    SELECT ca.community_id
    FROM co_attendees ca
    JOIN community_experience_authorizations cea
      ON cea.community_id = ca.community_id
     AND cea.experience   = 'nearify'
     AND cea.status       = 'authorized'
     AND cea.discoverable
    WHERE NOT EXISTS (
      SELECT 1 FROM connections c
      WHERE c.status = 'accepted'
        AND ((c.from_user_id = v_community_id AND c.to_user_id = ca.community_id)
          OR (c.from_user_id = ca.community_id AND c.to_user_id = v_community_id))
    )
  ),
  candidate_profiles AS (
    SELECT c.id, c.name, c.image_url, c.skills, c.role, c.bio
    FROM community c
    WHERE c.id IN (SELECT community_id FROM eligible)
      AND (c.is_hidden IS NULL OR c.is_hidden = false)
  ),
  scored AS (
    SELECT
      cp.name, cp.image_url, cp.skills, cp.role, cp.bio,
      (
        SELECT count(*) FROM unnest(string_to_array(coalesce(cp.skills, ''), ',')) s
        WHERE trim(lower(s)) IN (SELECT skill FROM my_skills) AND trim(s) <> ''
      ) AS shared_skill_count,
      (
        SELECT count(*) FROM project_members pm
        WHERE pm.user_id = cp.id AND pm.project_id IN (SELECT project_id FROM my_projects)
      ) AS shared_project_count,
      (
        SELECT count(*) FROM organization_members om
        WHERE om.community_id = cp.id AND om.organization_id IN (SELECT organization_id FROM my_orgs)
      ) AS shared_org_count,
      (
        SELECT count(*) FROM (
          SELECT DISTINCT CASE WHEN from_user_id = cp.id THEN to_user_id ELSE from_user_id END AS partner
          FROM connections
          WHERE status = 'accepted' AND (from_user_id = cp.id OR to_user_id = cp.id)
        ) their_partners
        WHERE their_partners.partner IN (SELECT partner FROM my_partners)
      ) AS mutual_connection_count
    FROM candidate_profiles cp
  ),
  ranked AS (
    SELECT *,
      -- shared_nearify_event is a guaranteed baseline (true for every
      -- row by construction — this candidate is, definitionally, at
      -- the same event) plus additive weight per additional signal
      -- present, mirroring _buildPeopleWorthKnowing's weight table
      -- (shared_project:5, mutual_connections:4, shared_organization:4,
      -- shared_skill:2 per matching skill, capped).
      6
      + public.nearify_professional_context_score(
          shared_project_count, mutual_connection_count, shared_org_count, shared_skill_count
        )
      AS score
    FROM scored
  ),
  top_n AS (
    SELECT * FROM ranked ORDER BY score DESC, name ASC LIMIT v_limit
  )
  SELECT jsonb_build_object(
    'success', true,
    'nearify_event_id', p_nearify_event_id,
    'recommendations', COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'name', name,
          'avatar_url', image_url,
          'role', role,
          'headline', NULLIF(trim(coalesce(skills, '')), ''),
          'bio', bio,
          'score', score,
          'reasons', (
            SELECT jsonb_agg(reason) FROM (
              SELECT jsonb_build_object('type', 'shared_event') AS reason
              UNION ALL
              SELECT jsonb_build_object('type', 'shared_skill', 'count', shared_skill_count)
              WHERE shared_skill_count > 0
              UNION ALL
              SELECT jsonb_build_object('type', 'shared_project', 'count', shared_project_count)
              WHERE shared_project_count > 0
              UNION ALL
              SELECT jsonb_build_object('type', 'shared_organization', 'count', shared_org_count)
              WHERE shared_org_count > 0
              UNION ALL
              SELECT jsonb_build_object('type', 'mutual_connections', 'count', mutual_connection_count)
              WHERE mutual_connection_count > 0
            ) reasons
          )
        )
        ORDER BY score DESC, name ASC
      ),
      '[]'::jsonb
    )
  )
  INTO v_result
  FROM top_n;

  RETURN v_result;
END;
$$;

-- get_nearify_live_attendee_signals: production text plus the scope checks.
CREATE OR REPLACE FUNCTION public.get_nearify_live_attendee_signals(
  p_nearify_user_ids TEXT[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_community_id  UUID;
  v_caller_status TEXT;
  v_ids           TEXT[];
  v_result        JSONB;
BEGIN
  -- Identity resolved EXCLUSIVELY from auth.uid(), same as
  -- get_nearify_event_recommendations — this RPC only ever answers "how
  -- relevant are these candidates to the CALLING user."
  SELECT id INTO v_community_id FROM community WHERE user_id = auth.uid() LIMIT 1;
  IF v_community_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'No linked community profile found for current user');
  END IF;

  -- Caller-side authorization gate. 'authorized' and
  -- 'needs_reconfirmation' are both allowed here: needs_reconfirmation
  -- exists specifically to preserve previously-disclosed
  -- personalization-FOR the caller during the migration window — see
  -- community_experience_authorizations.sql. 'revoked' or no row at
  -- all ('none') yields no enrichment, returned as a normal empty
  -- success rather than an error — identical, non-blocking shape to
  -- every other "nothing to enrich" outcome this RPC already produces.
  SELECT status INTO v_caller_status
  FROM community_experience_authorizations
  WHERE community_id = v_community_id AND experience = 'nearify';
  IF v_caller_status IS NULL OR v_caller_status = 'revoked'
     OR NOT public.nearify_scope_allowed(v_community_id, 'use_context') THEN
    RETURN jsonb_build_object('success', true, 'signals', '{}'::jsonb);
  END IF;

  IF p_nearify_user_ids IS NULL OR array_length(p_nearify_user_ids, 1) IS NULL THEN
    RETURN jsonb_build_object('success', true, 'signals', '{}'::jsonb);
  END IF;

  -- Bound and sanitize the input: dedupe, drop blanks, hard-cap batch size.
  -- A live attendee roster is small by construction; this cap exists only
  -- to prevent an abusive arbitrarily-large request, not because a
  -- realistic roster would approach it.
  SELECT array_agg(DISTINCT trim(x)) INTO v_ids
  FROM unnest(p_nearify_user_ids) AS x
  WHERE trim(x) <> '';

  IF v_ids IS NULL THEN
    RETURN jsonb_build_object('success', true, 'signals', '{}'::jsonb);
  END IF;

  IF array_length(v_ids, 1) > 50 THEN
    v_ids := v_ids[1:50];
  END IF;

  WITH me AS (
    SELECT id, skills FROM community WHERE id = v_community_id
  ),
  my_skills AS (
    SELECT DISTINCT trim(lower(s)) AS skill
    FROM me, unnest(string_to_array(coalesce(me.skills, ''), ',')) AS s
    WHERE trim(s) <> ''
  ),
  my_projects AS (
    SELECT DISTINCT project_id FROM project_members WHERE user_id = v_community_id
  ),
  my_orgs AS (
    SELECT DISTINCT organization_id FROM organization_members WHERE community_id = v_community_id
  ),
  my_partners AS (
    SELECT DISTINCT CASE WHEN from_user_id = v_community_id THEN to_user_id ELSE from_user_id END AS partner
    FROM connections
    WHERE status = 'accepted' AND (from_user_id = v_community_id OR to_user_id = v_community_id)
  ),
  -- Resolve each candidate Nearify ID to a Buildspace identity, server-side.
  -- Silently excluded (no key emitted for that ID at all): no
  -- identity_map entry, a hidden profile, or a candidate that resolves
  -- back to the caller.
  candidates AS (
    SELECT DISTINCT nim.nearify_user_id, nim.community_id
    FROM nearify_identity_map nim
    JOIN community c ON c.id = nim.community_id
    -- Candidate-side authorization gate: ONLY an 'authorized' candidate
    -- may be enriched/explained to another Nearify participant.
    -- needs_reconfirmation, revoked, and no-row all behave identically
    -- to "no usable enrichment for this candidate" — no different than
    -- an unresolved identity, silently excluded (no key emitted) rather
    -- than surfaced with a distinguishing flag.
    JOIN community_experience_authorizations cea
      ON cea.community_id = nim.community_id
     AND cea.experience   = 'nearify'
     AND cea.status       = 'authorized'
     AND cea.discoverable
    WHERE nim.nearify_user_id = ANY(v_ids)
      AND nim.community_id <> v_community_id
      AND (c.is_hidden IS NULL OR c.is_hidden = false)
  ),
  scored AS (
    SELECT
      cand.nearify_user_id,
      (
        SELECT count(*) FROM unnest(string_to_array(coalesce(c.skills, ''), ',')) s
        WHERE trim(lower(s)) IN (SELECT skill FROM my_skills) AND trim(s) <> ''
      ) AS shared_skill_count,
      (
        SELECT count(*) FROM project_members pm
        WHERE pm.user_id = cand.community_id AND pm.project_id IN (SELECT project_id FROM my_projects)
      ) AS shared_project_count,
      (
        SELECT count(*) FROM organization_members om
        WHERE om.community_id = cand.community_id AND om.organization_id IN (SELECT organization_id FROM my_orgs)
      ) AS shared_org_count,
      (
        SELECT count(*) FROM (
          SELECT DISTINCT CASE WHEN from_user_id = cand.community_id THEN to_user_id ELSE from_user_id END AS partner
          FROM connections
          WHERE status = 'accepted' AND (from_user_id = cand.community_id OR to_user_id = cand.community_id)
        ) their_partners
        WHERE their_partners.partner IN (SELECT partner FROM my_partners)
      ) AS mutual_connection_count
    FROM candidates cand
    JOIN community c ON c.id = cand.community_id
  ),
  ranked AS (
    SELECT
      nearify_user_id,
      shared_skill_count, shared_project_count, shared_org_count, mutual_connection_count,
      -- Same weighting as get_nearify_event_recommendations, minus its
      -- +6 shared_event baseline (no equivalent concept here).
      public.nearify_professional_context_score(
          shared_project_count, mutual_connection_count, shared_org_count, shared_skill_count
        )
      AS score
    FROM scored
  )
  SELECT jsonb_object_agg(
    nearify_user_id,
    jsonb_build_object(
      'score', score,
      'reasons', (
        SELECT COALESCE(jsonb_agg(reason), '[]'::jsonb) FROM (
          SELECT jsonb_build_object('type', 'shared_skill', 'count', shared_skill_count) AS reason
          WHERE shared_skill_count > 0
          UNION ALL
          SELECT jsonb_build_object('type', 'shared_project', 'count', shared_project_count)
          WHERE shared_project_count > 0
          UNION ALL
          SELECT jsonb_build_object('type', 'shared_organization', 'count', shared_org_count)
          WHERE shared_org_count > 0
          UNION ALL
          SELECT jsonb_build_object('type', 'mutual_connections', 'count', mutual_connection_count)
          WHERE mutual_connection_count > 0
        ) reasons
      )
    )
  )
  INTO v_result
  FROM ranked;

  RETURN jsonb_build_object(
    'success', true,
    'signals', COALESCE(v_result, '{}'::jsonb)
  );
END;
$$;

-- get_nearify_relationship_enrichment: production text plus the scope checks.
CREATE OR REPLACE FUNCTION public.get_nearify_relationship_enrichment(
  p_nearify_user_ids TEXT[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_community_id  UUID;
  v_caller_status TEXT;
  v_ids           TEXT[];
  v_result        JSONB;
BEGIN
  -- Identity resolved EXCLUSIVELY from auth.uid() — this RPC only ever
  -- answers "what may I show about these candidates to the CALLING user."
  SELECT id INTO v_community_id FROM community WHERE user_id = auth.uid() LIMIT 1;
  IF v_community_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'No linked community profile found for current user');
  END IF;

  -- Caller-side authorization gate — identical semantics to the
  -- existing live-signals RPC.
  SELECT status INTO v_caller_status
  FROM community_experience_authorizations
  WHERE community_id = v_community_id AND experience = 'nearify';
  IF v_caller_status IS NULL OR v_caller_status = 'revoked'
     OR NOT public.nearify_scope_allowed(v_community_id, 'use_context') THEN
    RETURN jsonb_build_object('success', true, 'enrichment', '{}'::jsonb);
  END IF;

  IF p_nearify_user_ids IS NULL OR array_length(p_nearify_user_ids, 1) IS NULL THEN
    RETURN jsonb_build_object('success', true, 'enrichment', '{}'::jsonb);
  END IF;

  -- Bound and sanitize input. A between-events caller supplies exactly
  -- one already-selected Continue With person in practice; this cap
  -- exists only to prevent an abusive arbitrarily-large request.
  SELECT array_agg(DISTINCT trim(x)) INTO v_ids
  FROM unnest(p_nearify_user_ids) AS x
  WHERE trim(x) <> '';

  IF v_ids IS NULL THEN
    RETURN jsonb_build_object('success', true, 'enrichment', '{}'::jsonb);
  END IF;

  IF array_length(v_ids, 1) > 10 THEN
    v_ids := v_ids[1:10];
  END IF;

  WITH me AS (
    SELECT id, skills FROM community WHERE id = v_community_id
  ),
  my_skills AS (
    SELECT DISTINCT trim(lower(s)) AS skill
    FROM me, unnest(string_to_array(coalesce(me.skills, ''), ',')) AS s
    WHERE trim(s) <> ''
  ),
  my_projects AS (
    SELECT DISTINCT project_id FROM project_members WHERE user_id = v_community_id
  ),
  my_orgs AS (
    SELECT DISTINCT organization_id FROM organization_members WHERE community_id = v_community_id
  ),
  my_partners AS (
    SELECT DISTINCT CASE WHEN from_user_id = v_community_id THEN to_user_id ELSE from_user_id END AS partner
    FROM connections
    WHERE status = 'accepted' AND (from_user_id = v_community_id OR to_user_id = v_community_id)
  ),
  -- Resolve each candidate Nearify ID to a Buildspace identity,
  -- server-side, exactly as get_nearify_live_attendee_signals.
  candidates AS (
    SELECT DISTINCT nim.nearify_user_id, nim.community_id
    FROM nearify_identity_map nim
    JOIN community c ON c.id = nim.community_id
    JOIN community_experience_authorizations cea
      ON cea.community_id = nim.community_id
     AND cea.experience   = 'nearify'
     AND cea.status       = 'authorized'
     AND cea.discoverable
    WHERE nim.nearify_user_id = ANY(v_ids)
      AND nim.community_id <> v_community_id
      AND (c.is_hidden IS NULL OR c.is_hidden = false)
  )
  SELECT jsonb_object_agg(
    cand.nearify_user_id,
    jsonb_build_object(
      -- ---- Tier A: shared/mutual ----
      'shared_skills', (
        SELECT COALESCE(jsonb_agg(DISTINCT s), '[]'::jsonb)
        FROM unnest(string_to_array(coalesce(c.skills, ''), ',')) s
        WHERE trim(lower(s)) IN (SELECT skill FROM my_skills) AND trim(s) <> ''
      ),
      'shared_projects', (
        SELECT COALESCE(jsonb_agg(DISTINCT p.title), '[]'::jsonb)
        FROM project_members pm
        JOIN projects p ON p.id = pm.project_id
        WHERE pm.user_id = cand.community_id
          AND pm.project_id IN (SELECT project_id FROM my_projects)
          AND p.status IN ('open', 'active', 'completed')
      ),
      'shared_organizations', (
        SELECT COALESCE(jsonb_agg(DISTINCT o.name), '[]'::jsonb)
        FROM organization_members om
        JOIN organizations o ON o.id = om.organization_id
        WHERE om.community_id = cand.community_id
          AND om.organization_id IN (SELECT organization_id FROM my_orgs)
          AND o.status = 'active'
      ),
      'mutual_connection_count', (
        SELECT count(*) FROM (
          SELECT DISTINCT CASE WHEN from_user_id = cand.community_id THEN to_user_id ELSE from_user_id END AS partner
          FROM connections
          WHERE status = 'accepted' AND (from_user_id = cand.community_id OR to_user_id = cand.community_id)
        ) their_partners
        WHERE their_partners.partner IN (SELECT partner FROM my_partners)
      ),
      -- ---- Tier B: true about them, publicly visible under existing policy ----
      'their_projects', (
        SELECT COALESCE(jsonb_agg(DISTINCT p.title), '[]'::jsonb)
        FROM project_members pm
        JOIN projects p ON p.id = pm.project_id
        WHERE pm.user_id = cand.community_id AND p.status IN ('open', 'active', 'completed')
      ),
      'their_organizations', (
        SELECT COALESCE(jsonb_agg(DISTINCT o.name), '[]'::jsonb)
        FROM organization_members om
        JOIN organizations o ON o.id = om.organization_id
        WHERE om.community_id = cand.community_id AND om.status = 'active' AND o.status = 'active'
      ),
      'their_themes', (
        SELECT COALESCE(jsonb_agg(DISTINCT tc.title), '[]'::jsonb)
        FROM theme_participants tp
        JOIN theme_circles tc ON tc.id = tp.theme_id
        WHERE tp.community_id = cand.community_id
          AND tc.status = 'active'
          AND (tc.expires_at IS NULL OR tc.expires_at > now())
      ),
      -- Only the 'posted' relationship is schema-supportable — see
      -- header comment. No project_team_member type: opportunities has
      -- no project_id column at all.
      'related_active_opportunities', (
        SELECT COALESCE(jsonb_agg(DISTINCT jsonb_build_object(
          'title', opp.title,
          'organization_name', org.name,
          'relationship', 'posted'
        )), '[]'::jsonb)
        FROM opportunities opp
        LEFT JOIN organizations org ON org.id = opp.organization_id
        WHERE opp.posted_by = cand.community_id
          AND opp.status = 'open'
          AND (opp.application_deadline IS NULL OR opp.application_deadline > now())
          AND (opp.is_public IS NULL OR opp.is_public = true)
      )
    )
  )
  INTO v_result
  FROM candidates cand
  JOIN community c ON c.id = cand.community_id;

  RETURN jsonb_build_object(
    'success', true,
    'enrichment', COALESCE(v_result, '{}'::jsonb)
  );
END;
$$;

-- get_nearify_between_intelligence: production text plus the scope checks.
CREATE OR REPLACE FUNCTION public.get_nearify_between_intelligence(p_nearify_user_ids text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_community_id UUID;
  v_caller_status TEXT;
  v_ids TEXT[];
  v_empty JSONB := jsonb_build_object(
    'success', true,
    'projects', '[]'::jsonb,
    'themes', '[]'::jsonb,
    'organizations', '[]'::jsonb,
    'opportunities', '[]'::jsonb,
    'seeking', '[]'::jsonb,
    'offering', '[]'::jsonb,
    'participation', '[]'::jsonb,
    'object_updates', '[]'::jsonb,
    'seeking_offering_overlaps', '[]'::jsonb
  );
  v_projects JSONB;
  v_themes JSONB;
  v_orgs JSONB;
  v_opportunities JSONB;
  v_seeking JSONB;
  v_offering JSONB;
  v_participation JSONB;
  v_updates JSONB;
  v_overlaps JSONB;
BEGIN
  SELECT id INTO v_community_id FROM community WHERE user_id = auth.uid() LIMIT 1;
  IF v_community_id IS NULL THEN RETURN jsonb_build_object('success', false, 'error', 'No linked community profile found for current user'); END IF;

  SELECT status INTO v_caller_status
  FROM community_experience_authorizations
  WHERE community_id = v_community_id AND experience = 'nearify';
  IF v_caller_status IS NULL OR v_caller_status <> 'authorized'
     OR NOT public.nearify_scope_allowed(v_community_id, 'use_context') THEN RETURN v_empty; END IF;
  IF p_nearify_user_ids IS NULL OR array_length(p_nearify_user_ids, 1) IS NULL THEN RETURN v_empty; END IF;

  SELECT array_agg(DISTINCT trim(x)) INTO v_ids
  FROM unnest(p_nearify_user_ids) AS x WHERE trim(x) <> '';
  IF v_ids IS NULL THEN RETURN v_empty; END IF;
  IF array_length(v_ids, 1) > 25 THEN v_ids := v_ids[1:25]; END IF;

  WITH candidates AS (
    SELECT DISTINCT nim.nearify_user_id, nim.community_id
    FROM nearify_identity_map nim
    JOIN community c ON c.id = nim.community_id
    JOIN community_experience_authorizations cea
      ON cea.community_id = nim.community_id
     AND cea.experience = 'nearify'
     AND cea.status = 'authorized'
     AND cea.discoverable
    WHERE nim.nearify_user_id = ANY(v_ids)
      AND nim.community_id <> v_community_id
      AND (c.is_hidden IS NULL OR c.is_hidden = false)
  )
  SELECT
    (SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'title', p.title, 'status', p.status, 'created_at', p.created_at,
      'updated_at', p.updated_at, 'grounded_count', x.grounded_count,
      'grounded_nearify_user_ids', x.ids,
      'participation', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'nearify_user_id', c2.nearify_user_id, 'started_at', pm.joined_at,
        'state', 'current', 'source', 'project_members') ORDER BY c2.nearify_user_id)
        FROM project_members pm JOIN candidates c2 ON c2.community_id = pm.user_id
        WHERE pm.project_id = p.id), '[]'::jsonb)
    ) ORDER BY x.grounded_count DESC, p.title), '[]'::jsonb)
           FROM (SELECT p2.id, count(DISTINCT c.nearify_user_id) grounded_count,
                  jsonb_agg(DISTINCT c.nearify_user_id ORDER BY c.nearify_user_id) ids
           FROM projects p2 JOIN project_members pm2 ON pm2.project_id = p2.id
           JOIN candidates c ON c.community_id = pm2.user_id
           WHERE p2.status IN ('open', 'active', 'completed') AND pm2.left_at IS NULL
           GROUP BY p2.id) x JOIN projects p ON p.id = x.id),
    (SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'title', tc.title, 'status', tc.status,
      'expires_at', tc.expires_at, 'created_at', tc.created_at,
      'grounded_count', x.grounded_count, 'grounded_nearify_user_ids', x.ids,
      'participating_count', x.participating_count,
      'participating_nearify_user_ids', x.participating_ids,
      'participation', x.participation
    ) ORDER BY x.grounded_count DESC, tc.title), '[]'::jsonb)
     FROM (SELECT tc2.id, count(DISTINCT c.nearify_user_id) grounded_count,
                  jsonb_agg(DISTINCT c.nearify_user_id ORDER BY c.nearify_user_id) ids,
                  count(DISTINCT c.nearify_user_id) FILTER (WHERE tp.engagement_level = 'participating' AND (tp.participation_expires_at IS NULL OR tp.participation_expires_at > now())) participating_count,
                  COALESCE(jsonb_agg(DISTINCT c.nearify_user_id ORDER BY c.nearify_user_id) FILTER (WHERE tp.engagement_level = 'participating' AND (tp.participation_expires_at IS NULL OR tp.participation_expires_at > now())), '[]'::jsonb) participating_ids,
                  COALESCE(jsonb_agg(jsonb_build_object('nearify_user_id', c.nearify_user_id, 'state', CASE WHEN tp.engagement_level = 'participating' AND (tp.participation_expires_at IS NULL OR tp.participation_expires_at > now()) THEN 'current' ELSE 'historical_or_exploring' END, 'started_at', COALESCE(tp.participation_confirmed_at, tp.joined_at), 'expires_at', tp.participation_expires_at) ORDER BY c.nearify_user_id), '[]'::jsonb) participation
           FROM theme_circles tc2 JOIN theme_participants tp ON tp.theme_id = tc2.id
           JOIN candidates c ON c.community_id = tp.community_id
           WHERE tc2.status = 'active' AND (tc2.expires_at IS NULL OR tc2.expires_at > now())
           GROUP BY tc2.id) x JOIN theme_circles tc ON tc.id = x.id),
    (SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'name', o.name, 'slug', o.slug, 'status', o.status, 'created_at', o.created_at,
      'updated_at', o.updated_at, 'grounded_count', x.grounded_count,
      'grounded_nearify_user_ids', x.ids,
      'participation', COALESCE((SELECT jsonb_agg(jsonb_build_object('nearify_user_id', c2.nearify_user_id, 'state', 'current', 'started_at', om.joined_at, 'updated_at', om.updated_at) ORDER BY c2.nearify_user_id)
        FROM organization_members om JOIN candidates c2 ON c2.community_id = om.community_id
        WHERE om.organization_id = o.id AND om.status = 'active'), '[]'::jsonb)
    ) ORDER BY x.grounded_count DESC, o.name), '[]'::jsonb)
     FROM (SELECT o2.id, count(DISTINCT c.nearify_user_id) grounded_count,
                  jsonb_agg(DISTINCT c.nearify_user_id ORDER BY c.nearify_user_id) ids
           FROM organizations o2 JOIN organization_members om2 ON om2.organization_id = o2.id
           JOIN candidates c ON c.community_id = om2.community_id
           WHERE o2.status = 'active' AND om2.status = 'active'
           GROUP BY o2.id) x JOIN organizations o ON o.id = x.id),
    (SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', opp.id, 'title', opp.title, 'status', opp.status,
      'organization_name', org.name, 'posted_by_nearify_user_id', c.nearify_user_id,
      'created_at', opp.created_at, 'updated_at', opp.updated_at,
      'visibility', CASE WHEN opp.is_public IS NULL OR opp.is_public THEN 'public' ELSE 'private' END
    ) ORDER BY opp.created_at DESC NULLS LAST, opp.title), '[]'::jsonb)
     FROM opportunities opp JOIN candidates c ON c.community_id = opp.posted_by
     LEFT JOIN organizations org ON org.id = opp.organization_id
     WHERE opp.status = 'open' AND (opp.application_deadline IS NULL OR opp.application_deadline > now()) AND (opp.is_public IS NULL OR opp.is_public = true)),
    (SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', i.id, 'episode_id', i.episode_id, 'author_nearify_user_id', c.nearify_user_id,
      'subject_type', i.subject_type,
      'subject_id', CASE WHEN i.subject_type = 'community_profile' THEN NULL ELSE i.subject_id END,
      'subject_nearify_user_id', CASE WHEN i.subject_type = 'community_profile' THEN c.nearify_user_id ELSE NULL END,
      'nearify_user_id', c.nearify_user_id, 'intent_type', i.intent_type,
      'subject_key', i.subject_key, 'subject_label', i.subject_label, 'statement', i.statement,
      'starts_at', i.starts_at, 'expires_at', i.expires_at, 'created_at', i.created_at,
      'updated_at', i.updated_at, 'last_confirmed_at', i.last_confirmed_at,
      'ended_at', i.ended_at, 'active', i.active, 'visibility', i.visibility, 'provenance', i.provenance, 'source', i.source
    ) ORDER BY i.updated_at DESC, i.id), '[]'::jsonb)
     FROM community_intent_statements i JOIN candidates c ON c.community_id = i.author_community_id
     WHERE i.active AND i.voided_at IS NULL AND i.intent_type = 'seeking' AND i.starts_at <= now() AND (i.expires_at IS NULL OR i.expires_at > now()) AND i.visibility IN ('public', 'nearify') LIMIT 100),
    (SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', i.id, 'episode_id', i.episode_id, 'author_nearify_user_id', c.nearify_user_id,
      'subject_type', i.subject_type,
      'subject_id', CASE WHEN i.subject_type = 'community_profile' THEN NULL ELSE i.subject_id END,
      'subject_nearify_user_id', CASE WHEN i.subject_type = 'community_profile' THEN c.nearify_user_id ELSE NULL END,
      'nearify_user_id', c.nearify_user_id, 'intent_type', i.intent_type,
      'subject_key', i.subject_key, 'subject_label', i.subject_label, 'statement', i.statement,
      'starts_at', i.starts_at, 'expires_at', i.expires_at, 'created_at', i.created_at,
      'updated_at', i.updated_at, 'last_confirmed_at', i.last_confirmed_at,
      'ended_at', i.ended_at, 'active', i.active, 'visibility', i.visibility, 'provenance', i.provenance, 'source', i.source
    ) ORDER BY i.updated_at DESC, i.id), '[]'::jsonb)
     FROM community_intent_statements i JOIN candidates c ON c.community_id = i.author_community_id
     WHERE i.active AND i.voided_at IS NULL AND i.intent_type = 'offering' AND i.starts_at <= now() AND (i.expires_at IS NULL OR i.expires_at > now()) AND i.visibility IN ('public', 'nearify') LIMIT 100),
    (SELECT COALESCE(jsonb_agg(p ORDER BY p.started_at DESC NULLS LAST), '[]'::jsonb)
     FROM (
       SELECT 'theme'::text AS object_type, tp.theme_id AS object_id, c.nearify_user_id,
              CASE WHEN tp.engagement_level = 'participating' AND (tp.participation_expires_at IS NULL OR tp.participation_expires_at > now()) THEN 'current' ELSE 'historical_or_exploring' END AS state,
              COALESCE(tp.participation_confirmed_at, tp.joined_at) AS started_at,
              tp.participation_expires_at AS expires_at
       FROM theme_participants tp JOIN candidates c ON c.community_id = tp.community_id
       UNION ALL
       SELECT 'project'::text, pm.project_id, c.nearify_user_id, 'current'::text, pm.joined_at, NULL::timestamptz
       FROM project_members pm JOIN candidates c ON c.community_id = pm.user_id
       JOIN projects p2 ON p2.id = pm.project_id
       WHERE p2.status IN ('open', 'active') AND pm.left_at IS NULL
       UNION ALL
       SELECT 'organization'::text, om.organization_id, c.nearify_user_id, 'current'::text, om.joined_at, NULL::timestamptz
       FROM organization_members om JOIN candidates c ON c.community_id = om.community_id
       JOIN organizations o2 ON o2.id = om.organization_id
       WHERE o2.status = 'active' AND om.status = 'active'
     ) p),
    (SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'object_type', e.object_type, 'object_id', e.object_id, 'author_nearify_user_id', c.nearify_user_id,
      'subject_type', e.subject_type, 'subject_id', CASE WHEN e.subject_type = 'community_profile' THEN NULL ELSE e.subject_id END,
      'subject_nearify_user_id', CASE WHEN e.subject_type = 'community_profile' THEN c.nearify_user_id ELSE NULL END,
      'nearify_user_id', c.nearify_user_id, 'state', e.event_type, 'occurred_at', e.occurred_at, 'visibility', e.visibility,
      'provenance', e.provenance, 'source', e.source, 'metadata', e.metadata
    ) ORDER BY occurred_at DESC), '[]'::jsonb)
     FROM community_intelligence_events e JOIN candidates c ON c.community_id = e.author_community_id
     WHERE e.visibility IN ('public', 'nearify')
       AND NOT EXISTS (SELECT 1 FROM community_intelligence_events correction WHERE correction.correction_of_event_id = e.id)
     LIMIT 100),
    (SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'subject_key', s.subject_key, 'subject_label', s.subject_label,
      'seeking', jsonb_build_object('id', s.id, 'episode_id', s.episode_id, 'nearify_user_id', sc.nearify_user_id, 'statement', s.statement, 'updated_at', s.updated_at),
      'offering', jsonb_build_object('id', o.id, 'episode_id', o.episode_id, 'nearify_user_id', oc.nearify_user_id, 'statement', o.statement, 'updated_at', o.updated_at)
    ) ORDER BY s.subject_key), '[]'::jsonb)
     FROM community_intent_statements s JOIN candidates sc ON sc.community_id = s.author_community_id
     JOIN community_intent_statements o ON o.subject_key = s.subject_key AND o.intent_type = 'offering'
     JOIN candidates oc ON oc.community_id = o.author_community_id
     WHERE s.intent_type = 'seeking' AND s.subject_type = 'community_profile' AND o.subject_type = 'community_profile' AND s.active AND o.active AND s.voided_at IS NULL AND o.voided_at IS NULL AND s.author_community_id <> o.author_community_id
       AND s.starts_at <= now() AND o.starts_at <= now()
       AND (s.expires_at IS NULL OR s.expires_at > now()) AND (o.expires_at IS NULL OR o.expires_at > now())
       AND s.visibility IN ('public', 'nearify') AND o.visibility IN ('public', 'nearify') LIMIT 50)
  INTO v_projects, v_themes, v_orgs, v_opportunities, v_seeking, v_offering, v_participation, v_updates, v_overlaps;

  RETURN jsonb_build_object(
    'success', true,
    'projects', v_projects,
    'themes', v_themes,
    'organizations', v_orgs,
    'opportunities', v_opportunities,
    'seeking', v_seeking,
    'offering', v_offering,
    'participation', v_participation,
    'object_updates', v_updates,
    'seeking_offering_overlaps', v_overlaps
  );
END;
$function$;

COMMIT;
