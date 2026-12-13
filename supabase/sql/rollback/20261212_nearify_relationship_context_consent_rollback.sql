-- Rollback for 20261212_nearify_relationship_context_consent.sql.
BEGIN;

DROP TRIGGER IF EXISTS trg_reset_nearify_relationship_context_on_relink
  ON public.community_experience_authorizations;
DROP FUNCTION IF EXISTS public.reset_nearify_relationship_context_on_relink();

DROP TRIGGER IF EXISTS trg_clear_nearify_relationship_context_on_unlink
  ON public.nearify_identity_map;
DROP FUNCTION IF EXISTS public.clear_nearify_relationship_context_on_unlink();

DROP FUNCTION IF EXISTS public.sync_nearify_relationship_context(text, jsonb);
DROP FUNCTION IF EXISTS public.nearify_try_timestamptz(text);
DROP TABLE IF EXISTS public.nearify_relationship_context;

DROP FUNCTION IF EXISTS public.set_nearify_permissions(boolean, boolean, boolean, boolean);
ALTER TABLE public.community_experience_authorizations
  DROP COLUMN IF EXISTS share_relationship_context;

-- Restore the prior permissions response shape after dropping the new column.
CREATE OR REPLACE FUNCTION public.get_nearify_permissions()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_community_id uuid;
  v_row public.community_experience_authorizations%ROWTYPE;
BEGIN
  SELECT id INTO v_community_id FROM public.community WHERE user_id = auth.uid() LIMIT 1;
  IF v_community_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'No community profile found');
  END IF;
  SELECT * INTO v_row FROM public.community_experience_authorizations
  WHERE community_id = v_community_id AND experience = 'nearify';
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', true, 'status', 'none',
      'share_presence', false, 'use_context', false, 'discoverable', false, 'choices_confirmed', false);
  END IF;
  RETURN jsonb_build_object('success', true, 'status', v_row.status,
    'share_presence', v_row.share_presence, 'use_context', v_row.use_context,
    'discoverable', v_row.discoverable,
    'choices_confirmed', v_row.choices_confirmed_at IS NOT NULL);
END;
$function$;
REVOKE ALL ON FUNCTION public.get_nearify_permissions() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_nearify_permissions() TO authenticated;

-- Restore the prior three-choice RPC.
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
  v_removed integer := 0;
BEGIN
  SELECT id INTO v_community_id FROM public.community WHERE user_id = auth.uid() LIMIT 1;
  IF v_community_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'No community profile found');
  END IF;

  SELECT status INTO v_status
  FROM public.community_experience_authorizations
  WHERE community_id = v_community_id AND experience = 'nearify'
  FOR UPDATE;

  IF v_status IS NULL OR v_status NOT IN ('authorized', 'needs_reconfirmation') THEN
    RETURN jsonb_build_object('success', false, 'error', 'Nearify is not connected');
  END IF;

  UPDATE public.community_experience_authorizations
  SET share_presence = COALESCE(p_share_presence, share_presence),
      use_context = COALESCE(p_use_context, use_context),
      discoverable = COALESCE(p_discoverable, discoverable),
      choices_confirmed_at = now(),
      updated_at = now()
  WHERE community_id = v_community_id AND experience = 'nearify';

  IF p_share_presence IS FALSE THEN
    DELETE FROM public.nearify_event_presence WHERE community_id = v_community_id;
    GET DIAGNOSTICS v_removed = ROW_COUNT;
  END IF;

  RETURN public.get_nearify_permissions() || jsonb_build_object('presence_removed', v_removed);
END;
$function$;
REVOKE ALL ON FUNCTION public.set_nearify_permissions(boolean, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_nearify_permissions(boolean, boolean, boolean) TO authenticated;

COMMIT;
