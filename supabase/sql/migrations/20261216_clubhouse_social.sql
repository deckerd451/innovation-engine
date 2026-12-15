-- 20261216_clubhouse_social.sql
--
-- Clubhouse social interaction, Phase 1: WAVE, WAVE TO and SAY between real
-- members visible in the same Clubhouse room. NOT APPLIED. Apply by hand only
-- after review, the integration tests (.github/workflows/clubhouse-social-
-- integration.yml) and explicit approval of the moderation policy.
-- Design and security review: charlestonhacks.github.io docs/clubhouse/social-phase1.md
--
-- Depends on 20261215_clubhouse_presence_registry.sql (applied). Presence is
-- not changed: public.clubhouse_social_sync calls public.clubhouse_presence_sync
-- unchanged and adds the room's new messages to its answer, so the browser
-- makes the same number of requests as today.
--
-- Rules, all enforced here:
--   * Only members who pass private.clubhouse_presence_member() (active,
--     directory-visible, completed and named profile, live Auth session) and
--     are VISIBLE (a live presence row) can send or receive.
--   * The room is the server's: the room the member is shown in (their most
--     recently entered live tab). A tab shown elsewhere cannot post.
--   * A message reaches only members shown in that room now, who entered it
--     at or before the message, and who have not blocked (or been blocked by)
--     the sender. Nothing said before you arrived is ever returned.
--   * Names come only from public.community.name. Text is cleaned here (and
--     again in the browser) and rendered as plain text.
--   * Messages are ephemeral: an UNLOGGED table (not in backups or the WAL),
--     deleted after 10 minutes. No conversation history is kept.
--   * Reports keep a copy of the one reported message, for admins only, and
--     only while private.clubhouse_social_switch.reports_enabled is true
--     (off by default until the moderation policy is approved). Deleted 30
--     days after resolution and at most 90 days after the report.
--   * Rate limits per member, per room and overall; blocks (persistent, both
--     ways, silent); moderator silences; an operator switch (off by default).
--   * Moderation (reports, removal, silences) only for DESIGNATED MODERATORS:
--     an active admin (private.is_admin()) who is also listed in
--     private.clubhouse_social_moderators. Checked here on every call; the
--     moderation panel (charlestonhacks.github.io /clubhouse/moderate/) only
--     displays what these functions return.
--
-- Re-runnable: objects are created if missing and functions replaced.

BEGIN;

DO $guard$
BEGIN
  IF to_regprocedure('public.clubhouse_presence_sync(uuid, text, text)') IS NULL
     OR to_regprocedure('private.clubhouse_presence_member()') IS NULL
     OR to_regprocedure('private.is_admin()') IS NULL THEN
    RAISE EXCEPTION 'Apply 20261215_clubhouse_presence_registry.sql first (and private.is_admin must exist)';
  END IF;
END
$guard$;

-- ---------------------------------------------------------------- tables

CREATE TABLE IF NOT EXISTS private.clubhouse_social_switch (
  id              boolean PRIMARY KEY DEFAULT true CHECK (id),
  enabled         boolean NOT NULL DEFAULT false,
  reports_enabled boolean NOT NULL DEFAULT false,
  changed_at      timestamptz NOT NULL DEFAULT now(),
  note            text
);
INSERT INTO private.clubhouse_social_switch (id) VALUES (true) ON CONFLICT (id) DO NOTHING;
COMMENT ON TABLE private.clubhouse_social_switch IS
  'Clubhouse social: operator switch (enabled) and moderation-policy switch (reports_enabled). Both off until approved. ops/clubhouse_social_pause.sql and _resume.sql.';

