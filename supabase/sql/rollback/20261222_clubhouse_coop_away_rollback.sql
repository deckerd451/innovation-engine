-- ROLLBACK for 20261222_clubhouse_coop_away.sql (Lantern Hour: hold a seat while its tab is in the background).
-- Restores the 20261217_clubhouse_coop.sql bodies of clubhouse_coop_vacate, _reconcile and _view
-- (copied verbatim), removes clubhouse_coop_away and the hold constant, and the away_since and away_auth_session columns.
-- Seats that left as 'away' are recorded as 'idle' (the 20261217 reason for a lapsed lease).
-- Afterwards the function fingerprint is the 20261217 one again: 00c62aafa03e719e45188a22d5d164c2.
-- Browsers need no change: without clubhouse_coop_away they ignore the call, as before the migration.
BEGIN;

DROP FUNCTION IF EXISTS public.clubhouse_coop_away(uuid, uuid);
DROP FUNCTION IF EXISTS private.clubhouse_coop_away_hold();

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

REVOKE ALL ON FUNCTION private.clubhouse_coop_vacate(uuid, smallint, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.clubhouse_coop_reconcile(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.clubhouse_coop_view(uuid, uuid, uuid, integer, integer) FROM PUBLIC, anon, authenticated;

UPDATE private.clubhouse_coop_seats SET left_reason = 'idle' WHERE left_reason = 'away';
DO $check$
DECLARE c text;
BEGIN
  FOR c IN SELECT k.conname FROM pg_constraint AS k
           WHERE k.conrelid = 'private.clubhouse_coop_seats'::regclass AND k.contype = 'c' AND pg_get_constraintdef(k.oid) LIKE '%left_reason%' LOOP
    EXECUTE format('ALTER TABLE private.clubhouse_coop_seats DROP CONSTRAINT %I', c);
  END LOOP;
  ALTER TABLE private.clubhouse_coop_seats ADD CONSTRAINT clubhouse_coop_seats_left_reason_check
    CHECK (left_reason IN ('leave', 'idle', 'hidden', 'blocked', 'silenced', 'paused', 'ended'));
END
$check$;
ALTER TABLE private.clubhouse_coop_seats DROP COLUMN IF EXISTS away_since;
ALTER TABLE private.clubhouse_coop_seats DROP COLUMN IF EXISTS away_auth_session;

DO $verify$
BEGIN
  IF to_regprocedure('public.clubhouse_coop_away(uuid, uuid)') IS NOT NULL
     OR EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'private' AND table_name = 'clubhouse_coop_seats' AND column_name IN ('away_since', 'away_auth_session'))
     OR (SELECT md5(string_agg(p.proname || ':' || md5(p.prosrc), ',' ORDER BY p.proname)) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname IN ('public', 'private') AND p.proname LIKE 'clubhouse_coop%') <> '00c62aafa03e719e45188a22d5d164c2' THEN
    RAISE EXCEPTION 'Rollback incomplete: the 20261217 functions are not restored exactly';
  END IF;
END
$verify$;

COMMIT;
