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
--   * names are shown only to members visible in the same room; every other
--     room is reported as a count of members (enforced here, not in the browser);
--   * at most 50 visible tabs in the whole Clubhouse; anyone refused keeps
--     playing invisibly;
--   * no history: one row per open, visible browser tab, current state only;
--   * no Realtime: nothing here touches realtime.messages or a publication;
--   * expired rows are removed by every sync and, once
--     20261215b_clubhouse_presence_cleanup_job.sql is applied, every minute;
--   * a request is honoured only while the caller's Auth session still exists,
--     so an access token kept after sign-out stops working at once;
--   * operators can pause presence instantly, without touching gameplay
--     (private.clubhouse_presence_switch; see docs/CLUBHOUSE_PRESENCE.md).
--
-- Shape
--   * private.clubhouse_presence: UNLOGGED (never WAL-logged, so never in
--     replicas, point-in-time recovery or physical backups, and emptied after
--     a crash). No names, no client grants, RLS on with no policies.
--   * public.clubhouse_presence_sync(session, room, known_tag): the single
--     request. Renews the caller's lease and returns
--       {room, people: [names in that room, caller first], counts: {room: n}}
--     or {unchanged: true} when the caller's last tag still matches.
--   * public.clubhouse_presence_leave(session): stop being visible.
--   * private.clubhouse_presence_cleanup(): removes expired rows; called by
--     the scheduled job; not callable by clients.
--   * private.clubhouse_presence_switch: one row, enabled true/false. When
--     false every sync answers {ok:false, reason:'paused'} and removes the
--     caller's rows. Operator-only.
--
-- One member, one place: a member with several tabs is counted once, in the
-- room they entered most recently (entered_at; lease renewals don't move
-- them). "room" in the response is where the caller is shown, and the names
-- returned are only those of members shown in that same room. To see a
-- room's names you must be shown there yourself.
--
-- Identity comes only from the caller's session (auth.uid() -> the active
-- community profile through private.current_active_community_id(), deployed),
-- and only while that session is live: the JWT's session_id must still be a
-- row in auth.sessions for the same user (Auth deletes it at sign-out) and
-- not past its not_after. This is a per-request check inside this function;
-- no Auth or project setting changes.
-- Nothing the browser sends is used as a name or identity. Names are read
-- live from public.community on every sync, so a disabled, hidden or renamed
-- member is reflected on the next sync of every viewer.
--
-- Adds 2 tables and 5 functions. Changes no existing table, policy, grant,
-- publication or setting. Re-runnable.

BEGIN;

