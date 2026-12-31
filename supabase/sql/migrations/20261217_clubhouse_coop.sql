-- Clubhouse Phase 4: The Lantern Hour, multiplayer (DRAFT FOR REVIEW).
--
-- NOT APPLIED. Do not apply to a project without separate approval. Exercised only on a
-- throwaway local Supabase stack by .github/workflows/clubhouse-coop-integration.yml.
-- Design: charlestonhacks.github.io docs/clubhouse/coop-phase4.md.
--
-- Model: the server keeps who is in a round and one ordered log of fixed actions; every
-- browser replays the log through the same rules (clubhouse/lantern.js, RULES_VERSION).
-- The server writes 'join' (with the verified name), 'leave' and 'conclude' itself, and
-- decides completion by mirroring the rules' READY rule. No free text is stored.
--
-- Authorization (every round operation, in this order):
--   1. lock the round;
--   2. reconcile every seat: membership and profile (active, not hidden, complete, named),
--      a live presence lease for that seat's own tab in the round's room, no silence, no
--      block between seat-mates (the blocker leaves), switches on; ineligible seats leave;
--   3. the caller must hold a live seat bound to the calling tab (p_session), and pass the
--      same checks; otherwise nothing about the round is returned or changed.
-- Knowing a round id grants nothing: a guessed id, a former participant, another tab of the
-- same member, or an ineligible caller all get { state: 'not_member' } and no metadata.
--
-- Lifetime: forming rounds lapse after 10 minutes; open rounds conclude gracefully after 60
-- minutes, after 20 minutes without an action, or at the action cap (399 + 'conclude');
-- complete (everyone READY) or concluded rounds are 'done' and readable for 10 minutes by seated
-- participants who are still eligible, from the same tab and room; everything is deleted 10 minutes
-- after a round is done or ended.
-- Departures: a departed participant's name is removed from their seat and from the history (their
-- arrival reads as "Someone" to anyone replaying later). Actions belong to the member who sent them,
-- not to the seat number, which can be reused.

BEGIN;

DO $guard$
BEGIN
  IF to_regprocedure('public.clubhouse_social_sync(uuid, text, text, bigint)') IS NULL
     OR to_regprocedure('private.clubhouse_presence_member()') IS NULL THEN
    RAISE EXCEPTION 'Apply the Clubhouse presence and social migrations first';
  END IF;
END
$guard$;

-- ---------------------------------------------------------------- tables

CREATE TABLE IF NOT EXISTS private.clubhouse_coop_switch (
  id         boolean PRIMARY KEY DEFAULT true CHECK (id),
  enabled    boolean NOT NULL DEFAULT false,
  changed_at timestamptz NOT NULL DEFAULT now(),
  note       text
);
ALTER TABLE private.clubhouse_coop_switch ADD COLUMN IF NOT EXISTS pilot_only boolean NOT NULL DEFAULT true;
INSERT INTO private.clubhouse_coop_switch (id) VALUES (true) ON CONFLICT (id) DO NOTHING;
COMMENT ON TABLE private.clubhouse_coop_switch IS
  'Lantern Hour multiplayer on/off (starts OFF). Off: no invitations, joins or actions; open rounds end. Solo play is unaffected. pilot_only (starts ON): only members in clubhouse_coop_pilot may take part; an empty list admits nobody.';

-- The supervised pilot: while pilot_only is on, only these members may take part (everyone else is told
-- multiplayer is switched off). Managed with ops/clubhouse_coop_pilot_add.sql and _remove.sql.
CREATE TABLE IF NOT EXISTS private.clubhouse_coop_pilot (
  community_id uuid PRIMARY KEY REFERENCES public.community (id) ON DELETE CASCADE,
  added_at     timestamptz NOT NULL DEFAULT now(),
  note         text
);

