-- Lantern Hour multiplayer: switch ON for the PILOT MEMBERS ONLY (separately approved). Refuses unless the
-- pilot list is in force and holds 2 to 4 members. Everyone else keeps seeing "switched off". Room talk is
-- not touched. Undo at once with ops/clubhouse_coop_off.sql.
DO $on$
DECLARE v_n integer;
BEGIN
  SELECT count(*) INTO v_n FROM private.clubhouse_coop_pilot;
  IF v_n NOT BETWEEN 2 AND 4 THEN RAISE EXCEPTION 'The pilot list holds % members; expected 2 to 4', v_n; END IF;
  IF NOT (SELECT pilot_only FROM private.clubhouse_coop_switch WHERE id) THEN RAISE EXCEPTION 'pilot_only is off: refusing'; END IF;
  UPDATE private.clubhouse_coop_switch SET enabled = true, changed_at = now(), note = 'pilot on by operator';
END
$on$;
SELECT enabled, pilot_only, changed_at, (SELECT count(*) FROM private.clubhouse_coop_pilot) AS pilot_members FROM private.clubhouse_coop_switch;
