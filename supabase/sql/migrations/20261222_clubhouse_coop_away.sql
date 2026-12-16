-- Clubhouse Lantern Hour multiplayer: hold a seat while its tab is in the background (DRAFT FOR REVIEW).
--
-- NOT APPLIED. Do not apply to a project without separate approval. Needs 20261217_clubhouse_coop.sql.
-- Exercised only on a throwaway local Supabase stack by .github/workflows/clubhouse-coop-integration.yml.
-- Design and pilot findings: charlestonhacks.github.io docs/clubhouse/COOP_PILOT_1.md.
--
-- Pilot 1 found that a tab in the background stops syncing, its presence lease lapses after 90 s,
-- and the round then steps the player out as if they had left. This separates temporary inactivity
-- from deliberate departure:
--
--   * The browser calls clubhouse_coop_away ONCE when its tab goes into the background. Nothing
--     else is sent while hidden (no background polling). The seat records away_since.
--   * While a seat is away and its ONLY problem is a lapsed presence lease, it is held until
--     away_since + 6 min 30 s (the 90 s lease, then 5 minutes). Round-mates see { away: true }.
--   * The tab comes back: its presence is renewed after away_since, and the next reconcile clears
--     away_since. Not back in time: stepped out with left_reason 'away', logged as
--     leave { why: 'away' } so every replay can word it gently.
--   * Everything else still steps a seat out at once, away or not: QUIT / Hide me / sign-out /
--     closing the tab (clubhouse_coop_leave), multiplayer off, removed from the pilot, silenced,
--     profile hidden or incomplete, a block, or a live lease in another room.
--   * General visibility is unchanged: presence leases, rooms and head counts are not touched.
--     Only the round's own participants see that a seat is away.
--
-- Changes: one column, one CHECK value, one new member-callable function (clubhouse_coop_away), one
-- private constant, and new bodies for clubhouse_coop_reconcile, clubhouse_coop_vacate and
-- clubhouse_coop_view (same signatures). Rollback: rollback/20261222_clubhouse_coop_away_rollback.sql.

BEGIN;

DO $guard$
BEGIN
  IF to_regclass('private.clubhouse_coop_seats') IS NULL OR to_regprocedure('private.clubhouse_coop_reconcile(uuid)') IS NULL THEN
    RAISE EXCEPTION 'Apply 20261217_clubhouse_coop.sql first';
  END IF;
END
$guard$;

ALTER TABLE private.clubhouse_coop_seats ADD COLUMN IF NOT EXISTS away_since timestamptz;

-- left_reason gains 'away' (a held seat whose tab did not come back in time).
DO $check$
DECLARE c text;
BEGIN
  FOR c IN SELECT k.conname FROM pg_constraint AS k
           WHERE k.conrelid = 'private.clubhouse_coop_seats'::regclass AND k.contype = 'c' AND pg_get_constraintdef(k.oid) LIKE '%left_reason%' LOOP
    EXECUTE format('ALTER TABLE private.clubhouse_coop_seats DROP CONSTRAINT %I', c);
  END LOOP;
  ALTER TABLE private.clubhouse_coop_seats ADD CONSTRAINT clubhouse_coop_seats_left_reason_check
    CHECK (left_reason IN ('leave', 'idle', 'hidden', 'blocked', 'silenced', 'paused', 'ended', 'away'));
END
$check$;

-- How long an away seat is held, from the moment its tab went into the background: the 90 s presence
-- lease, then 5 minutes.
CREATE OR REPLACE FUNCTION private.clubhouse_coop_away_hold()
RETURNS interval
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $function$
  SELECT interval '6 minutes 30 seconds';
$function$;

-- A seat leaves (logged as 'leave' while the round is open, so every replay sees it; { why: 'away' } when a
-- held seat ran out of time). With nobody left the round ends; otherwise the rest may now be complete.
-- The caller holds the round lock.
CREATE OR REPLACE FUNCTION private.clubhouse_coop_vacate(p_round uuid, p_seat smallint, p_reason text)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  UPDATE private.clubhouse_coop_seats SET left_at = now(), left_reason = p_reason, away_since = NULL
  WHERE round_id = p_round AND seat = p_seat AND left_at IS NULL;
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM private.clubhouse_coop_forget(p_round, p_seat);
  UPDATE private.clubhouse_coop_rounds SET roster_ver = roster_ver + 1 WHERE id = p_round;
  IF (SELECT r.status FROM private.clubhouse_coop_rounds AS r WHERE r.id = p_round) = 'open' THEN
    PERFORM private.clubhouse_coop_append(p_round, p_seat, 'leave',
      CASE WHEN p_reason = 'away' THEN '{"why": "away"}'::jsonb ELSE '{}'::jsonb END, NULL);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM private.clubhouse_coop_seats AS s WHERE s.round_id = p_round AND s.left_at IS NULL) THEN
    UPDATE private.clubhouse_coop_rounds SET status = 'ended', ended_at = COALESCE(ended_at, now()) WHERE id = p_round AND status IN ('forming', 'open');
  ELSE
    PERFORM private.clubhouse_coop_settle(p_round);
  END IF;