-- Delivery receipts: an HMAC per (message, member) proves the server sent that
-- message to that member, so reports and blocks can only name messages the
-- member actually received. The key never leaves the database.
CREATE TABLE IF NOT EXISTS private.clubhouse_social_secret (
  id  boolean PRIMARY KEY DEFAULT true CHECK (id),
  key bytea NOT NULL DEFAULT extensions.gen_random_bytes(32)
);
INSERT INTO private.clubhouse_social_secret (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

CREATE UNLOGGED TABLE IF NOT EXISTS private.clubhouse_social_messages (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  room        text NOT NULL CHECK (room IN ('porch', 'lobby', 'lounge', 'workshop', 'sandbox', 'roof', 'cellar')),
  sender      uuid NOT NULL,
  sender_name text NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('say', 'wave')),
  text        text CHECK (text IS NULL OR char_length(text) BETWEEN 1 AND 280),
  target      uuid,
  target_name text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS clubhouse_social_messages_room_idx ON private.clubhouse_social_messages (room, id);
CREATE INDEX IF NOT EXISTS clubhouse_social_messages_sender_idx ON private.clubhouse_social_messages (sender, created_at);
CREATE INDEX IF NOT EXISTS clubhouse_social_messages_age_idx ON private.clubhouse_social_messages (created_at);
COMMENT ON TABLE private.clubhouse_social_messages IS
  'Clubhouse room talk in transit. UNLOGGED, deleted after 10 minutes. Not history: never read except by clubhouse_social_* functions.';

CREATE UNLOGGED TABLE IF NOT EXISTS private.clubhouse_social_retracted (
  message_id   bigint PRIMARY KEY,
  retracted_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS private.clubhouse_social_blocks (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  blocker    uuid NOT NULL REFERENCES public.community (id) ON DELETE CASCADE,
  blocked    uuid NOT NULL REFERENCES public.community (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (blocker, blocked),
  CHECK (blocker <> blocked)
);
CREATE INDEX IF NOT EXISTS clubhouse_social_blocks_blocked_idx ON private.clubhouse_social_blocks (blocked);
COMMENT ON TABLE private.clubhouse_social_blocks IS
  'A member''s own Clubhouse blocks. Kept until they unblock; removed with either profile.';

CREATE TABLE IF NOT EXISTS private.clubhouse_social_reports (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id  bigint NOT NULL,
  reporter    uuid NOT NULL REFERENCES public.community (id) ON DELETE CASCADE,
  sender      uuid NOT NULL REFERENCES public.community (id) ON DELETE CASCADE,
  sender_name text NOT NULL,
  room        text NOT NULL,
  kind        text NOT NULL,
  text        text,
  target_name text,
  sent_at     timestamptz NOT NULL,
  reason      text NOT NULL CHECK (reason IN ('spam', 'harassment', 'unsafe', 'impersonation', 'other')),
  note        text CHECK (note IS NULL OR char_length(note) <= 500),
  created_at  timestamptz NOT NULL DEFAULT now(),
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'dismissed', 'actioned')),
  action      text,
  resolved_at timestamptz,
  resolved_by uuid,
  resolution_note text CHECK (resolution_note IS NULL OR char_length(resolution_note) <= 500),
  UNIQUE (reporter, message_id)
);
CREATE INDEX IF NOT EXISTS clubhouse_social_reports_status_idx ON private.clubhouse_social_reports (status, created_at);
COMMENT ON TABLE private.clubhouse_social_reports IS
  'Reported Clubhouse messages (that message only). Admins only. Deleted 30 days after resolution, 90 days after the report at most.';

CREATE TABLE IF NOT EXISTS private.clubhouse_social_moderators (
  community_id uuid PRIMARY KEY REFERENCES public.community (id) ON DELETE CASCADE,
  added_at     timestamptz NOT NULL DEFAULT now(),
  note         text
);
COMMENT ON TABLE private.clubhouse_social_moderators IS
  'Designated Clubhouse moderators. Must also be active admins. ops/clubhouse_social_moderator_add.sql and _remove.sql.';

CREATE TABLE IF NOT EXISTS private.clubhouse_social_silences (
  community_id uuid PRIMARY KEY REFERENCES public.community (id) ON DELETE CASCADE,
  until        timestamptz NOT NULL,
  reason       text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  created_by   uuid
);

DO $lock$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['clubhouse_social_switch', 'clubhouse_social_secret', 'clubhouse_social_messages',
                           'clubhouse_social_retracted', 'clubhouse_social_blocks', 'clubhouse_social_reports',
                           'clubhouse_social_silences', 'clubhouse_social_moderators'] LOOP
    EXECUTE format('ALTER TABLE private.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE private.%I FROM PUBLIC, anon, authenticated', t);
  END LOOP;
END
$lock$;

-- ---------------------------------------------------------------- helpers

-- Member text, cleaned: control, format, bidi and zero-width characters, the
-- game's character mark (U+25C7) and real-member mark (U+25CF) removed; whitespace
-- (including newlines) collapsed to single spaces.
CREATE OR REPLACE FUNCTION private.clubhouse_social_clean(p text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $function$
  -- The character classes are built from code points with chr(), so this file
  -- contains no backslash escapes for any SQL transport to rewrite.
  WITH cls AS (
    SELECT
      '[' || (SELECT string_agg(chr(r.lo) || CASE WHEN r.hi > r.lo THEN '-' || chr(r.hi) ELSE '' END, '' ORDER BY r.lo)
              FROM (VALUES (1, 8), (11, 12), (14, 31), (127, 159), (173, 173), (847, 847), (1564, 1564), (4447, 4448),
                           (6068, 6069), (6155, 6158), (8203, 8207), (8234, 8238), (8288, 8303), (9671, 9671), (9679, 9679),
                           (12644, 12644), (65279, 65279), (65529, 65531)) AS r(lo, hi)) || ']' AS strip,
      '[[:space:]' || chr(160) || chr(5760) || chr(8192) || '-' || chr(8202) || chr(8232) || chr(8233) || chr(8239)
        || chr(8287) || chr(12288) || ']+' AS space
  )
  SELECT btrim(regexp_replace(regexp_replace(coalesce(p, ''), cls.strip, '', 'g'), cls.space, ' ', 'g')) FROM cls;
$function$;

-- Members shown in a room right now (the same rule presence uses), with names.
CREATE OR REPLACE FUNCTION private.clubhouse_social_room(p_room text)
RETURNS TABLE (community_id uuid, name text, entered_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT s.community_id, s.name, s.entered_at FROM (
    SELECT DISTINCT ON (p.community_id) p.community_id, left(btrim(c.name), 80) AS name, p.room, p.entered_at
    FROM private.clubhouse_presence AS p
    JOIN public.community AS c ON c.id = p.community_id
    WHERE p.expires_at > now()
      AND COALESCE(c.is_disabled, false) = false
      AND COALESCE(c.is_hidden, false) = false
      AND c.onboarding_completed IS TRUE AND c.profile_completed IS TRUE
      AND private.clubhouse_presence_named(c.name)
    ORDER BY p.community_id, p.entered_at DESC, p.seen_at DESC
  ) AS s
  WHERE s.room = p_room;
$function$;

-- The room a member is shown in, and when they entered it.
CREATE OR REPLACE FUNCTION private.clubhouse_social_shown(p_cid uuid)
RETURNS TABLE (session_id uuid, room text, entered_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT p.session_id, p.room, p.entered_at
  FROM private.clubhouse_presence AS p
  WHERE p.community_id = p_cid AND p.expires_at > now()
  ORDER BY p.entered_at DESC, p.seen_at DESC
  LIMIT 1;
$function$;

CREATE OR REPLACE FUNCTION private.clubhouse_social_blocked(a uuid, b uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT EXISTS (SELECT 1 FROM private.clubhouse_social_blocks AS k
                 WHERE (k.blocker = a AND k.blocked = b) OR (k.blocker = b AND k.blocked = a));
$function$;

CREATE OR REPLACE FUNCTION private.clubhouse_social_receipt(p_message bigint, p_cid uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT left(encode(extensions.hmac(convert_to(p_message::text || ':' || p_cid::text, 'UTF8'), s.key, 'sha256'), 'hex'), 32)
  FROM private.clubhouse_social_secret AS s WHERE s.id;
$function$;

-- Resolve a name typed by a member to one member shown in the same room:
-- exact (case-insensitive) first, then a unique start of the name. Never
-- yourself, never across a block. Returns (id, name) or a reason.
CREATE OR REPLACE FUNCTION private.clubhouse_social_find(p_cid uuid, p_room text, p_name text)
RETURNS TABLE (community_id uuid, name text, reason text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_t     text := lower(private.clubhouse_social_clean(p_name));
  v_exact integer;
  v_start integer;
BEGIN
  IF v_t = '' OR char_length(v_t) > 80 THEN
    RETURN QUERY SELECT NULL::uuid, NULL::text, 'not_here'::text; RETURN;
  END IF;
  SELECT count(*) FILTER (WHERE lower(r.name) = v_t), count(*)
  INTO v_exact, v_start
  FROM private.clubhouse_social_room(p_room) AS r
  WHERE r.community_id <> p_cid AND NOT private.clubhouse_social_blocked(p_cid, r.community_id)
    AND left(lower(r.name), char_length(v_t)) = v_t;
  IF v_exact = 1 OR (v_exact = 0 AND v_start = 1) THEN
    RETURN QUERY
      SELECT r.community_id, r.name, NULL::text
      FROM private.clubhouse_social_room(p_room) AS r
      WHERE r.community_id <> p_cid AND NOT private.clubhouse_social_blocked(p_cid, r.community_id)
        AND (CASE WHEN v_exact = 1 THEN lower(r.name) = v_t ELSE left(lower(r.name), char_length(v_t)) = v_t END);
  ELSE
    RETURN QUERY SELECT NULL::uuid, NULL::text, CASE WHEN v_start = 0 THEN 'not_here' ELSE 'ambiguous' END;
  END IF;
END;
$function$;

-- The calling member, if eligible and not paused. Raises for no member /
-- no live session (42501), like presence.
CREATE OR REPLACE FUNCTION private.clubhouse_social_caller()
RETURNS TABLE (community_id uuid, reason text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_cid uuid; v_reason text; v_until timestamptz;
BEGIN
  SELECT m.community_id, m.reason INTO v_cid, v_reason FROM private.clubhouse_presence_member() AS m;
  IF v_cid IS NULL THEN
    RAISE EXCEPTION 'An active CharlestonHacks member profile and a current sign-in are required' USING ERRCODE = '42501';
  END IF;
  IF v_reason IS NULL AND NOT (SELECT w.enabled FROM private.clubhouse_presence_switch AS w WHERE w.id) THEN v_reason := 'paused'; END IF;
  IF v_reason IS NULL AND NOT (SELECT w.enabled FROM private.clubhouse_social_switch AS w WHERE w.id) THEN v_reason := 'social_off'; END IF;
  IF v_reason IS NULL THEN
    SELECT s.until INTO v_until FROM private.clubhouse_social_silences AS s WHERE s.community_id = v_cid AND s.until > now();
    IF v_until IS NOT NULL THEN v_reason := 'silenced'; END IF;
  END IF;
  RETURN QUERY SELECT v_cid, v_reason;
END;
$function$;

-- ---------------------------------------------------------------- sync

-- Replaces clubhouse_presence_sync in the browser: the same presence answer,
-- plus { social: { on, messages, removed, cursor, active } }.
CREATE OR REPLACE FUNCTION public.clubhouse_social_sync(p_session uuid, p_room text, p_known text DEFAULT NULL, p_after bigint DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_res    jsonb;
  v_cid    uuid;
  v_room   text;
  v_since  timestamptz;
  v_msgs   jsonb;
  v_gone   jsonb;
  v_cursor bigint;
  v_active boolean;
BEGIN
  IF p_after IS NOT NULL AND p_after < 0 THEN
    RAISE EXCEPTION 'Invalid presence update' USING ERRCODE = '22023';
  END IF;
  v_res := public.clubhouse_presence_sync(p_session, p_room, p_known);
  IF NOT COALESCE((v_res ->> 'ok')::boolean, false)
     OR NOT (SELECT w.enabled FROM private.clubhouse_social_switch AS w WHERE w.id) THEN
    RETURN v_res || jsonb_build_object('social', jsonb_build_object('on', false));
  END IF;

  SELECT m.community_id INTO v_cid FROM private.clubhouse_presence_member() AS m;
  SELECT s.room, s.entered_at INTO v_room, v_since FROM private.clubhouse_social_shown(v_cid) AS s;

  WITH mine AS (
    SELECT m.* FROM private.clubhouse_social_messages AS m
    WHERE m.room = v_room
      AND m.created_at >= v_since
      AND m.created_at > now() - interval '2 minutes'
      AND m.id > COALESCE(p_after, 0)
      AND NOT private.clubhouse_social_blocked(v_cid, m.sender)
      AND (m.target IS NULL OR NOT private.clubhouse_social_blocked(v_cid, m.target))
    ORDER BY m.id
    LIMIT 30
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', m.id, 'kind', m.kind, 'name', m.sender_name, 'you', m.sender = v_cid,
           'text', m.text, 'to', m.target_name, 'to_you', m.target IS NOT DISTINCT FROM v_cid,
           'at', m.created_at, 'r', private.clubhouse_social_receipt(m.id, v_cid)) ORDER BY m.id), '[]'::jsonb),
         max(m.id)
  INTO v_msgs, v_cursor FROM mine AS m;

  SELECT coalesce(jsonb_agg(r.message_id), '[]'::jsonb) INTO v_gone
  FROM private.clubhouse_social_retracted AS r WHERE r.retracted_at > now() - interval '2 minutes';

  SELECT EXISTS (SELECT 1 FROM private.clubhouse_social_messages AS m
                 WHERE m.room = v_room AND m.created_at > now() - interval '60 seconds' AND m.created_at >= v_since)
  INTO v_active;

  RETURN v_res || jsonb_build_object('social', jsonb_build_object(
    'on', true, 'messages', v_msgs, 'removed', v_gone,
    'cursor', GREATEST(COALESCE(p_after, 0), COALESCE(v_cursor, 0)), 'active', v_active));
END;
$function$;

-- ---------------------------------------------------------------- send

CREATE OR REPLACE FUNCTION public.clubhouse_social_send(p_session uuid, p_kind text, p_text text DEFAULT NULL, p_target text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_cid    uuid;
  v_reason text;
  v_room   text;
  v_shown  uuid;
  v_name   text;
  v_text   text;
  v_tid    uuid;
  v_tname  text;
  v_id     bigint;
BEGIN
  IF p_session IS NULL OR p_kind IS NULL OR p_kind NOT IN ('say', 'wave') THEN
    RAISE EXCEPTION 'Invalid message' USING ERRCODE = '22023';
  END IF;
  SELECT c.community_id, c.reason INTO v_cid, v_reason FROM private.clubhouse_social_caller() AS c;
  IF v_reason IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', v_reason); END IF;

  -- This tab must be visible, and be the tab the member is shown from.
  SELECT s.session_id, s.room INTO v_shown, v_room FROM private.clubhouse_social_shown(v_cid) AS s;
  IF NOT EXISTS (SELECT 1 FROM private.clubhouse_presence AS p
                 WHERE p.session_id = p_session AND p.community_id = v_cid AND p.expires_at > now()) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_visible');
  END IF;
  IF v_shown IS DISTINCT FROM p_session THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'shown_elsewhere');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('clubhouse_social:' || v_cid::text, 0));
  DELETE FROM private.clubhouse_social_messages WHERE created_at < now() - interval '10 minutes';

  IF (SELECT count(*) FROM private.clubhouse_social_messages) >= 5000 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'busy');
  END IF;
  IF (SELECT count(*) FROM private.clubhouse_social_messages AS m
      WHERE m.room = v_room AND m.created_at > now() - interval '1 minute') >= 60 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'room_busy');
  END IF;

  SELECT left(btrim(c.name), 80) INTO v_name FROM public.community AS c WHERE c.id = v_cid;

  IF p_kind = 'say' THEN
    v_text := private.clubhouse_social_clean(p_text);
    IF v_text = '' OR char_length(v_text) > 280 THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'invalid_text');
    END IF;
    IF (SELECT count(*) FROM private.clubhouse_social_messages AS m
        WHERE m.sender = v_cid AND m.kind = 'say' AND m.created_at > now() - interval '15 seconds') >= 5
       OR (SELECT count(*) FROM private.clubhouse_social_messages AS m
        WHERE m.sender = v_cid AND m.kind = 'say' AND m.created_at > now() - interval '5 minutes') >= 40 THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'slow_down');
    END IF;
    IF EXISTS (SELECT 1 FROM private.clubhouse_social_messages AS m
               WHERE m.sender = v_cid AND m.kind = 'say' AND m.created_at > now() - interval '60 seconds'
                 AND lower(m.text) = lower(v_text)) THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'duplicate');
    END IF;
  ELSE
    IF p_text IS NOT NULL THEN RAISE EXCEPTION 'Invalid message' USING ERRCODE = '22023'; END IF;
    IF p_target IS NOT NULL THEN
      SELECT f.community_id, f.name, f.reason INTO v_tid, v_tname, v_reason FROM private.clubhouse_social_find(v_cid, v_room, p_target) AS f;
      IF v_reason IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', v_reason); END IF;
    END IF;
    IF (SELECT count(*) FROM private.clubhouse_social_messages AS m
        WHERE m.sender = v_cid AND m.kind = 'wave' AND m.created_at > now() - interval '60 seconds') >= 6
       OR EXISTS (SELECT 1 FROM private.clubhouse_social_messages AS m
        WHERE m.sender = v_cid AND m.kind = 'wave' AND m.target IS NOT DISTINCT FROM v_tid
          AND m.created_at > now() - interval '30 seconds') THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'slow_down');
    END IF;
  END IF;

  INSERT INTO private.clubhouse_social_messages (room, sender, sender_name, kind, text, target, target_name)
  VALUES (v_room, v_cid, v_name, p_kind, v_text, v_tid, v_tname)
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('ok', true, 'id', v_id);
END;
$function$;

