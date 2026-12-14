-- Clubhouse presence: PAUSE for everyone, now. Gameplay is unaffected.
-- Every visible member disappears at once; each browser shows "Presence is
-- paused right now" on its next sync (within 10 s) and stops polling.
-- Undo with ops/clubhouse_presence_resume.sql.
BEGIN;
UPDATE private.clubhouse_presence_switch SET enabled = false, changed_at = now(), note = 'paused by operator';
DELETE FROM private.clubhouse_presence;
COMMIT;
SELECT enabled, changed_at FROM private.clubhouse_presence_switch;
