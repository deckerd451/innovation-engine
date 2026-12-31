-- Clubhouse social: turn talk ON. Refuses unless the moderation workflow is
-- operational: at least one designated moderator and reports switched on.
DO $on$
BEGIN
  IF NOT (SELECT reports_enabled FROM private.clubhouse_social_switch WHERE id) THEN
    RAISE EXCEPTION 'Turn reports on first (ops/clubhouse_social_reports_on.sql)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM private.clubhouse_social_moderators m JOIN public.community c ON c.id = m.community_id
                 WHERE c.user_role = 'Admin' AND NOT COALESCE(c.is_disabled, false)) THEN
    RAISE EXCEPTION 'Designate at least one moderator first (ops/clubhouse_social_moderator_add.sql)';
  END IF;
  UPDATE private.clubhouse_social_switch SET enabled = true, changed_at = now(), note = 'resumed by operator';
END
$on$;
SELECT enabled, reports_enabled, changed_at FROM private.clubhouse_social_switch;
