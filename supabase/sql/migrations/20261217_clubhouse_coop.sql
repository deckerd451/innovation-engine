-- Clubhouse Phase 4: The Lantern Hour, multiplayer (DRAFT FOR REVIEW).
--
-- NOT APPLIED. Do not apply to a project without separate approval. Exercised only on a
-- throwaway local Supabase stack by .github/workflows/clubhouse-coop-integration.yml.
--
-- Design: charlestonhacks.github.io docs/clubhouse/coop-phase4.md.
-- Model: the server keeps who is in a round and one ordered log of fixed actions. Every
-- browser replays the log through the same deterministic rules (clubhouse/lantern.js).
-- No free text is stored. Rounds are deleted 10 minutes after they end.
--
-- Reuses: presence (lease, visibility, room), the member check, social blocks and
-- silences, and the single sync request. Does NOT depend on room talk being switched on.
--
-- Protections:
--  * forged      identity from the session (never from the client); a seat is bound to
--                one member and one presence session (tab); seat, seq, names and seed
--                are set by the server only.
--  * duplicate   client_id is unique per round: a retry returns the original seq.
--  * conflicting one total order per round (row lock + next_seq); the rules resolve
--                conflicts the same way on every browser.
--  * unauthorized visitors, hidden/private/incomplete/disabled members, silenced
--                members, blocked pairs, the wrong room, another tab, a full round,
--                a different rules version, or the switch off: all refused.
--  * abuse       fixed verbs and argument values only, 200 bytes per action,
--                4 actions per second per seat, 400 actions per round, one
--                invitation per member per 10 minutes.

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
INSERT INTO private.clubhouse_coop_switch (id) VALUES (true) ON CONFLICT (id) DO NOTHING;
COMMENT ON TABLE private.clubhouse_coop_switch IS
  'Lantern Hour multiplayer on/off (starts OFF). Off: no invitations, joins or actions; open rounds end gently. Solo play is unaffected.';

CREATE TABLE IF NOT EXISTS private.clubhouse_coop_rounds (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room           text NOT NULL CHECK (room IN ('porch', 'lobby', 'lounge', 'workshop', 'sandbox', 'roof', 'cellar')),
  rules          smallint NOT NULL CHECK (rules BETWEEN 1 AND 100),
  seed           integer NOT NULL,
  status         text NOT NULL DEFAULT 'forming' CHECK (status IN ('forming', 'open', 'ended')),
  host           uuid NOT NULL REFERENCES public.community (id) ON DELETE CASCADE,
  next_seq       integer NOT NULL DEFAULT 0,
  roster_ver     integer NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now(),
  started_at     timestamptz,
  last_action_at timestamptz NOT NULL DEFAULT now(),
  ended_at       timestamptz
);
-- At most one live round per room.
CREATE UNIQUE INDEX IF NOT EXISTS clubhouse_coop_rounds_live_room ON private.clubhouse_coop_rounds (room) WHERE status <> 'ended';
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
  seat       smallint NOT NULL,
  verb       text NOT NULL CHECK (verb IN ('show', 'use', 'take', 'give', 'move', 'power', 'unplug', 'signal', 'ready', 'unready', 'leave')),
  arg        jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (octet_length(arg::text) <= 200),
  client_id  uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (round_id, seq)
);
CREATE UNIQUE INDEX IF NOT EXISTS clubhouse_coop_actions_client ON private.clubhouse_coop_actions (round_id, client_id) WHERE client_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS clubhouse_coop_actions_rate ON private.clubhouse_coop_actions (round_id, seat, created_at);

DO $lock$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['clubhouse_coop_switch', 'clubhouse_coop_rounds', 'clubhouse_coop_seats', 'clubhouse_coop_actions'] LOOP
    EXECUTE format('ALTER TABLE private.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE private.%I FROM PUBLIC, anon, authenticated', t);
  END LOOP;
END
$lock$;

-- ---------------------------------------------------------------- helpers

-- The fixed vocabulary of the rules (clubhouse/lantern.js THINGS, CORNERS, signals).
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