-- Whether a member may take part at all right now: both switches on, and admitted by the pilot list if any.
CREATE OR REPLACE FUNCTION private.clubhouse_coop_admitted(p_cid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT COALESCE((SELECT w.enabled FROM private.clubhouse_presence_switch AS w WHERE w.id), false)
     AND COALESCE((SELECT w.enabled AND (NOT w.pilot_only OR EXISTS (SELECT 1 FROM private.clubhouse_coop_pilot AS p WHERE p.community_id = p_cid))
                   FROM private.clubhouse_coop_switch AS w WHERE w.id), false);
$function$;

CREATE TABLE IF NOT EXISTS private.clubhouse_coop_rounds (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room           text NOT NULL CHECK (room IN ('porch', 'lobby', 'lounge', 'workshop', 'sandbox', 'roof', 'cellar')),
  rules          smallint NOT NULL CHECK (rules BETWEEN 1 AND 100),
  seed           integer NOT NULL,
  status         text NOT NULL DEFAULT 'forming' CHECK (status IN ('forming', 'open', 'done', 'ended')),
  host           uuid NOT NULL REFERENCES public.community (id) ON DELETE CASCADE,
  next_seq       integer NOT NULL DEFAULT 0,
  roster_ver     integer NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now(),
  started_at     timestamptz,
  last_action_at timestamptz NOT NULL DEFAULT now(),
  ended_at       timestamptz
);
-- At most one forming or open round per room.
CREATE UNIQUE INDEX IF NOT EXISTS clubhouse_coop_rounds_live_room ON private.clubhouse_coop_rounds (room) WHERE status IN ('forming', 'open');
CREATE INDEX IF NOT EXISTS clubhouse_coop_rounds_host ON private.clubhouse_coop_rounds (host, created_at);

CREATE TABLE IF NOT EXISTS private.clubhouse_coop_seats (
  round_id     uuid NOT NULL REFERENCES private.clubhouse_coop_rounds (id) ON DELETE CASCADE,
  seat         smallint NOT NULL CHECK (seat BETWEEN 0 AND 3),
  community_id uuid NOT NULL REFERENCES public.community (id) ON DELETE CASCADE,
  session_id   uuid NOT NULL,
  name         text NOT NULL,
  joined_at    timestamptz NOT NULL DEFAULT now(),
  left_at      timestamptz,
  left_reason  text CHECK (left_reason IN ('leave', 'idle', 'hidden', 'blocked', 'silenced', 'paused', 'ended')),
  PRIMARY KEY (round_id, seat)
);
-- One live seat per member, anywhere.
CREATE UNIQUE INDEX IF NOT EXISTS clubhouse_coop_seats_one_live ON private.clubhouse_coop_seats (community_id) WHERE left_at IS NULL;

CREATE TABLE IF NOT EXISTS private.clubhouse_coop_actions (
  round_id   uuid NOT NULL REFERENCES private.clubhouse_coop_rounds (id) ON DELETE CASCADE,
  seq        integer NOT NULL,
  seat       smallint NOT NULL CHECK (seat BETWEEN -1 AND 3),   -- -1: the server
  verb       text NOT NULL CHECK (verb IN ('show', 'use', 'take', 'give', 'move', 'power', 'unplug', 'signal', 'ready', 'unready',
                                           'join', 'leave', 'conclude')),
  arg        jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (octet_length(arg::text) <= 200),
  client_id  uuid,
  community_id uuid,                                            -- who sent it (NULL: the server's conclude)
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (round_id, seq)
);
ALTER TABLE private.clubhouse_coop_actions ADD COLUMN IF NOT EXISTS community_id uuid;
CREATE UNIQUE INDEX IF NOT EXISTS clubhouse_coop_actions_client ON private.clubhouse_coop_actions (round_id, client_id) WHERE client_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS clubhouse_coop_actions_rate ON private.clubhouse_coop_actions (round_id, seat, created_at);

DO $lock$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['clubhouse_coop_switch', 'clubhouse_coop_pilot', 'clubhouse_coop_rounds', 'clubhouse_coop_seats', 'clubhouse_coop_actions'] LOOP
    EXECUTE format('ALTER TABLE private.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE private.%I FROM PUBLIC, anon, authenticated', t);
  END LOOP;
END
$lock$;

-- ---------------------------------------------------------------- helpers

-- The fixed vocabulary a member may send (clubhouse/lantern.js THINGS, CORNERS, signals).
CREATE OR REPLACE FUNCTION private.clubhouse_coop_valid(p_verb text, p_arg jsonb)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $function$
  SELECT jsonb_typeof(p_arg) = 'object'
     AND octet_length(p_arg::text) <= 200
     AND NOT EXISTS (SELECT 1 FROM jsonb_object_keys(p_arg) AS k WHERE k NOT IN ('what', 'corner', 'to'))
     AND (NOT p_arg ? 'what' OR p_arg ->> 'what' IN (
           'piano', 'disco', 'projector', 'percolator', 'fridge', 'recipes', 'radio', 'iron', 'lights', 'knife',
           'telescope', 'skylight', 'fog', 'beanbags', 'keys', 'note',
           'ooh', 'try it', 'wait', 'not sure', 'your call', 'ha'))
     AND (NOT p_arg ? 'corner' OR p_arg ->> 'corner' IN ('stage', 'kitchen', 'bench', 'window'))
     AND (NOT p_arg ? 'to' OR p_arg ->> 'to' IN ('s0', 's1', 's2', 's3'))
     AND CASE p_verb
           WHEN 'move' THEN p_arg ? 'corner' AND NOT p_arg ? 'what'
           WHEN 'give' THEN p_arg ? 'what' AND p_arg ? 'to'
           WHEN 'signal' THEN p_arg ->> 'what' IN ('ooh', 'try it', 'wait', 'not sure', 'your call', 'ha')
           WHEN 'show' THEN p_arg ? 'what'
           WHEN 'use' THEN p_arg ? 'what'
           WHEN 'take' THEN p_arg ? 'what'
           WHEN 'power' THEN p_arg ? 'what'
           WHEN 'unplug' THEN p_arg ? 'what'
           WHEN 'ready' THEN p_arg = '{}'::jsonb
           WHEN 'unready' THEN p_arg = '{}'::jsonb
           ELSE false
         END;
$function$;

-- The calling member and whether they may take part right now, from this tab, in this room.
-- Raises (42501) for visitors and for accounts with no active member profile.
CREATE OR REPLACE FUNCTION private.clubhouse_coop_caller(p_session uuid, p_room text)
RETURNS TABLE (community_id uuid, name text, reason text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE v_cid uuid; v_reason text; v_name text;
BEGIN
  SELECT m.community_id, m.reason INTO v_cid, v_reason FROM private.clubhouse_presence_member() AS m;
  IF v_cid IS NULL THEN
    RAISE EXCEPTION 'An active CharlestonHacks member profile and a current sign-in are required' USING ERRCODE = '42501';
  END IF;
  IF v_reason IS NULL AND NOT private.clubhouse_coop_admitted(v_cid) THEN
    v_reason := 'paused';
  END IF;
  IF v_reason IS NULL AND EXISTS (SELECT 1 FROM private.clubhouse_social_silences AS s WHERE s.community_id = v_cid AND s.until > now()) THEN
    v_reason := 'silenced';
  END IF;
  IF v_reason IS NULL AND NOT EXISTS (
       SELECT 1 FROM private.clubhouse_presence AS p
       WHERE p.session_id = p_session AND p.community_id = v_cid AND p.room = p_room AND p.expires_at > now()) THEN
    v_reason := 'not_here';
  END IF;
  SELECT left(btrim(c.name), 80) INTO v_name FROM public.community AS c WHERE c.id = v_cid;
  RETURN QUERY SELECT v_cid, v_name, v_reason;
END;
$function$;

-- Why a seat may no longer take part (NULL: it may). Same rules as the caller check, for any seat.
CREATE OR REPLACE FUNCTION private.clubhouse_coop_seat_problem(p_round uuid, p_seat smallint)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT CASE
    WHEN NOT private.clubhouse_coop_admitted(s.community_id) THEN 'paused'
    WHEN EXISTS (SELECT 1 FROM private.clubhouse_social_silences AS z WHERE z.community_id = s.community_id AND z.until > now()) THEN 'silenced'
    WHEN NOT EXISTS (
        SELECT 1 FROM public.community AS c
        WHERE c.id = s.community_id AND COALESCE(c.is_disabled, false) = false AND COALESCE(c.is_hidden, false) = false
          AND c.onboarding_completed IS TRUE AND c.profile_completed IS TRUE AND private.clubhouse_presence_named(c.name)) THEN 'hidden'
    WHEN NOT EXISTS (
        SELECT 1 FROM private.clubhouse_presence AS p
        WHERE p.session_id = s.session_id AND p.community_id = s.community_id AND p.room = r.room AND p.expires_at > now()) THEN 'idle'
    WHEN EXISTS (
        SELECT 1 FROM private.clubhouse_coop_seats AS o
        JOIN private.clubhouse_social_blocks AS k ON k.blocker = s.community_id AND k.blocked = o.community_id
        WHERE o.round_id = s.round_id AND o.left_at IS NULL AND o.seat <> s.seat) THEN 'blocked'
  END
  FROM private.clubhouse_coop_seats AS s JOIN private.clubhouse_coop_rounds AS r ON r.id = s.round_id
  WHERE s.round_id = p_round AND s.seat = p_seat;
$function$;

-- Appends one action (the only writer to the log). The caller holds the round lock.
CREATE OR REPLACE FUNCTION private.clubhouse_coop_append(p_round uuid, p_seat smallint, p_verb text, p_arg jsonb, p_client uuid)
RETURNS integer
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE v_seq integer;
BEGIN
  UPDATE private.clubhouse_coop_rounds SET next_seq = next_seq + 1, last_action_at = now()
  WHERE id = p_round RETURNING next_seq INTO v_seq;
  -- Owned by the seat's current occupant (seat numbers are reused; ownership never is).
  INSERT INTO private.clubhouse_coop_actions (round_id, seq, seat, verb, arg, client_id, community_id)
  VALUES (p_round, v_seq, p_seat, p_verb, COALESCE(p_arg, '{}'::jsonb), p_client,
          (SELECT s.community_id FROM private.clubhouse_coop_seats AS s WHERE s.round_id = p_round AND s.seat = p_seat));
  RETURN v_seq;
END;
$function$;

-- Completion, mirroring the rules: everyone present is READY (their latest ready/unready since the
-- last plan action and since they took their seat is 'ready'), or the round concludes at the action
-- cap or its time limits. A 'done' round accepts no more actions. The caller holds the round lock.
CREATE OR REPLACE FUNCTION private.clubhouse_coop_settle(p_round uuid)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE r record; v_plan integer; v_complete boolean;
BEGIN
  SELECT * INTO r FROM private.clubhouse_coop_rounds WHERE id = p_round;
  IF NOT FOUND OR r.status <> 'open' THEN RETURN; END IF;
  IF r.next_seq >= 399 OR r.started_at < now() - interval '60 minutes' OR r.last_action_at < now() - interval '20 minutes' THEN
    PERFORM private.clubhouse_coop_append(p_round, (-1)::smallint, 'conclude', '{}'::jsonb, NULL);
    UPDATE private.clubhouse_coop_rounds SET status = 'done', ended_at = now(), roster_ver = roster_ver + 1 WHERE id = p_round;
    RETURN;
  END IF;
  SELECT COALESCE(max(a.seq), 0) INTO v_plan FROM private.clubhouse_coop_actions AS a
  WHERE a.round_id = p_round AND a.verb IN ('use', 'take', 'give', 'move', 'power', 'unplug');
  SELECT count(*) > 0 AND bool_and(COALESCE((
           SELECT a.verb = 'ready' FROM private.clubhouse_coop_actions AS a
           WHERE a.round_id = p_round AND a.seat = s.seat AND a.verb IN ('ready', 'unready')
             AND a.seq > GREATEST(v_plan, COALESCE((SELECT max(j.seq) FROM private.clubhouse_coop_actions AS j
                                                    WHERE j.round_id = p_round AND j.seat = s.seat AND j.verb = 'join'), 0))
           ORDER BY a.seq DESC LIMIT 1), false))
  INTO v_complete
  FROM private.clubhouse_coop_seats AS s WHERE s.round_id = p_round AND s.left_at IS NULL;
  IF v_complete THEN
    UPDATE private.clubhouse_coop_rounds SET status = 'done', ended_at = now(), roster_ver = roster_ver + 1 WHERE id = p_round;
  END IF;
END;
$function$;

-- Someone has left a seat: their name is removed from the seat and from the history others (and later
-- arrivals) can read. Their lines read as "Someone" in any replay from then on. The caller holds the round lock.
CREATE OR REPLACE FUNCTION private.clubhouse_coop_forget(p_round uuid, p_seat smallint)
RETURNS void
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
  UPDATE private.clubhouse_coop_actions AS a SET arg = '{}'::jsonb
  FROM private.clubhouse_coop_seats AS s
  WHERE s.round_id = p_round AND s.seat = p_seat AND s.left_at IS NOT NULL
    AND a.round_id = p_round AND a.seat = p_seat AND a.verb = 'join' AND a.community_id = s.community_id;
  UPDATE private.clubhouse_coop_seats SET name = '' WHERE round_id = p_round AND seat = p_seat AND left_at IS NOT NULL;
$function$;

-- A seat leaves (logged as 'leave' while the round is open, so every replay sees it). With nobody
-- left the round ends; otherwise the rest may now be complete. The caller holds the round lock.
CREATE OR REPLACE FUNCTION private.clubhouse_coop_vacate(p_round uuid, p_seat smallint, p_reason text)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  UPDATE private.clubhouse_coop_seats SET left_at = now(), left_reason = p_reason
  WHERE round_id = p_round AND seat = p_seat AND left_at IS NULL;
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM private.clubhouse_coop_forget(p_round, p_seat);
  UPDATE private.clubhouse_coop_rounds SET roster_ver = roster_ver + 1 WHERE id = p_round;
  IF (SELECT r.status FROM private.clubhouse_coop_rounds AS r WHERE r.id = p_round) = 'open' THEN
    PERFORM private.clubhouse_coop_append(p_round, p_seat, 'leave', '{}'::jsonb, NULL);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM private.clubhouse_coop_seats AS s WHERE s.round_id = p_round AND s.left_at IS NULL) THEN
    UPDATE private.clubhouse_coop_rounds SET status = 'ended', ended_at = COALESCE(ended_at, now()) WHERE id = p_round AND status IN ('forming', 'open');
  ELSE
    PERFORM private.clubhouse_coop_settle(p_round);
  END IF;
END;
$function$;

-- Locks the round, applies its lifetime, and steps out every seat that may no longer take part.
-- Returns the round's status after that ('gone' if it does not exist).
CREATE OR REPLACE FUNCTION private.clubhouse_coop_reconcile(p_round uuid)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE r record; s record; v_why text;
BEGIN
  SELECT * INTO r FROM private.clubhouse_coop_rounds WHERE id = p_round FOR UPDATE;
  IF NOT FOUND THEN RETURN 'gone'; END IF;
  IF r.status = 'forming' AND r.created_at < now() - interval '10 minutes' THEN
    UPDATE private.clubhouse_coop_seats SET left_at = now(), left_reason = 'ended', name = '' WHERE round_id = p_round AND left_at IS NULL;
    UPDATE private.clubhouse_coop_rounds SET status = 'ended', ended_at = now(), roster_ver = roster_ver + 1 WHERE id = p_round;
    RETURN 'ended';
  END IF;
  IF r.status IN ('forming', 'open') THEN
    FOR s IN SELECT x.seat FROM private.clubhouse_coop_seats AS x WHERE x.round_id = p_round AND x.left_at IS NULL ORDER BY x.seat LOOP
      v_why := private.clubhouse_coop_seat_problem(p_round, s.seat);
      IF v_why IS NOT NULL THEN PERFORM private.clubhouse_coop_vacate(p_round, s.seat, v_why); END IF;
    END LOOP;
    PERFORM private.clubhouse_coop_settle(p_round);
  ELSIF r.status = 'done' THEN
    -- A finished round stays readable only by participants who are still eligible, from the same tab, in the
    -- same room, with a live lease. Anyone else (a lapsed lease or a room change included) is stepped out.
    FOR s IN SELECT x.seat FROM private.clubhouse_coop_seats AS x WHERE x.round_id = p_round AND x.left_at IS NULL LOOP
      v_why := private.clubhouse_coop_seat_problem(p_round, s.seat);
      IF v_why IS NOT NULL THEN
        UPDATE private.clubhouse_coop_seats SET left_at = now(), left_reason = v_why WHERE round_id = p_round AND seat = s.seat;
        PERFORM private.clubhouse_coop_forget(p_round, s.seat);
      END IF;
    END LOOP;
  END IF;
  RETURN (SELECT x.status FROM private.clubhouse_coop_rounds AS x WHERE x.id = p_round);
END;
$function$;

-- The caller's live seat in a round, bound to this tab (NULL: not a participant from here).
CREATE OR REPLACE FUNCTION private.clubhouse_coop_my_seat(p_round uuid, p_cid uuid, p_session uuid)
RETURNS smallint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT s.seat FROM private.clubhouse_coop_seats AS s
  WHERE s.round_id = p_round AND s.community_id = p_cid AND s.session_id = p_session AND s.left_at IS NULL;
$function$;

-- The round as a seated participant may see it: status, roster (only when it changed), and the
-- actions after p_seq (pages of 100). Anyone else: { state: 'not_member' } and nothing more.
CREATE OR REPLACE FUNCTION private.clubhouse_coop_view(p_round uuid, p_cid uuid, p_session uuid, p_seq integer, p_roster integer)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE r record; v_me smallint; v_roster jsonb; v_actions jsonb; v_last integer; v_n integer;
BEGIN
  v_me := private.clubhouse_coop_my_seat(p_round, p_cid, p_session);
  IF v_me IS NULL THEN RETURN jsonb_build_object('id', p_round, 'state', 'not_member'); END IF;
  SELECT * INTO r FROM private.clubhouse_coop_rounds WHERE id = p_round;
  IF p_roster IS DISTINCT FROM r.roster_ver THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('seat', s.seat, 'name', s.name, 'you', s.seat = v_me) ORDER BY s.seat), '[]'::jsonb)
    INTO v_roster FROM private.clubhouse_coop_seats AS s WHERE s.round_id = p_round AND s.left_at IS NULL;
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_array(a.seq, a.seat, a.verb, a.arg) ORDER BY a.seq), '[]'::jsonb), max(a.seq), count(*)
  INTO v_actions, v_last, v_n
  FROM (SELECT * FROM private.clubhouse_coop_actions AS x WHERE x.round_id = p_round AND x.seq > COALESCE(p_seq, 0) ORDER BY x.seq LIMIT 100) AS a;
  RETURN jsonb_strip_nulls(jsonb_build_object(
    'id', r.id, 'state', 'member', 'status', r.status, 'rules', r.rules,
    'seed', CASE WHEN r.status IN ('open', 'done') THEN r.seed END,
    'seat', v_me, 'roster_ver', r.roster_ver, 'roster', v_roster,
    'actions', CASE WHEN v_n > 0 THEN v_actions END,
    'seq', GREATEST(COALESCE(p_seq, 0), COALESCE(v_last, 0)),
    'more', CASE WHEN v_n = 100 THEN true END));