END;
$function$;

-- Locks the round, applies its lifetime, and steps out every seat that may no longer take part.
-- An away seat whose only problem is a lapsed lease is held (see the header); it is cleared once its
-- tab's presence has been renewed after it went away. Returns the round's status ('gone' if none).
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
    UPDATE private.clubhouse_coop_seats SET left_at = now(), left_reason = 'ended', name = '', away_since = NULL WHERE round_id = p_round AND left_at IS NULL;
    UPDATE private.clubhouse_coop_rounds SET status = 'ended', ended_at = now(), roster_ver = roster_ver + 1 WHERE id = p_round;
    RETURN 'ended';
  END IF;
  IF r.status IN ('forming', 'open', 'done') THEN
    FOR s IN SELECT x.seat, x.community_id, x.session_id, x.away_since FROM private.clubhouse_coop_seats AS x
             WHERE x.round_id = p_round AND x.left_at IS NULL ORDER BY x.seat LOOP
      v_why := private.clubhouse_coop_seat_problem(p_round, s.seat);
      IF v_why = 'idle' AND s.away_since IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM private.clubhouse_presence AS p
                         WHERE p.session_id = s.session_id AND p.community_id = s.community_id AND p.expires_at > now()) THEN
        -- Away, with no live lease anywhere: held for a while, then stepped out as 'away'.
        IF s.away_since > now() - private.clubhouse_coop_away_hold() THEN CONTINUE; END IF;
        v_why := 'away';
      END IF;
      IF v_why IS NULL THEN
        IF s.away_since IS NOT NULL AND EXISTS (
             SELECT 1 FROM private.clubhouse_presence AS p
             WHERE p.session_id = s.session_id AND p.community_id = s.community_id AND p.room = r.room
               AND p.expires_at > now() AND p.seen_at > s.away_since) THEN
          -- Back: the tab renewed its presence after it went away.
          UPDATE private.clubhouse_coop_seats SET away_since = NULL WHERE round_id = p_round AND seat = s.seat;
          UPDATE private.clubhouse_coop_rounds SET roster_ver = roster_ver + 1 WHERE id = p_round;
        END IF;
        CONTINUE;
      END IF;
      IF r.status = 'done' THEN
        -- A finished round stays readable only by participants who are still eligible, from the same tab,
        -- in the same room, with a live lease (or away within the hold).
        UPDATE private.clubhouse_coop_seats SET left_at = now(), left_reason = v_why, away_since = NULL WHERE round_id = p_round AND seat = s.seat;
        PERFORM private.clubhouse_coop_forget(p_round, s.seat);
      ELSE
        PERFORM private.clubhouse_coop_vacate(p_round, s.seat, v_why);
      END IF;
    END LOOP;
    IF r.status IN ('forming', 'open') THEN PERFORM private.clubhouse_coop_settle(p_round); END IF;
  END IF;
  RETURN (SELECT x.status FROM private.clubhouse_coop_rounds AS x WHERE x.id = p_round);
END;
$function$;

-- The round as a seated participant may see it: status, roster (only when it changed; an away seat is
-- marked away: true), and the actions after p_seq (pages of 100). Anyone else: { state: 'not_member' }.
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
    SELECT coalesce(jsonb_agg(jsonb_build_object('seat', s.seat, 'name', s.name, 'you', s.seat = v_me,
                                                 'away', CASE WHEN s.away_since IS NOT NULL THEN true END) ORDER BY s.seat), '[]'::jsonb)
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

-- This tab is going into the background: hold my seat for a while. Bound to the calling tab, like leave.
-- Eligibility is reconciled first, so it never protects a seat that may no longer take part. Safe to repeat.
CREATE OR REPLACE FUNCTION public.clubhouse_coop_away(p_session uuid, p_round uuid)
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
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_member'); END IF;
  PERFORM private.clubhouse_coop_reconcile(p_round);
  v_seat := private.clubhouse_coop_my_seat(p_round, v_cid, p_session);
  IF v_seat IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_member'); END IF;
  UPDATE private.clubhouse_coop_seats SET away_since = now() WHERE round_id = p_round AND seat = v_seat AND away_since IS NULL;
  IF FOUND THEN UPDATE private.clubhouse_coop_rounds SET roster_ver = roster_ver + 1 WHERE id = p_round; END IF;
  RETURN jsonb_build_object('ok', true);
END;
$function$;

REVOKE ALL ON FUNCTION private.clubhouse_coop_away_hold() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.clubhouse_coop_vacate(uuid, smallint, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.clubhouse_coop_reconcile(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.clubhouse_coop_view(uuid, uuid, uuid, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.clubhouse_coop_away(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.clubhouse_coop_away(uuid, uuid) TO authenticated;

COMMIT;
