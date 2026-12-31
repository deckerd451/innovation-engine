-- Lantern Hour multiplayer: switch OFF for everyone, now. Rounds, seats and actions are deleted at once;
-- each browser says it's switched off on its next sync (3-10 s). The pilot list and pilot_only are kept.
-- Solo play, presence and the rest of the Clubhouse are unaffected.
BEGIN;
UPDATE private.clubhouse_coop_switch SET enabled = false, pilot_only = true, changed_at = now(), note = 'off by operator';
DELETE FROM private.clubhouse_coop_rounds;
COMMIT;
SELECT enabled, pilot_only, changed_at, (SELECT count(*) FROM private.clubhouse_coop_rounds) AS rounds_left FROM private.clubhouse_coop_switch;