-- ---------------------------------------------------------------- blocks

-- Block the sender of a message you received (p_message + p_receipt), or a
-- member shown in your room (p_name). Silent to them. Both directions.
CREATE OR REPLACE FUNCTION public.clubhouse_social_block(p_message bigint DEFAULT NULL, p_receipt text DEFAULT NULL, p_name text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_cid uuid; v_tid uuid; v_tname text; v_reason text; v_room text;
BEGIN
  SELECT m.community_id INTO v_cid FROM private.clubhouse_presence_member() AS m;
  IF v_cid IS NULL THEN
    RAISE EXCEPTION 'An active CharlestonHacks member profile and a current sign-in are required' USING ERRCODE = '42501';
  END IF;
  IF p_message IS NOT NULL THEN
    IF p_receipt IS NULL OR p_receipt IS DISTINCT FROM private.clubhouse_social_receipt(p_message, v_cid) THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
    END IF;
    SELECT m.sender, m.sender_name INTO v_tid, v_tname FROM private.clubhouse_social_messages AS m WHERE m.id = p_message;
    IF v_tid IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'expired'); END IF;
  ELSIF p_name IS NOT NULL THEN
    SELECT s.room INTO v_room FROM private.clubhouse_social_shown(v_cid) AS s;
    IF v_room IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_visible'); END IF;
    SELECT f.community_id, f.name, f.reason INTO v_tid, v_tname, v_reason FROM private.clubhouse_social_find(v_cid, v_room, p_name) AS f;
    IF v_reason IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', v_reason); END IF;
  ELSE
    RAISE EXCEPTION 'Invalid block' USING ERRCODE = '22023';
  END IF;
  IF v_tid = v_cid THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  IF (SELECT count(*) FROM private.clubhouse_social_blocks AS k WHERE k.blocker = v_cid) >= 200 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'too_many');
  END IF;
  INSERT INTO private.clubhouse_social_blocks (blocker, blocked) VALUES (v_cid, v_tid) ON CONFLICT DO NOTHING;
  RETURN jsonb_build_object('ok', true, 'name', v_tname);
