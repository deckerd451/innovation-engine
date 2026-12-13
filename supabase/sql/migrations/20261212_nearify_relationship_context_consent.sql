-- Nearify relationship-context sharing (2026-12-12).
-- A separate, opt-in scope. This is a private projection for the linked
-- member's own Innovation Engine account, never a public profile or feed.
-- It contains derived relationship facts only; never notes, message text,
-- contact details, names, avatars, or raw encounter rows.

BEGIN;

ALTER TABLE public.community_experience_authorizations
  ADD COLUMN IF NOT EXISTS share_relationship_context boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.nearify_relationship_context (
  community_id uuid NOT NULL REFERENCES public.community(id) ON DELETE CASCADE,
  nearify_profile_id text NOT NULL,
  encounter_count integer NOT NULL DEFAULT 0 CHECK (encounter_count BETWEEN 0 AND 10000),
  connection_status text NOT NULL DEFAULT 'none'
    CHECK (connection_status IN ('none', 'pending', 'accepted')),
  event_contexts jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(event_contexts) = 'array'),
  shared_interests jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(shared_interests) = 'array'),
  first_encounter_at timestamptz,
  last_encounter_at timestamptz,
  has_conversation boolean NOT NULL DEFAULT false,
  synced_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (community_id, nearify_profile_id)
);

-- Disconnect removes the identity mapping; discard the owner's private
-- relationship projection at the same boundary.
CREATE OR REPLACE FUNCTION public.clear_nearify_relationship_context_on_unlink()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  DELETE FROM public.nearify_relationship_context WHERE community_id = OLD.community_id;
  RETURN OLD;
END;
$function$;
REVOKE ALL ON FUNCTION public.clear_nearify_relationship_context_on_unlink() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_clear_nearify_relationship_context_on_unlink ON public.nearify_identity_map;
CREATE TRIGGER trg_clear_nearify_relationship_context_on_unlink
  AFTER DELETE ON public.nearify_identity_map
  FOR EACH ROW EXECUTE FUNCTION public.clear_nearify_relationship_context_on_unlink();

ALTER TABLE public.nearify_relationship_context ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.nearify_relationship_context FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.nearify_relationship_context TO authenticated;
CREATE POLICY "Members can read their own Nearify relationship context"
  ON public.nearify_relationship_context FOR SELECT TO authenticated
  USING (community_id IN (SELECT id FROM public.community WHERE user_id = auth.uid()));