END;
$function$;

-- Steps the caller out of any finished round they're still seated in (so they can join another).
CREATE OR REPLACE FUNCTION private.clubhouse_coop_release_done(p_cid uuid)
RETURNS void
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
  UPDATE private.clubhouse_coop_seats AS s SET left_at = now(), left_reason = 'ended', name = ''
  FROM private.clubhouse_coop_rounds AS r
  WHERE r.id = s.round_id AND s.community_id = p_cid AND s.left_at IS NULL AND r.status IN ('done', 'ended');
$function$;

-- ---------------------------------------------------------------- sync

-- Replaces clubhouse_social_sync in the browser while multiplayer is on: the same answer
-- (presence + social) plus { coop: { on, reason?, invite?, round? } }. One request, none extra at rest.
CREATE OR REPLACE FUNCTION public.clubhouse_coop_sync(p_session uuid, p_room text, p_known text DEFAULT NULL, p_after bigint DEFAULT NULL,
                                                      p_round uuid DEFAULT NULL, p_seq integer DEFAULT NULL, p_roster integer DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE v_res jsonb; v_cid uuid; v_reason text; v_invite jsonb; v_round jsonb; v_live uuid; v_inv uuid;
BEGIN
  IF p_seq IS NOT NULL AND p_seq < 0 THEN RAISE EXCEPTION 'Invalid update' USING ERRCODE = '22023'; END IF;
  v_res := public.clubhouse_social_sync(p_session, p_room, p_known, p_after);
  SELECT c.community_id, c.reason INTO v_cid, v_reason FROM private.clubhouse_coop_caller(p_session, p_room) AS c;
  IF p_round IS NOT NULL THEN
    -- Only a participant's own call reconciles (an outsider guessing an id changes nothing).
    IF EXISTS (SELECT 1 FROM private.clubhouse_coop_seats AS s WHERE s.round_id = p_round AND s.community_id = v_cid AND s.left_at IS NULL) THEN
      PERFORM private.clubhouse_coop_reconcile(p_round);
    END IF;
    v_round := private.clubhouse_coop_view(p_round, v_cid, p_session, p_seq, p_roster);
  END IF;
  IF v_reason IS NULL THEN
    SELECT s.round_id INTO v_live FROM private.clubhouse_coop_seats AS s
    JOIN private.clubhouse_coop_rounds AS r ON r.id = s.round_id
    WHERE s.community_id = v_cid AND s.left_at IS NULL AND r.status IN ('forming', 'open');
    IF v_live IS NULL THEN
      -- Bring this room's round up to date first, so an invitation never outlives the people behind it
      -- (a silence, a hidden profile, a lapsed lease, a room change, or the 10-minute limit).
      SELECT r.id INTO v_inv FROM private.clubhouse_coop_rounds AS r WHERE r.room = p_room AND r.status IN ('forming', 'open');
      IF v_inv IS NOT NULL THEN PERFORM private.clubhouse_coop_reconcile(v_inv); END IF;
      SELECT jsonb_build_object('round', r.id,
                                'host', (SELECT s.name FROM private.clubhouse_coop_seats AS s WHERE s.round_id = r.id AND s.left_at IS NULL ORDER BY s.joined_at, s.seat LIMIT 1),
                                'status', r.status, 'lanterns', (SELECT count(*) FROM private.clubhouse_coop_seats AS s WHERE s.round_id = r.id AND s.left_at IS NULL))
      INTO v_invite
      FROM private.clubhouse_coop_rounds AS r
      WHERE r.room = p_room AND r.status IN ('forming', 'open')
        AND (SELECT count(*) FROM private.clubhouse_coop_seats AS s WHERE s.round_id = r.id AND s.left_at IS NULL) BETWEEN 1 AND 3
        AND NOT EXISTS (SELECT 1 FROM private.clubhouse_coop_seats AS s
                        WHERE s.round_id = r.id AND s.left_at IS NULL AND private.clubhouse_social_blocked(v_cid, s.community_id));
    END IF;
  END IF;
  RETURN v_res || jsonb_build_object('coop', jsonb_strip_nulls(jsonb_build_object(
    'on', v_reason IS NULL OR v_reason = 'not_here', 'reason', v_reason, 'invite', v_invite, 'round', v_round)));
END;
$function$;

-- ---------------------------------------------------------------- invite / accept / start / act / leave

CREATE OR REPLACE FUNCTION public.clubhouse_coop_invite(p_session uuid, p_room text, p_rules smallint)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE v_cid uuid; v_name text; v_reason text; v_id uuid;
BEGIN
  SELECT c.community_id, c.name, c.reason INTO v_cid, v_name, v_reason FROM private.clubhouse_coop_caller(p_session, p_room) AS c;
  IF v_reason IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', v_reason); END IF;
  IF p_rules IS NULL OR p_rules NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Invalid rules version' USING ERRCODE = '22023'; END IF;
  PERFORM private.clubhouse_coop_release_done(v_cid);
  IF EXISTS (SELECT 1 FROM private.clubhouse_coop_seats AS s WHERE s.community_id = v_cid AND s.left_at IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'already_in_round');
  END IF;
  IF EXISTS (SELECT 1 FROM private.clubhouse_coop_rounds AS r WHERE r.host = v_cid AND r.created_at > now() - interval '10 minutes') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'too_soon');
  END IF;
  SELECT r.id INTO v_id FROM private.clubhouse_coop_rounds AS r WHERE r.room = p_room AND r.status IN ('forming', 'open');
  IF v_id IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'round_here'); END IF;
  INSERT INTO private.clubhouse_coop_rounds (room, rules, seed, host)
  VALUES (p_room, p_rules, (floor(random() * 2147483646) + 1)::integer, v_cid) RETURNING id INTO v_id;
  INSERT INTO private.clubhouse_coop_seats (round_id, seat, community_id, session_id, name) VALUES (v_id, 0, v_cid, p_session, v_name);
  RETURN jsonb_build_object('ok', true, 'round', v_id, 'seat', 0);