-- Who is calling, and may they take part right now in this room, from this tab?
-- Reasons: paused, profile_hidden, profile_incomplete, silenced, not_here (no live,
-- visible presence for this session in this room).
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
  IF v_reason IS NULL AND (NOT (SELECT w.enabled FROM private.clubhouse_presence_switch AS w WHERE w.id)
                           OR NOT (SELECT w.enabled FROM private.clubhouse_coop_switch AS w WHERE w.id)) THEN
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

-- Appends one action (the server's only writer to the log). Caller holds the round lock.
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
  INSERT INTO private.clubhouse_coop_actions (round_id, seq, seat, verb, arg, client_id)
  VALUES (p_round, v_seq, p_seat, p_verb, COALESCE(p_arg, '{}'::jsonb), p_client);
  RETURN v_seq;
END;
$function$;

-- A seat leaves (logged as a 'leave' action so every replay sees it). Ends the round when nobody is left.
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
  UPDATE private.clubhouse_coop_rounds SET roster_ver = roster_ver + 1 WHERE id = p_round;
  IF (SELECT r.status FROM private.clubhouse_coop_rounds AS r WHERE r.id = p_round) = 'open' THEN
    PERFORM private.clubhouse_coop_append(p_round, p_seat, 'leave', '{}'::jsonb, NULL);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM private.clubhouse_coop_seats AS s WHERE s.round_id = p_round AND s.left_at IS NULL) THEN
    UPDATE private.clubhouse_coop_rounds SET status = 'ended', ended_at = now() WHERE id = p_round AND status <> 'ended';
  END IF;
END;
$function$;

-- Graceful departures nobody announced: the lease lapsed (closed tab, lost connection,
-- idle), the member became hidden, incomplete or disabled, was silenced, or blocked a
-- seat-mate (the blocker leaves). Also ends rounds idle for 30 minutes or switched off.
-- Called on every sync of the round and by the cleanup job.
CREATE OR REPLACE FUNCTION private.clubhouse_coop_reconcile(p_round uuid)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE r record; s record; v_why text;
BEGIN
  SELECT * INTO r FROM private.clubhouse_coop_rounds WHERE id = p_round AND status <> 'ended' FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  FOR s IN SELECT * FROM private.clubhouse_coop_seats AS x WHERE x.round_id = p_round AND x.left_at IS NULL ORDER BY x.seat LOOP
    v_why := NULL;
    IF NOT (SELECT w.enabled FROM private.clubhouse_coop_switch AS w WHERE w.id) THEN
      v_why := 'paused';
    ELSIF r.last_action_at < now() - interval '30 minutes' AND COALESCE(r.started_at, r.created_at) < now() - interval '30 minutes' THEN
      v_why := 'ended';
    ELSIF EXISTS (SELECT 1 FROM private.clubhouse_social_silences AS z WHERE z.community_id = s.community_id AND z.until > now()) THEN
      v_why := 'silenced';
    ELSIF NOT EXISTS (
        SELECT 1 FROM private.clubhouse_presence AS p
        JOIN public.community AS c ON c.id = p.community_id
        WHERE p.session_id = s.session_id AND p.community_id = s.community_id AND p.room = r.room AND p.expires_at > now()
          AND COALESCE(c.is_disabled, false) = false AND COALESCE(c.is_hidden, false) = false
          AND c.onboarding_completed IS TRUE AND c.profile_completed IS TRUE) THEN
      v_why := 'idle';
    ELSIF EXISTS (
        SELECT 1 FROM private.clubhouse_coop_seats AS o
        JOIN private.clubhouse_social_blocks AS k ON k.blocker = s.community_id AND k.blocked = o.community_id
        WHERE o.round_id = p_round AND o.left_at IS NULL AND o.seat <> s.seat) THEN
      v_why := 'blocked';
    END IF;
    IF v_why IS NOT NULL THEN PERFORM private.clubhouse_coop_vacate(p_round, s.seat, v_why); END IF;
  END LOOP;
END;
$function$;