END;
$function$;

CREATE OR REPLACE FUNCTION public.clubhouse_social_blocks()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT coalesce(jsonb_agg(jsonb_build_object('handle', k.id, 'name', left(btrim(c.name), 80)) ORDER BY k.created_at), '[]'::jsonb)
  FROM private.clubhouse_social_blocks AS k
  JOIN public.community AS c ON c.id = k.blocked
  WHERE k.blocker = (SELECT m.community_id FROM private.clubhouse_presence_member() AS m);
$function$;

CREATE OR REPLACE FUNCTION public.clubhouse_social_unblock(p_handle uuid)
RETURNS jsonb
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
  WITH d AS (
    DELETE FROM private.clubhouse_social_blocks AS k
    WHERE k.id = p_handle AND k.blocker = (SELECT m.community_id FROM private.clubhouse_presence_member() AS m)
    RETURNING 1
  )
  SELECT jsonb_build_object('ok', EXISTS (SELECT 1 FROM d));
$function$;

-- ---------------------------------------------------------------- reports

CREATE OR REPLACE FUNCTION public.clubhouse_social_report(p_message bigint, p_receipt text, p_reason text, p_note text DEFAULT NULL, p_block boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_cid uuid; m private.clubhouse_social_messages; v_note text;
BEGIN
  SELECT x.community_id INTO v_cid FROM private.clubhouse_presence_member() AS x;
  IF v_cid IS NULL THEN
    RAISE EXCEPTION 'An active CharlestonHacks member profile and a current sign-in are required' USING ERRCODE = '42501';
  END IF;
  IF p_message IS NULL OR p_reason IS NULL OR p_reason NOT IN ('spam', 'harassment', 'unsafe', 'impersonation', 'other') THEN
    RAISE EXCEPTION 'Invalid report' USING ERRCODE = '22023';
  END IF;
  IF p_receipt IS NULL OR p_receipt IS DISTINCT FROM private.clubhouse_social_receipt(p_message, v_cid) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;
  SELECT * INTO m FROM private.clubhouse_social_messages AS x WHERE x.id = p_message;
  IF m.id IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'expired'); END IF;
  IF m.sender = v_cid THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  IF p_block THEN
    INSERT INTO private.clubhouse_social_blocks (blocker, blocked) VALUES (v_cid, m.sender) ON CONFLICT DO NOTHING;
  END IF;
  IF NOT (SELECT w.reports_enabled FROM private.clubhouse_social_switch AS w WHERE w.id) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'reports_off', 'blocked', p_block);
  END IF;
  IF (SELECT count(*) FROM private.clubhouse_social_reports AS r WHERE r.reporter = v_cid AND r.created_at > now() - interval '1 day') >= 10 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'slow_down', 'blocked', p_block);
  END IF;
  v_note := nullif(left(private.clubhouse_social_clean(p_note), 500), '');
  INSERT INTO private.clubhouse_social_reports (message_id, reporter, sender, sender_name, room, kind, text, target_name, sent_at, reason, note)
  VALUES (m.id, v_cid, m.sender, m.sender_name, m.room, m.kind, m.text, m.target_name, m.created_at, p_reason, v_note)
  ON CONFLICT (reporter, message_id) DO NOTHING;
  RETURN jsonb_build_object('ok', true, 'blocked', p_block);