EXCEPTION WHEN unique_violation THEN
  RETURN jsonb_build_object('ok', false, 'reason', 'round_here');
END;
$function$;

-- Accept an invitation, or rejoin from the same tab (idempotent). A freed seat is reused.
CREATE OR REPLACE FUNCTION public.clubhouse_coop_accept(p_session uuid, p_round uuid, p_rules smallint)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE r record; v_cid uuid; v_name text; v_reason text; v_seat smallint; v_status text;
BEGIN
  SELECT * INTO r FROM private.clubhouse_coop_rounds WHERE id = p_round;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'unavailable'); END IF;
  SELECT c.community_id, c.name, c.reason INTO v_cid, v_name, v_reason FROM private.clubhouse_coop_caller(p_session, r.room) AS c;
  IF v_reason IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', v_reason); END IF;
  v_status := private.clubhouse_coop_reconcile(p_round);   -- locks the round; steps out anyone no longer eligible
  IF v_status NOT IN ('forming', 'open') THEN RETURN jsonb_build_object('ok', false, 'reason', 'unavailable'); END IF;
  IF p_rules IS DISTINCT FROM r.rules THEN RETURN jsonb_build_object('ok', false, 'reason', 'refresh'); END IF;
  v_seat := private.clubhouse_coop_my_seat(p_round, v_cid, p_session);
  IF v_seat IS NOT NULL THEN RETURN jsonb_build_object('ok', true, 'round', p_round, 'seat', v_seat); END IF;
  PERFORM private.clubhouse_coop_release_done(v_cid);
  IF EXISTS (SELECT 1 FROM private.clubhouse_coop_seats AS s WHERE s.community_id = v_cid AND s.left_at IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'already_in_round');   -- includes this round from another tab
  END IF;
  IF EXISTS (SELECT 1 FROM private.clubhouse_coop_seats AS s WHERE s.round_id = p_round AND s.left_at IS NULL
             AND private.clubhouse_social_blocked(v_cid, s.community_id)) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'unavailable');      -- generic: never says who or why
  END IF;
  IF (SELECT count(*) FROM private.clubhouse_coop_seats AS s WHERE s.round_id = p_round AND s.left_at IS NULL) >= 4 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'full');
  END IF;
  SELECT g.n INTO v_seat FROM generate_series(0, 3) AS g(n)
  WHERE NOT EXISTS (SELECT 1 FROM private.clubhouse_coop_seats AS s WHERE s.round_id = p_round AND s.seat = g.n AND s.left_at IS NULL)
  ORDER BY (EXISTS (SELECT 1 FROM private.clubhouse_coop_seats AS s WHERE s.round_id = p_round AND s.seat = g.n)), g.n LIMIT 1;
  INSERT INTO private.clubhouse_coop_seats (round_id, seat, community_id, session_id, name) VALUES (p_round, v_seat, v_cid, p_session, v_name)
  ON CONFLICT (round_id, seat) DO UPDATE SET community_id = EXCLUDED.community_id, session_id = EXCLUDED.session_id, name = EXCLUDED.name,
    joined_at = now(), left_at = NULL, left_reason = NULL;
  UPDATE private.clubhouse_coop_rounds SET roster_ver = roster_ver + 1 WHERE id = p_round;
  IF v_status = 'open' THEN PERFORM private.clubhouse_coop_append(p_round, v_seat, 'join', jsonb_build_object('name', v_name), NULL); END IF;
  RETURN jsonb_build_object('ok', true, 'round', p_round, 'seat', v_seat);
