-- Clubhouse social: PAUSE talk for everyone, now. Presence and gameplay are unaffected.
-- Messages in transit are deleted; each browser hides WAVE/SAY on its next sync (≤10 s).
-- Undo with ops/clubhouse_social_resume.sql.
BEGIN;
UPDATE private.clubhouse_social_switch SET enabled = false, changed_at = now(), note = 'paused by operator';
DELETE FROM private.clubhouse_social_messages;
COMMIT;
SELECT enabled, reports_enabled, changed_at FROM private.clubhouse_social_switch;
