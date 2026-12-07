-- Nearify reads honour Nearify authorization (Phase 1 of the Nearify x
-- Innovation Engine review, 2026-12-07).
--
-- 1. People you met (get_nearify_event_peers) checked no Nearify
--    authorization. A member who had disconnected Nearify still saw the
--    people they met, and still appeared, with full name, photo URL and bio,
--    to everyone who met them. Now:
--      - a caller whose Nearify authorization is revoked, or who has none,
--        gets an empty list ('needs_reconfirmation' still sees their own
--        encounters, as in the other Nearify read RPCs);
--      - a peer is listed only while their own authorization is
--        'authorized' (the candidate rule the other Nearify RPCs use);
--      - a peer who is not an accepted connection is shown as "First L.",
--        with no photo URL and no bio. Accepted connections keep their full
--        name, photo URL and bio, as before. The panel already resolves
--        photos through current photo consent.
--    The hidden-member rule from 20261028 is unchanged. Nothing is deleted:
--    encounters reappear if a member re-authorizes.
--
-- 2. get_nearify_event_recommendations(text, integer): production lost
--    EXECUTE for authenticated (checked 2026-12-07; the repository has always
--    granted it), so Event recommendations fail for every member on iOS and
--    the web. This restores the grant, but only after confirming the
--    deployed body still has both authorization gates (caller not revoked;
--    candidates 'authorized'). The body itself is not changed.
--
-- 3. The co-attendee SELECT policy on nearify_event_presence ("Users can
--    view co-attendees at events they're currently at") is not in production
--    (checked 2026-12-07) but is still defined in
--    supabase/sql/nearify_event_presence.sql. It let a live member read
--    every other member's presence row for that event. It is dropped here if
--    present, so re-running the old file cannot bring it back silently.
--    No-op in production.
--
-- Rollback: supabase/sql/rollback/20261207b_nearify_read_authorization_rollback.sql
-- (restores the 20261028 function and removes the recommendations grant; it
-- does not re-create the co-attendee policy).
-- Idempotent: safe to re-run. No table or column changes; no data changes.

BEGIN;

DO $$
DECLARE
  v_src TEXT;
BEGIN
  IF to_regclass('public.community_experience_authorizations') IS NULL THEN
    RAISE EXCEPTION 'community_experience_authorizations is missing; not applying';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'community' AND column_name = 'is_hidden') THEN
    RAISE EXCEPTION 'community.is_hidden is missing; not applying';
  END IF;

  -- Restore EXECUTE on recommendations only over a body that still gates
  -- both sides. Anything else stops the whole migration, changing nothing.
  IF to_regprocedure('public.get_nearify_event_recommendations(text, integer)') IS NOT NULL THEN
    SELECT prosrc INTO v_src FROM pg_proc
    WHERE oid = 'public.get_nearify_event_recommendations(text, integer)'::regprocedure;
    IF v_src !~ 'v_caller_status IS NULL OR v_caller_status = ''revoked'''
       OR v_src !~ 'cea\.status\s*=\s*''authorized''' THEN
      RAISE EXCEPTION 'get_nearify_event_recommendations lacks its authorization gates; not granting';
    END IF;
  END IF;
END $$;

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
  IF v_caller_status IS NULL OR v_caller_status = 'revoked' THEN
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
              AND a.status = 'authorized')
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

REVOKE ALL ON FUNCTION public.get_nearify_event_peers() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_nearify_event_peers() FROM anon;
GRANT EXECUTE ON FUNCTION public.get_nearify_event_peers() TO authenticated;

-- Recommendations: restore the grant the repository has always declared.
-- The gate check above has already stopped the migration if the body is
-- not the authorization-gated one.
DO $$
BEGIN
  IF to_regprocedure('public.get_nearify_event_recommendations(text, integer)') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION public.get_nearify_event_recommendations(TEXT, INT) FROM PUBLIC;
    REVOKE ALL ON FUNCTION public.get_nearify_event_recommendations(TEXT, INT) FROM anon;
    GRANT EXECUTE ON FUNCTION public.get_nearify_event_recommendations(TEXT, INT) TO authenticated;
  END IF;
END $$;

-- Co-attendee presence policy: never again from a re-run of the old file.
DO $$
BEGIN
  IF to_regclass('public.nearify_event_presence') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Users can view co-attendees at events they're currently at"
      ON public.nearify_event_presence;
  END IF;
END $$;

COMMIT;