-- The round as the caller may see it: status, roster (only when it changed), and the
-- actions after p_seq (at most 100 per answer; 'more' says to ask again).
CREATE OR REPLACE FUNCTION private.clubhouse_coop_view(p_round uuid, p_cid uuid, p_seq integer, p_roster integer)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE r record; v_roster jsonb; v_actions jsonb; v_last integer; v_n integer; v_me smallint;
BEGIN
  SELECT * INTO r FROM private.clubhouse_coop_rounds WHERE id = p_round;
  IF NOT FOUND THEN RETURN jsonb_build_object('id', p_round, 'status', 'gone'); END IF;
  SELECT s.seat INTO v_me FROM private.clubhouse_coop_seats AS s WHERE s.round_id = p_round AND s.community_id = p_cid AND s.left_at IS NULL;
  IF p_roster IS DISTINCT FROM r.roster_ver THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('seat', s.seat, 'name', s.name, 'here', s.left_at IS NULL, 'you', s.community_id = p_cid) ORDER BY s.seat), '[]'::jsonb)
    INTO v_roster FROM private.clubhouse_coop_seats AS s WHERE s.round_id = p_round;
  END IF;
  IF v_me IS NOT NULL OR EXISTS (SELECT 1 FROM private.clubhouse_coop_seats AS s WHERE s.round_id = p_round AND s.community_id = p_cid) THEN
    SELECT coalesce(jsonb_agg(jsonb_build_array(a.seq, a.seat, a.verb, a.arg) ORDER BY a.seq), '[]'::jsonb), max(a.seq), count(*)
    INTO v_actions, v_last, v_n
    FROM (SELECT * FROM private.clubhouse_coop_actions AS x WHERE x.round_id = p_round AND x.seq > COALESCE(p_seq, 0) ORDER BY x.seq LIMIT 100) AS a;
  END IF;
  RETURN jsonb_strip_nulls(jsonb_build_object(
    'id', r.id, 'status', r.status, 'rules', r.rules, 'seed', CASE WHEN r.status = 'open' THEN r.seed END,
    'seat', v_me, 'roster_ver', r.roster_ver, 'roster', v_roster,
    'actions', CASE WHEN v_actions = '[]'::jsonb THEN NULL ELSE v_actions END,
    'seq', GREATEST(COALESCE(p_seq, 0), COALESCE(v_last, 0)),
    'more', CASE WHEN v_n = 100 THEN true END));  -- a full page: ask again from 'seq'
END;
$function$;

-- ---------------------------------------------------------------- sync