END;
$function$;

-- ---------------------------------------------------------------- moderation

-- A designated moderator: an active admin with a live session who is listed
-- in private.clubhouse_social_moderators.
CREATE OR REPLACE FUNCTION private.clubhouse_social_moderator()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT m.community_id
  FROM private.clubhouse_social_moderators AS m
  WHERE m.community_id = (SELECT p.community_id FROM private.clubhouse_presence_member() AS p)
    AND private.is_admin();
$function$;

-- For the moderation panel: whether the caller may moderate, and the state
-- of the switches. Everyone else learns only { moderator: false }.
CREATE OR REPLACE FUNCTION public.clubhouse_social_moderation()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF private.clubhouse_social_moderator() IS NULL THEN
    RETURN jsonb_build_object('moderator', false);
  END IF;
  RETURN (SELECT jsonb_build_object(
    'moderator', true,
    'social_enabled', w.enabled, 'reports_enabled', w.reports_enabled, 'switch_changed_at', w.changed_at,
    'open', (SELECT count(*) FROM private.clubhouse_social_reports AS r WHERE r.status = 'open'),
    'oldest_open', (SELECT min(r.created_at) FROM private.clubhouse_social_reports AS r WHERE r.status = 'open'),
    'moderators', (SELECT coalesce(jsonb_agg(left(btrim(c.name), 80) ORDER BY m.added_at), '[]'::jsonb)
                   FROM private.clubhouse_social_moderators AS m JOIN public.community AS c ON c.id = m.community_id),
    'silences', (SELECT coalesce(jsonb_agg(jsonb_build_object('member', s.community_id, 'name', left(btrim(c.name), 80), 'until', s.until, 'reason', s.reason) ORDER BY s.until), '[]'::jsonb)
                 FROM private.clubhouse_social_silences AS s JOIN public.community AS c ON c.id = s.community_id WHERE s.until > now()))
    FROM private.clubhouse_social_switch AS w WHERE w.id);