EXCEPTION WHEN unique_violation THEN
  RETURN jsonb_build_object('ok', false, 'reason', 'already_in_round');
END;
$function$;

-- Light the lanterns: a seated participant (from their tab), once at least two are present and eligible.
CREATE OR REPLACE FUNCTION public.clubhouse_coop_start(p_session uuid, p_round uuid)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE r record; v_cid uuid; v_reason text; v_status text; s record;
BEGIN
  SELECT * INTO r FROM private.clubhouse_coop_rounds WHERE id = p_round;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_member'); END IF;
  SELECT c.community_id, c.reason INTO v_cid, v_reason FROM private.clubhouse_coop_caller(p_session, r.room) AS c;
  IF private.clubhouse_coop_my_seat(p_round, v_cid, p_session) IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_member'); END IF;
  v_status := private.clubhouse_coop_reconcile(p_round);
  IF private.clubhouse_coop_my_seat(p_round, v_cid, p_session) IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', COALESCE(v_reason, 'not_member')); END IF;
  IF v_status = 'open' THEN RETURN jsonb_build_object('ok', true, 'round', p_round); END IF;
  IF v_status <> 'forming' THEN RETURN jsonb_build_object('ok', false, 'reason', v_status); END IF;
  IF (SELECT count(*) FROM private.clubhouse_coop_seats AS x WHERE x.round_id = p_round AND x.left_at IS NULL) < 2 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'need_two');
  END IF;
  UPDATE private.clubhouse_coop_rounds SET status = 'open', started_at = now(), last_action_at = now(), roster_ver = roster_ver + 1 WHERE id = p_round;
  FOR s IN SELECT x.seat, x.name FROM private.clubhouse_coop_seats AS x WHERE x.round_id = p_round AND x.left_at IS NULL ORDER BY x.seat LOOP
    PERFORM private.clubhouse_coop_append(p_round, s.seat, 'join', jsonb_build_object('name', s.name), NULL);
  END LOOP;
  RETURN jsonb_build_object('ok', true, 'round', p_round);