CREATE UNLOGGED TABLE IF NOT EXISTS private.clubhouse_presence (
  session_id   uuid PRIMARY KEY,
  community_id uuid NOT NULL REFERENCES public.community (id) ON DELETE CASCADE,
  room         text NOT NULL
               CHECK (room IN ('porch', 'lobby', 'lounge', 'workshop', 'sandbox', 'roof', 'cellar')),
  entered_at   timestamptz NOT NULL DEFAULT now(),
  seen_at      timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS clubhouse_presence_member_idx ON private.clubhouse_presence (community_id);
CREATE INDEX IF NOT EXISTS clubhouse_presence_expiry_idx ON private.clubhouse_presence (expires_at);
ALTER TABLE private.clubhouse_presence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.clubhouse_presence FROM PUBLIC, anon, authenticated;
-- Operator switch: one row. Normal (logged) table so the setting survives restarts.
CREATE TABLE IF NOT EXISTS private.clubhouse_presence_switch (
  id         boolean PRIMARY KEY DEFAULT true CHECK (id),
  enabled    boolean NOT NULL DEFAULT true,
  changed_at timestamptz NOT NULL DEFAULT now(),
  note       text
);
INSERT INTO private.clubhouse_presence_switch (id) VALUES (true) ON CONFLICT (id) DO NOTHING;
ALTER TABLE private.clubhouse_presence_switch ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.clubhouse_presence_switch FROM PUBLIC, anon, authenticated;
COMMENT ON TABLE private.clubhouse_presence_switch IS
  'Clubhouse presence on/off. UPDATE ... SET enabled = false pauses presence for everyone at once; gameplay is unaffected.';

COMMENT ON TABLE private.clubhouse_presence IS
  'Clubhouse opt-in visibility. Current state only: a row is a 90-second lease for one browser tab. '
  'Ephemeral: exclude its data from every logical backup (pg_dump --exclude-table-data=private.clubhouse_presence, '
  'or supabase db dump --data-only -x private.clubhouse_presence). No client access.';

-- A name that is not blank (any Unicode whitespace counts as blank). Same
-- character class as the BBS completeness rule (innovation-engine #548).
CREATE OR REPLACE FUNCTION private.clubhouse_presence_named(p_name text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $function$
  SELECT p_name IS NOT NULL AND p_name ~ '[^\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]';
$function$;
REVOKE ALL ON FUNCTION private.clubhouse_presence_named(text) FROM PUBLIC, anon, authenticated;

-- Who may appear: an active (not disabled), directory-visible member with a
-- completed profile and a name that is not blank, calling with a live Auth
-- session. No row (so the caller is refused) when the session has ended.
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
             OR NOT private.clubhouse_presence_named(c.name)
             THEN 'profile_incomplete'
         END
  FROM public.community AS c
  WHERE c.id = (SELECT private.current_active_community_id())
    AND EXISTS (
      SELECT 1 FROM auth.sessions AS s
      WHERE s.id = (SELECT nullif(auth.jwt() ->> 'session_id', '')::uuid)
        AND s.user_id = (SELECT auth.uid())
        AND (s.not_after IS NULL OR s.not_after > now())
    );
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
  c_lease    constant interval := interval '90 seconds';
  c_renew    constant interval := interval '30 seconds';  -- skip the write while the lease has >= 60 s left
  c_max_tabs constant integer  := 5;                       -- per member
  c_capacity constant integer  := 50;                      -- visible tabs in the whole Clubhouse
  v_cid      uuid;
  v_reason   text;
  v_owner    uuid;
  v_room     text;
  v_seen     timestamptz;
  v_shown    text;
  v_people   jsonb;
  v_counts   jsonb;
  v_tag      text;
BEGIN
  SELECT m.community_id, m.reason INTO v_cid, v_reason FROM private.clubhouse_presence_member() AS m;
  IF v_cid IS NULL THEN
    RAISE EXCEPTION 'An active CharlestonHacks member profile and a current sign-in are required' USING ERRCODE = '42501';
  END IF;
  IF p_session IS NULL OR p_room IS NULL
     OR p_room NOT IN ('porch', 'lobby', 'lounge', 'workshop', 'sandbox', 'roof', 'cellar')
     OR (p_known IS NOT NULL AND p_known !~ '^[0-9a-f]{32}$') THEN
    RAISE EXCEPTION 'Invalid presence update' USING ERRCODE = '22023';
  END IF;
  IF NOT (SELECT w.enabled FROM private.clubhouse_presence_switch AS w WHERE w.id) THEN
    -- Paused by an operator: nothing is shown or kept.
    DELETE FROM private.clubhouse_presence WHERE community_id = v_cid;
    RETURN jsonb_build_object('ok', false, 'visible', false, 'reason', 'paused');
  END IF;
  IF v_reason IS NOT NULL THEN
    -- Not eligible to appear: make sure nothing of theirs is left visible.
    DELETE FROM private.clubhouse_presence WHERE community_id = v_cid;
    RETURN jsonb_build_object('ok', false, 'visible', false, 'reason', v_reason);
  END IF;

  -- Expired rows are never shown or counted; removing them here keeps the
  -- table small even if the scheduled cleanup job is not running.
  DELETE FROM private.clubhouse_presence WHERE expires_at <= now();

  SELECT p.community_id, p.room, p.seen_at INTO v_owner, v_room, v_seen
  FROM private.clubhouse_presence AS p WHERE p.session_id = p_session;

  IF v_owner IS NOT NULL AND v_owner <> v_cid THEN
    -- A session id belongs to the member who created it.
    RAISE EXCEPTION 'Invalid presence update' USING ERRCODE = '22023';
  ELSIF v_owner IS NULL THEN
    -- New tab: serialize the cap checks so parallel first syncs can't exceed them.
    PERFORM pg_advisory_xact_lock(hashtextextended('clubhouse_presence', 0));
    IF (SELECT count(*) FROM private.clubhouse_presence WHERE community_id = v_cid AND expires_at > now()) >= c_max_tabs THEN
      RETURN jsonb_build_object('ok', false, 'visible', false, 'reason', 'too_many_tabs');
    END IF;
    IF (SELECT count(*) FROM private.clubhouse_presence WHERE expires_at > now()) >= c_capacity THEN
      RETURN jsonb_build_object('ok', false, 'visible', false, 'reason', 'clubhouse_full');
    END IF;
    INSERT INTO private.clubhouse_presence AS p (session_id, community_id, room, entered_at, seen_at, expires_at)
    VALUES (p_session, v_cid, p_room, now(), now(), now() + c_lease)
    ON CONFLICT (session_id) DO UPDATE
      SET room = EXCLUDED.room, entered_at = EXCLUDED.entered_at, seen_at = EXCLUDED.seen_at, expires_at = EXCLUDED.expires_at
      WHERE p.community_id = v_cid;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Invalid presence update' USING ERRCODE = '22023';
    END IF;
  ELSIF v_room IS DISTINCT FROM p_room THEN
    UPDATE private.clubhouse_presence
    SET room = p_room, entered_at = now(), seen_at = now(), expires_at = now() + c_lease
    WHERE session_id = p_session AND community_id = v_cid;
  ELSIF v_seen <= now() - c_renew THEN
    UPDATE private.clubhouse_presence
    SET seen_at = now(), expires_at = now() + c_lease
    WHERE session_id = p_session AND community_id = v_cid;
  END IF;

  -- Each eligible member once, in the room they entered most recently. Names
  -- only for the room the caller is shown in (caller first); every room as a
  -- count of members, no names.
  WITH shown AS (
    SELECT DISTINCT ON (p.community_id) p.community_id, left(btrim(c.name), 80) AS name, p.room
    FROM private.clubhouse_presence AS p
    JOIN public.community AS c ON c.id = p.community_id
    WHERE p.expires_at > now()
      AND COALESCE(c.is_disabled, false) = false
      AND COALESCE(c.is_hidden, false) = false
      AND c.onboarding_completed IS TRUE AND c.profile_completed IS TRUE
      AND private.clubhouse_presence_named(c.name)
    ORDER BY p.community_id, p.entered_at DESC, p.seen_at DESC
  ), mine AS (
    SELECT s.room FROM shown AS s WHERE s.community_id = v_cid
  )
  SELECT (SELECT m.room FROM mine AS m),
         (SELECT coalesce(jsonb_agg(s.name ORDER BY (s.community_id = v_cid) DESC, lower(s.name), s.name), '[]'::jsonb)
          FROM shown AS s WHERE s.room = (SELECT m.room FROM mine AS m)),
         (SELECT coalesce(jsonb_object_agg(x.room, x.n), '{}'::jsonb)
          FROM (SELECT s.room, count(*) AS n FROM shown AS s GROUP BY s.room) AS x)
  INTO v_shown, v_people, v_counts;

  v_tag := md5(jsonb_build_array(v_shown, v_people, v_counts)::text);
  IF p_known IS NOT NULL AND p_known = v_tag THEN
    RETURN jsonb_build_object('ok', true, 'visible', true, 'tag', v_tag, 'unchanged', true);
  END IF;
  RETURN jsonb_build_object('ok', true, 'visible', true, 'tag', v_tag,
                            'room', v_shown, 'people', v_people, 'counts', v_counts);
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