-- Replaces clubhouse_social_sync in the browser while multiplayer is on: the same answer
-- (presence + social), plus { coop: { on, invite?, round? } }. One request, no extra
-- requests at rest. p_round/p_seq/p_roster: the caller's round, last seen action and roster version.
CREATE OR REPLACE FUNCTION public.clubhouse_coop_sync(p_session uuid, p_room text, p_known text DEFAULT NULL, p_after bigint DEFAULT NULL,
                                                      p_round uuid DEFAULT NULL, p_seq integer DEFAULT NULL, p_roster integer DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE v_res jsonb; v_cid uuid; v_reason text; v_invite jsonb; v_round jsonb; v_live uuid;
BEGIN
  IF p_seq IS NOT NULL AND p_seq < 0 THEN RAISE EXCEPTION 'Invalid update' USING ERRCODE = '22023'; END IF;
  v_res := public.clubhouse_social_sync(p_session, p_room, p_known, p_after);
  SELECT c.community_id, c.reason INTO v_cid, v_reason FROM private.clubhouse_coop_caller(p_session, p_room) AS c;
  IF p_round IS NOT NULL THEN
    PERFORM private.clubhouse_coop_reconcile(p_round);
    v_round := private.clubhouse_coop_view(p_round, v_cid, p_seq, p_roster);
  END IF;
  IF v_reason IS NULL THEN
    SELECT s.round_id INTO v_live FROM private.clubhouse_coop_seats AS s WHERE s.community_id = v_cid AND s.left_at IS NULL;
    IF v_live IS NULL THEN
      SELECT jsonb_build_object('round', r.id, 'host', (SELECT s.name FROM private.clubhouse_coop_seats AS s WHERE s.round_id = r.id AND s.seat = 0),
                                'status', r.status, 'lanterns', (SELECT count(*) FROM private.clubhouse_coop_seats AS s WHERE s.round_id = r.id AND s.left_at IS NULL))
      INTO v_invite
      FROM private.clubhouse_coop_rounds AS r
      WHERE r.room = p_room AND r.status <> 'ended'
        AND (SELECT count(*) FROM private.clubhouse_coop_seats AS s WHERE s.round_id = r.id AND s.left_at IS NULL) BETWEEN 1 AND 3
        AND NOT EXISTS (SELECT 1 FROM private.clubhouse_coop_seats AS s
                        WHERE s.round_id = r.id AND s.left_at IS NULL AND private.clubhouse_social_blocked(v_cid, s.community_id));
    END IF;
  END IF;
  RETURN v_res || jsonb_build_object('coop', jsonb_strip_nulls(jsonb_build_object(
    'on', v_reason IS NULL OR v_reason IN ('not_here'), 'reason', v_reason, 'invite', v_invite, 'round', v_round)));
END;
$function$;

-- ---------------------------------------------------------------- invite / accept / start / act / leave

-- Light a lantern and invite the room: a forming round, the caller in seat 0. Visible members
-- in the same room see one invitation in their next sync; nobody outside the room is told.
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
  IF EXISTS (SELECT 1 FROM private.clubhouse_coop_seats AS s WHERE s.community_id = v_cid AND s.left_at IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'already_in_round');
  END IF;
  IF EXISTS (SELECT 1 FROM private.clubhouse_coop_rounds AS r WHERE r.host = v_cid AND r.created_at > now() - interval '10 minutes') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'too_soon');
  END IF;
  SELECT r.id INTO v_id FROM private.clubhouse_coop_rounds AS r WHERE r.room = p_room AND r.status <> 'ended';
  IF v_id IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'round_here', 'round', v_id); END IF;
  INSERT INTO private.clubhouse_coop_rounds (room, rules, seed, host)
  VALUES (p_room, p_rules, (floor(random() * 2147483646) + 1)::integer, v_cid) RETURNING id INTO v_id;
  INSERT INTO private.clubhouse_coop_seats (round_id, seat, community_id, session_id, name) VALUES (v_id, 0, v_cid, p_session, v_name);
  RETURN jsonb_build_object('ok', true, 'round', v_id, 'seat', 0);
EXCEPTION WHEN unique_violation THEN
  RETURN jsonb_build_object('ok', false, 'reason', 'round_here');
END;
$function$;