END;
$function$;

-- One action, from a seated participant's own tab. Idempotent on p_client, which is bound to the
-- participant and the exact action: a reused id with another seat or other content is refused.
CREATE OR REPLACE FUNCTION public.clubhouse_coop_act(p_session uuid, p_round uuid, p_client uuid, p_verb text, p_arg jsonb DEFAULT '{}'::jsonb, p_seq integer DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE r record; v_cid uuid; v_reason text; v_seat smallint; v_seq integer; v_status text; x record;
BEGIN
  IF p_client IS NULL OR p_verb IS NULL OR NOT private.clubhouse_coop_valid(p_verb, COALESCE(p_arg, '{}'::jsonb)) THEN
    RAISE EXCEPTION 'Invalid action' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO r FROM private.clubhouse_coop_rounds WHERE id = p_round;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_member'); END IF;
  SELECT c.community_id, c.reason INTO v_cid, v_reason FROM private.clubhouse_coop_caller(p_session, r.room) AS c;
  IF private.clubhouse_coop_my_seat(p_round, v_cid, p_session) IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_member'); END IF;
  v_status := private.clubhouse_coop_reconcile(p_round);   -- locks the round: one total order; steps out the ineligible
  v_seat := private.clubhouse_coop_my_seat(p_round, v_cid, p_session);
  IF v_seat IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', COALESCE(v_reason, 'not_member')); END IF;
  SELECT a.seq, a.seat, a.verb, a.arg, a.community_id INTO x FROM private.clubhouse_coop_actions AS a WHERE a.round_id = p_round AND a.client_id = p_client;
  IF FOUND THEN
    IF x.community_id IS DISTINCT FROM v_cid OR x.seat <> v_seat OR x.verb <> p_verb OR x.arg <> COALESCE(p_arg, '{}'::jsonb) THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'client_id_conflict');
    END IF;
    v_seq := x.seq;                                        -- a genuine retry: the original action
  ELSE
    IF v_status <> 'open' THEN RETURN jsonb_build_object('ok', false, 'reason', v_status); END IF;
    IF (SELECT count(*) FROM private.clubhouse_coop_actions AS a WHERE a.round_id = p_round AND a.community_id = v_cid AND a.created_at > now() - interval '1 second') >= 4 THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'slow_down');
    END IF;
    v_seq := private.clubhouse_coop_append(p_round, v_seat, p_verb, p_arg, p_client);
    PERFORM private.clubhouse_coop_settle(p_round);       -- complete, or concluded at the cap
  END IF;
  RETURN jsonb_build_object('ok', true, 'seq', v_seq, 'round', private.clubhouse_coop_view(p_round, v_cid, p_session, p_seq, NULL) - 'roster');