END;
$function$;

-- Reports for moderators: 'open' (default), or 'recent' (resolved in the last 30 days).
CREATE OR REPLACE FUNCTION public.clubhouse_social_mod_reports(p_status text DEFAULT 'open')
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF private.clubhouse_social_moderator() IS NULL THEN RAISE EXCEPTION 'Moderators only' USING ERRCODE = '42501'; END IF;
  IF p_status IS NULL OR p_status NOT IN ('open', 'recent') THEN RAISE EXCEPTION 'Invalid status' USING ERRCODE = '22023'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'status', r.status, 'reason', r.reason, 'note', r.note, 'reported_at', r.created_at,
      'sender', r.sender_name, 'sender_id', r.sender, 'reporter', left(btrim(rc.name), 80),
      'room', r.room, 'kind', r.kind, 'text', r.text, 'to', r.target_name, 'sent_at', r.sent_at,
      'still_live', EXISTS (SELECT 1 FROM private.clubhouse_social_messages AS m WHERE m.id = r.message_id),
      'reports_about_sender_30d', (SELECT count(*) FROM private.clubhouse_social_reports AS x WHERE x.sender = r.sender AND x.created_at > now() - interval '30 days'),
      'silenced_until', (SELECT s.until FROM private.clubhouse_social_silences AS s WHERE s.community_id = r.sender AND s.until > now()),
      'action', r.action, 'resolved_at', r.resolved_at, 'resolved_by', left(btrim(mc.name), 80), 'resolution_note', r.resolution_note,
      'delete_after', CASE WHEN r.resolved_at IS NULL THEN r.created_at + interval '90 days'
                           ELSE LEAST(r.resolved_at + interval '30 days', r.created_at + interval '90 days') END)
      ORDER BY r.created_at), '[]'::jsonb)
    FROM private.clubhouse_social_reports AS r
    JOIN public.community AS rc ON rc.id = r.reporter
    LEFT JOIN public.community AS mc ON mc.id = r.resolved_by
    WHERE (p_status = 'open' AND r.status = 'open')
       OR (p_status = 'recent' AND r.status <> 'open' AND r.resolved_at > now() - interval '30 days'));
