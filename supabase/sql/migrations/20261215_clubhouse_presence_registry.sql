-- 20261215_clubhouse_presence_registry.sql
--
-- Clubhouse opt-in presence (charlestonhacks.com/clubhouse/): a minimal
-- server-controlled registry of which consenting members are visible in which
-- virtual room right now. NOT APPLIED. Apply by hand only after integration
-- testing passes and the migration is approved.
--
-- Approved behaviour (owner, 14 Dec 2026)
--   * explicit opt-in, off by default; verified member names only;
--   * the browser syncs every 10 seconds while visible, active and in the
--     foreground; a visible row is a 90-second lease; the browser leaves
--     after 5 minutes without interaction;
--   * no history: one row per open, visible browser tab, current state only;
--   * no Realtime: nothing here touches realtime.messages or a publication;
--   * expired rows are removed by every sync and, once
--     20261215b_clubhouse_presence_cleanup_job.sql is applied, every minute.
--
-- Shape
--   * private.clubhouse_presence: UNLOGGED (never WAL-logged, so never in
--     replicas, point-in-time recovery or physical backups, and emptied after
--     a crash). No names, no client grants, RLS on with no policies.
--   * public.clubhouse_presence_sync(session, room, known_tag): the single
--     request. Renews the caller's lease and returns who is visible as
--     [[name, room], ...] with the caller first, or {unchanged:true} when the
--     caller's last tag still matches.
--   * public.clubhouse_presence_leave(session): stop being visible.
--   * private.clubhouse_presence_cleanup(): removes expired rows; called by
--     the scheduled job; not callable by clients.
--
-- Identity comes only from the caller's session (auth.uid() -> the active
-- community profile through private.current_active_community_id(), deployed).
-- Nothing the browser sends is used as a name or identity. Names are read
-- live from public.community on every sync, so a disabled, hidden or renamed
-- member is reflected on the next sync of every viewer.
--
-- Adds 1 table and 3 functions. Changes no existing table, policy, grant,
-- publication or setting. Re-runnable.

BEGIN;