END;
$function$;

-- Step out of a round, from the tab that holds the seat. Safe to repeat. Works even if the caller is
-- no longer visible (so a tab can always leave). Another tab of the same member cannot remove it.
CREATE OR REPLACE FUNCTION public.clubhouse_coop_leave(p_session uuid, p_round uuid)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE v_cid uuid; v_seat smallint;
BEGIN
  SELECT c.id INTO v_cid FROM public.community AS c WHERE c.user_id = (SELECT auth.uid()) AND (SELECT auth.uid()) IS NOT NULL;
  IF v_cid IS NULL THEN RAISE EXCEPTION 'Sign in required' USING ERRCODE = '42501'; END IF;
  PERFORM 1 FROM private.clubhouse_coop_rounds WHERE id = p_round FOR UPDATE;
  v_seat := private.clubhouse_coop_my_seat(p_round, v_cid, p_session);
  IF v_seat IS NOT NULL THEN PERFORM private.clubhouse_coop_vacate(p_round, v_seat, 'leave'); END IF;
  RETURN jsonb_build_object('ok', true);
END;
$function$;

-- ---------------------------------------------------------------- cleanup

CREATE OR REPLACE FUNCTION private.clubhouse_coop_cleanup()
RETURNS integer
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE n integer := 0; v uuid;
BEGIN
  FOR v IN SELECT r.id FROM private.clubhouse_coop_rounds AS r WHERE r.status IN ('forming', 'open', 'done') LOOP
    PERFORM private.clubhouse_coop_reconcile(v);
  END LOOP;
  DELETE FROM private.clubhouse_coop_rounds WHERE status IN ('done', 'ended') AND ended_at < now() - interval '10 minutes';
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$function$;

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'clubhouse-coop-cleanup';
SELECT cron.schedule(
  'clubhouse-coop-cleanup',
  '* * * * *',
  $job$
    SELECT private.clubhouse_coop_cleanup();
    DELETE FROM cron.job_run_details AS d
    USING cron.job AS j
    WHERE j.jobname = 'clubhouse-coop-cleanup'
      AND d.jobid = j.jobid
      AND d.end_time < now() - interval '1 day';
  $job$
);

