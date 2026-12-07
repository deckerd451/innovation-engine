-- DISPOSABLE LOCAL DATABASE ONLY. unlink_nearify_account(text) exactly as
-- deployed in production on 2026-12-07 (pg_get_functiondef md5
-- 33247b4aafcdc434d5d92242f1c67bb7), for run-db-tests.sh. Applied after
-- nearify-presence-authorization-bootstrap.sql.

CREATE OR REPLACE FUNCTION public.unlink_nearify_account(p_expected_nearify_user_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_community_id UUID;
  v_current_id   TEXT;
  v_deleted      INT := 0;
BEGIN
  IF p_expected_nearify_user_id IS NULL OR trim(p_expected_nearify_user_id) = '' THEN
    RETURN jsonb_build_object('success', false, 'error', 'p_expected_nearify_user_id is required');
  END IF;

  SELECT id INTO v_community_id
  FROM community
  WHERE user_id = auth.uid()
  LIMIT 1;

  IF v_community_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'No community profile found');
  END IF;

  SELECT nearify_user_id INTO v_current_id
  FROM nearify_identity_map
  WHERE community_id = v_community_id
  LIMIT 1;

  IF v_current_id IS NULL THEN
    -- Nothing to unlink — idempotent no-op, matching the previous
    -- contract's ('unlinked': false) case, not an error.
    RETURN jsonb_build_object('success', true, 'unlinked', false);
  END IF;

  IF v_current_id <> trim(p_expected_nearify_user_id) THEN
    -- The caller's belief about who is linked doesn't match reality —
    -- refuse outright. No delete, no revoke, no partial effect.
    RETURN jsonb_build_object('success', false, 'error', 'expected_mismatch');
  END IF;

  DELETE FROM nearify_identity_map WHERE community_id = v_community_id;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  UPDATE community_experience_authorizations
  SET status     = 'revoked',
      revoked_at = now(),
      updated_at = now()
  WHERE community_id = v_community_id
    AND experience   = 'nearify'
    AND status      != 'revoked';

  RETURN jsonb_build_object('success', true, 'unlinked', v_deleted > 0);
END;
$function$;
REVOKE ALL ON FUNCTION public.unlink_nearify_account(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.unlink_nearify_account(text) TO authenticated;
