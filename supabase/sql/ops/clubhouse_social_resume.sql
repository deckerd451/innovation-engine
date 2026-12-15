-- Clubhouse social: turn talk ON. Only after the release is approved.
-- Reports stay as they are (see ops/clubhouse_social_reports_on.sql).
UPDATE private.clubhouse_social_switch SET enabled = true, changed_at = now(), note = 'resumed by operator';
SELECT enabled, reports_enabled, changed_at FROM private.clubhouse_social_switch;