-- ---------------------------------------------------------------- grants

DO $grants$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'private.clubhouse_coop_valid(text, jsonb)', 'private.clubhouse_coop_caller(uuid, text)', 'private.clubhouse_coop_admitted(uuid)',
    'private.clubhouse_coop_seat_problem(uuid, smallint)', 'private.clubhouse_coop_append(uuid, smallint, text, jsonb, uuid)',
    'private.clubhouse_coop_settle(uuid)', 'private.clubhouse_coop_vacate(uuid, smallint, text)', 'private.clubhouse_coop_forget(uuid, smallint)',
    'private.clubhouse_coop_reconcile(uuid)', 'private.clubhouse_coop_my_seat(uuid, uuid, uuid)',
    'private.clubhouse_coop_view(uuid, uuid, uuid, integer, integer)', 'private.clubhouse_coop_release_done(uuid)',
    'private.clubhouse_coop_cleanup()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
  END LOOP;
  FOREACH f IN ARRAY ARRAY[
    'public.clubhouse_coop_sync(uuid, text, text, bigint, uuid, integer, integer)',
    'public.clubhouse_coop_invite(uuid, text, smallint)', 'public.clubhouse_coop_accept(uuid, uuid, smallint)',
    'public.clubhouse_coop_start(uuid, uuid)', 'public.clubhouse_coop_act(uuid, uuid, uuid, text, jsonb, integer)',
    'public.clubhouse_coop_leave(uuid, uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
  END LOOP;
END
$grants$;

COMMIT;