END;
$function$;

-- p_action: dismiss | remove (take the message off open screens) |
-- silence_1d | silence_7d (also removes). Optional note for the record.
CREATE OR REPLACE FUNCTION public.clubhouse_social_mod_act(p_report uuid, p_action text, p_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  r private.clubhouse_social_reports; v_mod uuid;
BEGIN
  v_mod := private.clubhouse_social_moderator();
  IF v_mod IS NULL THEN RAISE EXCEPTION 'Moderators only' USING ERRCODE = '42501'; END IF;
  IF p_action IS NULL OR p_action NOT IN ('dismiss', 'remove', 'silence_1d', 'silence_7d') THEN
    RAISE EXCEPTION 'Invalid action' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO r FROM private.clubhouse_social_reports AS x WHERE x.id = p_report FOR UPDATE;
  IF r.id IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  IF r.status <> 'open' THEN RETURN jsonb_build_object('ok', false, 'reason', 'already_resolved'); END IF;
  IF p_action IN ('remove', 'silence_1d', 'silence_7d') THEN
    DELETE FROM private.clubhouse_social_messages WHERE id = r.message_id;
    INSERT INTO private.clubhouse_social_retracted (message_id) VALUES (r.message_id) ON CONFLICT DO NOTHING;
  END IF;
  IF p_action IN ('silence_1d', 'silence_7d') THEN
    INSERT INTO private.clubhouse_social_silences (community_id, until, reason, created_by)
    VALUES (r.sender, now() + CASE p_action WHEN 'silence_1d' THEN interval '1 day' ELSE interval '7 days' END, r.reason, v_mod)
    ON CONFLICT (community_id) DO UPDATE
      SET until = GREATEST(private.clubhouse_social_silences.until, EXCLUDED.until), reason = EXCLUDED.reason, created_by = EXCLUDED.created_by;
  END IF;
  -- Other open reports about the same message are resolved with it.
  UPDATE private.clubhouse_social_reports
  SET status = CASE WHEN p_action = 'dismiss' THEN 'dismissed' ELSE 'actioned' END,
      action = p_action, resolved_at = now(), resolved_by = v_mod,
      resolution_note = nullif(left(private.clubhouse_social_clean(p_note), 500), '')
  WHERE status = 'open' AND (id = r.id OR (message_id = r.message_id AND p_action <> 'dismiss'));
  RETURN jsonb_build_object('ok', true);
END;
$function$;

-- End a silence early.
CREATE OR REPLACE FUNCTION public.clubhouse_social_mod_lift(p_member uuid)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE n integer;
BEGIN
  IF private.clubhouse_social_moderator() IS NULL THEN RAISE EXCEPTION 'Moderators only' USING ERRCODE = '42501'; END IF;
  DELETE FROM private.clubhouse_social_silences WHERE community_id = p_member;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN jsonb_build_object('ok', n > 0);
END;
$function$;

-- ---------------------------------------------------------------- cleanup

CREATE OR REPLACE FUNCTION private.clubhouse_social_cleanup()
RETURNS integer
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE n integer := 0; k integer;
BEGIN
  DELETE FROM private.clubhouse_social_messages WHERE created_at < now() - interval '10 minutes'; GET DIAGNOSTICS k = ROW_COUNT; n := n + k;
  DELETE FROM private.clubhouse_social_retracted WHERE retracted_at < now() - interval '10 minutes'; GET DIAGNOSTICS k = ROW_COUNT; n := n + k;
  DELETE FROM private.clubhouse_social_reports
  WHERE created_at < now() - interval '90 days' OR (resolved_at IS NOT NULL AND resolved_at < now() - interval '30 days');
  GET DIAGNOSTICS k = ROW_COUNT; n := n + k;
  DELETE FROM private.clubhouse_social_silences WHERE until < now(); GET DIAGNOSTICS k = ROW_COUNT; n := n + k;
  RETURN n;
END;
$function$;

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'clubhouse-social-cleanup';
SELECT cron.schedule(
  'clubhouse-social-cleanup',
  '* * * * *',
  $job$
    SELECT private.clubhouse_social_cleanup();
    DELETE FROM cron.job_run_details AS d
    USING cron.job AS j
    WHERE j.jobname = 'clubhouse-social-cleanup'
      AND d.jobid = j.jobid
      AND d.end_time < now() - interval '1 day';
  $job$
);

-- ---------------------------------------------------------------- grants

DO $grants$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'private.clubhouse_social_clean(text)', 'private.clubhouse_social_room(text)', 'private.clubhouse_social_shown(uuid)',
    'private.clubhouse_social_blocked(uuid, uuid)', 'private.clubhouse_social_receipt(bigint, uuid)',
    'private.clubhouse_social_find(uuid, text, text)', 'private.clubhouse_social_caller()', 'private.clubhouse_social_cleanup()',
    'private.clubhouse_social_moderator()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
  END LOOP;
  FOREACH f IN ARRAY ARRAY[
    'public.clubhouse_social_sync(uuid, text, text, bigint)', 'public.clubhouse_social_send(uuid, text, text, text)',
    'public.clubhouse_social_block(bigint, text, text)', 'public.clubhouse_social_blocks()', 'public.clubhouse_social_unblock(uuid)',
    'public.clubhouse_social_report(bigint, text, text, text, boolean)',
    'public.clubhouse_social_moderation()', 'public.clubhouse_social_mod_reports(text)',
    'public.clubhouse_social_mod_act(uuid, text, text)', 'public.clubhouse_social_mod_lift(uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
  END LOOP;
END
$grants$;

COMMIT;