-- Replace the existing three-choice RPC with a backward-compatible
-- four-choice signature. NULL leaves each choice unchanged.
DROP FUNCTION IF EXISTS public.set_nearify_permissions(boolean, boolean, boolean);
CREATE OR REPLACE FUNCTION public.set_nearify_permissions(
  p_share_presence boolean DEFAULT NULL,
  p_use_context boolean DEFAULT NULL,
  p_discoverable boolean DEFAULT NULL,
  p_share_relationship_context boolean DEFAULT NULL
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

  SELECT status INTO v_status
  FROM community_experience_authorizations
  WHERE community_id = v_community_id AND experience = 'nearify'
  FOR UPDATE;

  IF v_status IS NULL OR v_status NOT IN ('authorized', 'needs_reconfirmation') THEN
    RETURN jsonb_build_object('success', false, 'error', 'Nearify is not connected');
  END IF;

  UPDATE community_experience_authorizations
  SET share_presence = COALESCE(p_share_presence, share_presence),
      use_context = COALESCE(p_use_context, use_context),
      discoverable = COALESCE(p_discoverable, discoverable),
      share_relationship_context = COALESCE(p_share_relationship_context, share_relationship_context),
      choices_confirmed_at = now(),
      updated_at = now()
  WHERE community_id = v_community_id AND experience = 'nearify';

  IF p_share_presence IS FALSE THEN
    DELETE FROM nearify_event_presence WHERE community_id = v_community_id;
    GET DIAGNOSTICS v_removed = ROW_COUNT;
  END IF;

  -- Revocation removes the previously shared projection immediately.
  IF p_share_relationship_context IS FALSE THEN
    DELETE FROM nearify_relationship_context WHERE community_id = v_community_id;
  END IF;

  RETURN public.get_nearify_permissions()
    || jsonb_build_object('presence_removed', v_removed);
END;
$function$;
REVOKE ALL ON FUNCTION public.set_nearify_permissions(boolean, boolean, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_nearify_permissions(boolean, boolean, boolean, boolean) TO authenticated;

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
      'share_presence', false, 'use_context', false, 'discoverable', false,
      'share_relationship_context', false, 'choices_confirmed', false);
  END IF;

  RETURN jsonb_build_object('success', true, 'status', v_row.status,
    'share_presence', v_row.share_presence, 'use_context', v_row.use_context,
    'discoverable', v_row.discoverable,
    'share_relationship_context', v_row.share_relationship_context,
    'choices_confirmed', v_row.choices_confirmed_at IS NOT NULL);
END;
$function$;
REVOKE ALL ON FUNCTION public.get_nearify_permissions() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_nearify_permissions() TO authenticated;

-- Snapshot sync: the caller is resolved only from auth.uid(); each other
-- person must independently be linked, authorized, and discoverable.
-- No caller-supplied owner ID is accepted. Upsert is scoped to the caller.
CREATE OR REPLACE FUNCTION public.nearify_try_timestamptz(p_value text)
RETURNS timestamptz
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'pg_catalog'
AS $function$
BEGIN
  IF p_value IS NULL OR length(p_value) > 64 THEN RETURN NULL; END IF;
  RETURN p_value::timestamptz;
EXCEPTION WHEN others THEN
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.nearify_try_timestamptz(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.sync_nearify_relationship_context(p_context jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_community_id uuid;
  v_count integer := 0;
BEGIN
  SELECT id INTO v_community_id FROM community WHERE user_id = auth.uid() LIMIT 1;
  IF v_community_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'No community profile found');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM community_experience_authorizations
    WHERE community_id = v_community_id
      AND experience = 'nearify'
      AND status = 'authorized'
      AND share_relationship_context = true
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Relationship context sharing is off');
  END IF;

  IF p_context IS NULL OR jsonb_typeof(p_context) <> 'array'
     OR jsonb_array_length(p_context) > 100 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invalid relationship context snapshot');
  END IF;

  -- Replace the snapshot atomically. The JOIN enforces the other person's
  -- own linked/authorized/discoverable choices; unknown or hidden IDs vanish.
  DELETE FROM nearify_relationship_context WHERE community_id = v_community_id;

  INSERT INTO nearify_relationship_context (
    community_id, nearify_profile_id, encounter_count, connection_status,
    event_contexts, shared_interests, first_encounter_at, last_encounter_at,
    has_conversation, synced_at
  )
  SELECT
    v_community_id,
    clean.nearify_profile_id,
    clean.encounter_count,
    clean.connection_status,
    clean.event_contexts,
    clean.shared_interests,
    clean.first_encounter_at,
    clean.last_encounter_at,
    clean.has_conversation,
    now()
  FROM (
    SELECT DISTINCT ON (ids.nearify_profile_id)
      x.nearify_profile_id,
      LEAST(GREATEST(CASE WHEN COALESCE(x.item->>'encounter_count','') ~ '^\\d{1,5}
      CASE WHEN x.item->>'connection_status' IN ('none','pending','accepted')
           THEN x.item->>'connection_status' ELSE 'none' END AS connection_status,
      CASE WHEN jsonb_typeof(x.item->'event_contexts') = 'array'
           THEN (SELECT COALESCE(jsonb_agg(to_jsonb(left(value, 100))), '[]'::jsonb)
                 FROM (SELECT value FROM jsonb_array_elements_text(x.item->'event_contexts') WITH ORDINALITY e(value, ord)
                       WHERE length(trim(value)) > 0 ORDER BY ord LIMIT 5) s)
           ELSE '[]'::jsonb END AS event_contexts,
      CASE WHEN jsonb_typeof(x.item->'shared_interests') = 'array'
           THEN (SELECT COALESCE(jsonb_agg(to_jsonb(left(value, 80))), '[]'::jsonb)
                 FROM (SELECT value FROM jsonb_array_elements_text(x.item->'shared_interests') WITH ORDINALITY e(value, ord)
                       WHERE length(trim(value)) > 0 ORDER BY ord LIMIT 10) s)
           ELSE '[]'::jsonb END AS shared_interests,
      public.nearify_try_timestamptz(x.item->>'first_encounter_at') AS first_encounter_at,
      public.nearify_try_timestamptz(x.item->>'last_encounter_at') AS last_encounter_at,
      COALESCE(x.item->>'has_conversation', 'false') IN ('true', 't', '1') AS has_conversation
    FROM jsonb_array_elements(p_context) AS x(item)
    CROSS JOIN LATERAL (SELECT NULLIF(trim(x.item->>'nearify_profile_id'), '') AS nearify_profile_id) ids
    WHERE ids.nearify_profile_id IS NOT NULL
    ORDER BY ids.nearify_profile_id
  ) clean
  JOIN nearify_identity_map nim ON nim.nearify_user_id = clean.nearify_profile_id
  JOIN community_experience_authorizations other_auth
    ON other_auth.community_id = nim.community_id
   AND other_auth.experience = 'nearify'
   AND other_auth.status = 'authorized'
   AND other_auth.discoverable = true
  WHERE nim.community_id <> v_community_id
  ON CONFLICT (community_id, nearify_profile_id) DO UPDATE SET
    encounter_count = EXCLUDED.encounter_count,
    connection_status = EXCLUDED.connection_status,
    event_contexts = EXCLUDED.event_contexts,
    shared_interests = EXCLUDED.shared_interests,
    first_encounter_at = EXCLUDED.first_encounter_at,
    last_encounter_at = EXCLUDED.last_encounter_at,
    has_conversation = EXCLUDED.has_conversation,
    synced_at = now();

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN jsonb_build_object('success', true, 'stored', v_count);
END;
$function$;
REVOKE ALL ON FUNCTION public.sync_nearify_relationship_context(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_nearify_relationship_context(jsonb) TO authenticated;

COMMIT;
 THEN (x.item->>'encounter_count')::integer ELSE 0 END, 0), 10000) AS encounter_count,
      CASE WHEN x.item->>'connection_status' IN ('none','pending','accepted')
           THEN x.item->>'connection_status' ELSE 'none' END AS connection_status,
      CASE WHEN jsonb_typeof(x.item->'event_contexts') = 'array'
           THEN (SELECT COALESCE(jsonb_agg(to_jsonb(left(value, 100))), '[]'::jsonb)
                 FROM (SELECT value FROM jsonb_array_elements_text(x.item->'event_contexts') WITH ORDINALITY e(value, ord)
                       WHERE length(trim(value)) > 0 ORDER BY ord LIMIT 5) s)
           ELSE '[]'::jsonb END AS event_contexts,
      CASE WHEN jsonb_typeof(x.item->'shared_interests') = 'array'
           THEN (SELECT COALESCE(jsonb_agg(to_jsonb(left(value, 80))), '[]'::jsonb)
                 FROM (SELECT value FROM jsonb_array_elements_text(x.item->'shared_interests') WITH ORDINALITY e(value, ord)
                       WHERE length(trim(value)) > 0 ORDER BY ord LIMIT 10) s)
           ELSE '[]'::jsonb END AS shared_interests,
      NULLIF(x.item->>'first_encounter_at','')::timestamptz AS first_encounter_at,
      NULLIF(x.item->>'last_encounter_at','')::timestamptz AS last_encounter_at,
      COALESCE((x.item->>'has_conversation')::boolean, false) AS has_conversation
    FROM jsonb_array_elements(p_context) AS x(item)
    CROSS JOIN LATERAL (SELECT NULLIF(trim(x.item->>'nearify_profile_id'), '') AS nearify_profile_id) ids
    WHERE ids.nearify_profile_id IS NOT NULL
    ORDER BY x.nearify_profile_id
  ) clean
  JOIN nearify_identity_map nim ON nim.nearify_user_id = clean.nearify_profile_id
  JOIN community_experience_authorizations other_auth
    ON other_auth.community_id = nim.community_id
   AND other_auth.experience = 'nearify'
   AND other_auth.status = 'authorized'
   AND other_auth.discoverable = true
  WHERE nim.community_id <> v_community_id
  ON CONFLICT (community_id, nearify_profile_id) DO UPDATE SET
    encounter_count = EXCLUDED.encounter_count,
    connection_status = EXCLUDED.connection_status,
    event_contexts = EXCLUDED.event_contexts,
    shared_interests = EXCLUDED.shared_interests,
    first_encounter_at = EXCLUDED.first_encounter_at,
    last_encounter_at = EXCLUDED.last_encounter_at,
    has_conversation = EXCLUDED.has_conversation,
    synced_at = now();

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN jsonb_build_object('success', true, 'stored', v_count);
END;
$function$;
REVOKE ALL ON FUNCTION public.sync_nearify_relationship_context(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_nearify_relationship_context(jsonb) TO authenticated;

COMMIT;