-- Accept an invitation (or rejoin a round you're already in: idempotent).
CREATE OR REPLACE FUNCTION public.clubhouse_coop_accept(p_session uuid, p_round uuid, p_rules smallint)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE r record; v_cid uuid; v_name text; v_reason text; v_seat smallint;
BEGIN
  SELECT * INTO r FROM private.clubhouse_coop_rounds WHERE id = p_round AND status <> 'ended' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'gone'); END IF;
  SELECT c.community_id, c.name, c.reason INTO v_cid, v_name, v_reason FROM private.clubhouse_coop_caller(p_session, r.room) AS c;
  IF v_reason IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', v_reason); END IF;
  IF p_rules IS DISTINCT FROM r.rules THEN RETURN jsonb_build_object('ok', false, 'reason', 'refresh'); END IF;
  SELECT s.seat INTO v_seat FROM private.clubhouse_coop_seats AS s WHERE s.round_id = p_round AND s.community_id = v_cid AND s.left_at IS NULL;
  IF v_seat IS NOT NULL THEN
    IF (SELECT s.session_id FROM private.clubhouse_coop_seats AS s WHERE s.round_id = p_round AND s.seat = v_seat) <> p_session THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'other_tab');
    END IF;
    RETURN jsonb_build_object('ok', true, 'round', p_round, 'seat', v_seat);
  END IF;
  IF EXISTS (SELECT 1 FROM private.clubhouse_coop_seats AS s WHERE s.community_id = v_cid AND s.left_at IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'already_in_round');
  END IF;
  IF EXISTS (SELECT 1 FROM private.clubhouse_coop_seats AS s WHERE s.round_id = p_round AND s.left_at IS NULL
             AND private.clubhouse_social_blocked(v_cid, s.community_id)) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'unavailable');  -- generic: never says who or why
  END IF;
  SELECT g.n INTO v_seat FROM generate_series(0, 3) AS g(n)
  WHERE NOT EXISTS (SELECT 1 FROM private.clubhouse_coop_seats AS s WHERE s.round_id = p_round AND s.seat = g.n) ORDER BY g.n LIMIT 1;
  IF v_seat IS NULL OR (SELECT count(*) FROM private.clubhouse_coop_seats AS s WHERE s.round_id = p_round AND s.left_at IS NULL) >= 4 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'full');
  END IF;
  INSERT INTO private.clubhouse_coop_seats (round_id, seat, community_id, session_id, name) VALUES (p_round, v_seat, v_cid, p_session, v_name);
  UPDATE private.clubhouse_coop_rounds SET roster_ver = roster_ver + 1 WHERE id = p_round;
  RETURN jsonb_build_object('ok', true, 'round', p_round, 'seat', v_seat);
EXCEPTION WHEN unique_violation THEN
  RETURN jsonb_build_object('ok', false, 'reason', 'already_in_round');
END;
$function$;

-- Light the lanterns: anyone seated, once at least two are present. Fixes the seats and the seed.
CREATE OR REPLACE FUNCTION public.clubhouse_coop_start(p_session uuid, p_round uuid)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE r record; v_cid uuid; v_reason text;
BEGIN
  SELECT * INTO r FROM private.clubhouse_coop_rounds WHERE id = p_round AND status <> 'ended' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'gone'); END IF;
  SELECT c.community_id, c.reason INTO v_cid, v_reason FROM private.clubhouse_coop_caller(p_session, r.room) AS c;
  IF v_reason IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', v_reason); END IF;
  IF NOT EXISTS (SELECT 1 FROM private.clubhouse_coop_seats AS s WHERE s.round_id = p_round AND s.community_id = v_cid AND s.session_id = p_session AND s.left_at IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_seated');
  END IF;
  IF r.status = 'open' THEN RETURN jsonb_build_object('ok', true, 'round', p_round); END IF;
  IF (SELECT count(*) FROM private.clubhouse_coop_seats AS s WHERE s.round_id = p_round AND s.left_at IS NULL) < 2 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'need_two');
  END IF;
  UPDATE private.clubhouse_coop_rounds SET status = 'open', started_at = now(), last_action_at = now(), roster_ver = roster_ver + 1 WHERE id = p_round;
  RETURN jsonb_build_object('ok', true, 'round', p_round);
END;
$function$;