CREATE UNLOGGED TABLE IF NOT EXISTS private.clubhouse_presence (
  session_id   uuid PRIMARY KEY,
  community_id uuid NOT NULL REFERENCES public.community (id) ON DELETE CASCADE,
  room         text NOT NULL
               CHECK (room IN ('porch', 'lobby', 'lounge', 'workshop', 'sandbox', 'roof', 'cellar')),
  seen_at      timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS clubhouse_presence_member_idx ON private.clubhouse_presence (community_id);
CREATE INDEX IF NOT EXISTS clubhouse_presence_expiry_idx ON private.clubhouse_presence (expires_at);
ALTER TABLE private.clubhouse_presence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.clubhouse_presence FROM PUBLIC, anon, authenticated;
COMMENT ON TABLE private.clubhouse_presence IS
  'Clubhouse opt-in visibility. Current state only: a row is a 90-second lease for one browser tab. '
  'Ephemeral: exclude its data from every logical backup (pg_dump --exclude-table-data=private.clubhouse_presence, '
  'or supabase db dump --data-only -x private.clubhouse_presence). No client access.';

-- Who may appear: an active (not disabled), directory-visible member with a
-- completed profile and a name that is not blank. Same completeness rule as
-- the BBS (innovation-engine #548).
CREATE OR REPLACE FUNCTION private.clubhouse_presence_member()
RETURNS TABLE (community_id uuid, reason text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT c.id,
         CASE
           WHEN COALESCE(c.is_hidden, false) THEN 'profile_hidden'
           WHEN c.onboarding_completed IS NOT TRUE OR c.profile_completed IS NOT TRUE
             OR c.name IS NULL
             OR c.name !~ '[^\u0009-\u000d    -     　﻿]'
             THEN 'profile_incomplete'
         END
  FROM public.community AS c
  WHERE c.id = (SELECT private.current_active_community_id());
$function$;
REVOKE ALL ON FUNCTION private.clubhouse_presence_member() FROM PUBLIC, anon, authenticated;

-- The single request. Call on opt-in, on every room change and every 10
-- seconds while visible. p_known is the tag from the previous response.
CREATE OR REPLACE FUNCTION public.clubhouse_presence_sync(p_session uuid, p_room text, p_known text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  c_lease   constant interval := interval '90 seconds';
  c_renew   constant interval := interval '30 seconds';  -- skip the write while the lease has >= 60 s left
  v_cid     uuid;
  v_reason  text;
  v_owner   uuid;
  v_room    text;
  v_seen    timestamptz;
  v_written boolean := false;
  v_people  jsonb;
  v_tag     text;
BEGIN
  SELECT m.community_id, m.reason INTO v_cid, v_reason FROM private.clubhouse_presence_member() AS m;
  IF v_cid IS NULL THEN
    RAISE EXCEPTION 'An active CharlestonHacks member profile is required' USING ERRCODE = '42501';
  END IF;
  IF p_session IS NULL OR p_room IS NULL
     OR p_room NOT IN ('porch', 'lobby', 'lounge', 'workshop', 'sandbox', 'roof', 'cellar')
     OR (p_known IS NOT NULL AND p_known !~ '^[0-9a-f]{32}$') THEN
    RAISE EXCEPTION 'Invalid presence update' USING ERRCODE = '22023';
  END IF;
  IF v_reason IS NOT NULL THEN
    -- Not eligible to appear: make sure nothing of theirs is left visible.
    DELETE FROM private.clubhouse_presence WHERE community_id = v_cid;
    RETURN jsonb_build_object('ok', false, 'visible', false, 'reason', v_reason);
  END IF;

  -- Expired rows are never listed; removing them here keeps the table small
  -- even if the scheduled cleanup job is not running.
  DELETE FROM private.clubhouse_presence WHERE expires_at <= now();

  SELECT p.community_id, p.room, p.seen_at INTO v_owner, v_room, v_seen
  FROM private.clubhouse_presence AS p WHERE p.session_id = p_session;

  IF v_owner IS NOT NULL AND v_owner <> v_cid THEN
    -- A session id belongs to the member who created it.
    RAISE EXCEPTION 'Invalid presence update' USING ERRCODE = '22023';
  ELSIF v_owner IS NULL THEN
    -- New tab: serialize the cap checks so parallel first syncs can't exceed them.
    PERFORM pg_advisory_xact_lock(hashtextextended('clubhouse_presence', 0));
    IF (SELECT count(*) FROM private.clubhouse_presence WHERE community_id = v_cid AND expires_at > now()) >= 5 THEN
      RETURN jsonb_build_object('ok', false, 'visible', false, 'reason', 'too_many_tabs');
    END IF;
    IF (SELECT count(*) FROM private.clubhouse_presence WHERE expires_at > now()) >= 200 THEN
      RETURN jsonb_build_object('ok', false, 'visible', false, 'reason', 'clubhouse_full');
    END IF;
    INSERT INTO private.clubhouse_presence AS p (session_id, community_id, room, seen_at, expires_at)
    VALUES (p_session, v_cid, p_room, now(), now() + c_lease)
    ON CONFLICT (session_id) DO UPDATE
      SET room = EXCLUDED.room, seen_at = EXCLUDED.seen_at, expires_at = EXCLUDED.expires_at
      WHERE p.community_id = v_cid;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Invalid presence update' USING ERRCODE = '22023';
    END IF;
    v_written := true;
  ELSIF v_room IS DISTINCT FROM p_room OR v_seen <= now() - c_renew THEN
    UPDATE private.clubhouse_presence
    SET room = p_room, seen_at = now(), expires_at = now() + c_lease
    WHERE session_id = p_session AND community_id = v_cid;
    v_written := true;
  END IF;

  -- One entry per member, their most recently active visible tab, as a
  -- compact [name, room] pair (measured: less than half the bytes of an
  -- object per entry). The caller is always first.
  SELECT coalesce(jsonb_agg(jsonb_build_array(x.name, x.room)
                            ORDER BY x.you DESC, lower(x.name), x.name), '[]'::jsonb)
  INTO v_people
  FROM (
    SELECT DISTINCT ON (p.community_id)
           left(btrim(c.name), 80) AS name, p.room, (p.community_id = v_cid) AS you
    FROM private.clubhouse_presence AS p
    JOIN public.community AS c ON c.id = p.community_id
    WHERE p.expires_at > now()
      AND COALESCE(c.is_disabled, false) = false
      AND COALESCE(c.is_hidden, false) = false
      AND c.onboarding_completed IS TRUE AND c.profile_completed IS TRUE
      AND c.name ~ '[^\u0009-\u000d    -     　﻿]'
    ORDER BY p.community_id, p.seen_at DESC
  ) AS x;

  v_tag := md5(v_people::text);
  IF p_known IS NOT NULL AND p_known = v_tag THEN
    RETURN jsonb_build_object('ok', true, 'visible', true, 'tag', v_tag, 'unchanged', true);
  END IF;
  RETURN jsonb_build_object('ok', true, 'visible', true, 'tag', v_tag, 'people', v_people);
END;
$function$;

-- Stop being visible from one tab, or from every tab when p_session is null.
-- Works for any signed-in account, including one that was just disabled.
CREATE OR REPLACE FUNCTION public.clubhouse_presence_leave(p_session uuid DEFAULT NULL)
RETURNS void
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
  DELETE FROM private.clubhouse_presence AS p
  USING public.community AS c
  WHERE c.id = p.community_id
    AND c.user_id = (SELECT auth.uid())
    AND (SELECT auth.uid()) IS NOT NULL
    AND (p_session IS NULL OR p.session_id = p_session);
$function$;

-- Removes expired rows. Run every minute by the scheduled job; safe to run
-- by hand. Returns the number of rows removed.
CREATE OR REPLACE FUNCTION private.clubhouse_presence_cleanup()
RETURNS integer
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  n integer;
BEGIN
  DELETE FROM private.clubhouse_presence WHERE expires_at <= now();
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$function$;

REVOKE ALL ON FUNCTION private.clubhouse_presence_cleanup() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.clubhouse_presence_sync(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.clubhouse_presence_leave(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.clubhouse_presence_sync(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.clubhouse_presence_leave(uuid) TO authenticated;

COMMIT;
