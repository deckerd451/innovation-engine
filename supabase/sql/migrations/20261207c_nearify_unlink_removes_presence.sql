-- Disconnecting Nearify removes the member's Nearify event check-ins
-- (Phase 2 of the Nearify x Innovation Engine review, 2026-12-07).
--
-- unlink_nearify_account deleted the identity mapping and revoked Nearify
-- authorization, but kept every nearify_event_presence row the member's
-- check-ins had created (event id, event name, start, joined/left, live).
-- Nothing read them after revocation, but they stayed indefinitely. Now the
-- same call, in the same transaction, also deletes the member's own
-- presence rows and reports how many: 'presence_removed'.
--
--   - Only the caller's own rows (resolved from auth.uid(), as before).
--   - Only on a successful unlink: a mismatched expected id still refuses
--     with no effect at all; "nothing to unlink" still changes nothing.
--   - Immediate, no grace period. Presence comes back only if the member
--     links again and checks in again; it is not restorable.
--   - Not touched: interaction_edges (they belong to two people; since
--     20261207b People you met hides anyone whose authorization is not
--     active) and any other table.
--
-- Production had no presence rows for revoked members on 2026-12-07, so
-- nothing existing is deleted by applying this; it governs future unlinks.
--
-- Guarded: stops, changing nothing, unless the deployed function is the
-- reviewed one (md5 of pg_get_functiondef 33247b4aafcdc434d5d92242f1c67bb7,
-- production on 2026-12-07) or this migration's own version.
--
-- Rollback: supabase/sql/rollback/20261207c_nearify_unlink_removes_presence_rollback.sql
-- (restores the 2026-12-07 production function byte for byte; rows already
-- deleted stay deleted). Idempotent. No table, column, policy or grant changes.

BEGIN;

DO $$
DECLARE
  v_def TEXT;
BEGIN
  IF to_regprocedure('public.unlink_nearify_account(text)') IS NULL THEN
    RAISE EXCEPTION 'unlink_nearify_account(text) is missing; not applying';
  END IF;
  IF to_regclass('public.nearify_event_presence') IS NULL THEN
    RAISE EXCEPTION 'nearify_event_presence is missing; not applying';
  END IF;
  v_def := pg_get_functiondef('public.unlink_nearify_account(text)'::regprocedure);
  IF md5(v_def) <> '33247b4aafcdc434d5d92242f1c67bb7'
     AND v_def NOT LIKE '%presence_removed%' THEN
    RAISE EXCEPTION 'unlink_nearify_account is not the reviewed definition (md5 %); not applying', md5(v_def);
  END IF;
END $$;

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
  v_presence     INT := 0;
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

  -- Disconnecting removes the member's own Nearify event check-ins.
  DELETE FROM nearify_event_presence WHERE community_id = v_community_id;
  GET DIAGNOSTICS v_presence = ROW_COUNT;

  RETURN jsonb_build_object('success', true, 'unlinked', v_deleted > 0, 'presence_removed', v_presence);
END;
$function$;

COMMIT;