-- One action. Idempotent on p_client. Returns the actions after p_seq (including this one).
CREATE OR REPLACE FUNCTION public.clubhouse_coop_act(p_session uuid, p_round uuid, p_client uuid, p_verb text, p_arg jsonb DEFAULT '{}'::jsonb, p_seq integer DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE r record; v_cid uuid; v_reason text; v_seat smallint; v_seq integer;
BEGIN
  IF p_client IS NULL OR p_verb IS NULL OR p_verb = 'leave' OR NOT private.clubhouse_coop_valid(p_verb, COALESCE(p_arg, '{}'::jsonb)) THEN
    RAISE EXCEPTION 'Invalid action' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO r FROM private.clubhouse_coop_rounds WHERE id = p_round FOR UPDATE;   -- one total order per round
  IF NOT FOUND OR r.status <> 'open' THEN RETURN jsonb_build_object('ok', false, 'reason', COALESCE(r.status, 'gone')); END IF;
  SELECT c.community_id, c.reason INTO v_cid, v_reason FROM private.clubhouse_coop_caller(p_session, r.room) AS c;
  SELECT s.seat INTO v_seat FROM private.clubhouse_coop_seats AS s
  WHERE s.round_id = p_round AND s.community_id = v_cid AND s.session_id = p_session AND s.left_at IS NULL;
  IF v_seat IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_seated'); END IF;
  IF v_reason IS NOT NULL THEN
    PERFORM private.clubhouse_coop_vacate(p_round, v_seat, CASE v_reason WHEN 'silenced' THEN 'silenced' WHEN 'paused' THEN 'paused' WHEN 'not_here' THEN 'idle' ELSE 'hidden' END);
    RETURN jsonb_build_object('ok', false, 'reason', v_reason);
  END IF;
  SELECT a.seq INTO v_seq FROM private.clubhouse_coop_actions AS a WHERE a.round_id = p_round AND a.client_id = p_client;
  IF v_seq IS NULL THEN
    IF r.next_seq >= 400 THEN RETURN jsonb_build_object('ok', false, 'reason', 'round_limit'); END IF;
    IF (SELECT count(*) FROM private.clubhouse_coop_actions AS a WHERE a.round_id = p_round AND a.seat = v_seat AND a.created_at > now() - interval '1 second') >= 4 THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'slow_down');
    END IF;
    v_seq := private.clubhouse_coop_append(p_round, v_seat, p_verb, p_arg, p_client);
  END IF;
  RETURN jsonb_build_object('ok', true, 'seq', v_seq, 'round', private.clubhouse_coop_view(p_round, v_cid, p_seq, NULL) - 'roster');
END;
$function$;

-- Step out. Safe to repeat. Works even if the caller is no longer visible.
CREATE OR REPLACE FUNCTION public.clubhouse_coop_leave(p_round uuid)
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
  SELECT s.seat INTO v_seat FROM private.clubhouse_coop_seats AS s WHERE s.round_id = p_round AND s.community_id = v_cid AND s.left_at IS NULL;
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
DECLARE n integer := 0; k integer; v uuid;
BEGIN
  FOR v IN SELECT r.id FROM private.clubhouse_coop_rounds AS r WHERE r.status <> 'ended' LOOP
    PERFORM private.clubhouse_coop_reconcile(v);
  END LOOP;
  -- Forming rounds nobody joined within 10 minutes lapse quietly.
  UPDATE private.clubhouse_coop_seats AS s SET left_at = now(), left_reason = 'ended'
  FROM private.clubhouse_coop_rounds AS r
  WHERE r.id = s.round_id AND r.status = 'forming' AND r.created_at < now() - interval '10 minutes' AND s.left_at IS NULL;
  UPDATE private.clubhouse_coop_rounds SET status = 'ended', ended_at = now() WHERE status = 'forming' AND created_at < now() - interval '10 minutes';
  DELETE FROM private.clubhouse_coop_rounds WHERE status = 'ended' AND ended_at < now() - interval '10 minutes';
  GET DIAGNOSTICS k = ROW_COUNT; n := n + k;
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
    'private.clubhouse_coop_valid(text, jsonb)', 'private.clubhouse_coop_caller(uuid, text)',
    'private.clubhouse_coop_append(uuid, smallint, text, jsonb, uuid)', 'private.clubhouse_coop_vacate(uuid, smallint, text)',
    'private.clubhouse_coop_reconcile(uuid)', 'private.clubhouse_coop_view(uuid, uuid, integer, integer)',
    'private.clubhouse_coop_cleanup()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
  END LOOP;
  FOREACH f IN ARRAY ARRAY[
    'public.clubhouse_coop_sync(uuid, text, text, bigint, uuid, integer, integer)',
    'public.clubhouse_coop_invite(uuid, text, smallint)', 'public.clubhouse_coop_accept(uuid, uuid, smallint)',
    'public.clubhouse_coop_start(uuid, uuid)', 'public.clubhouse_coop_act(uuid, uuid, uuid, text, jsonb, integer)',
    'public.clubhouse_coop_leave(uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
  END LOOP;
END
$grants$;

COMMIT;
