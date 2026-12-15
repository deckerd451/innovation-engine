-- Clubhouse social: turn REPORTS on (approved 14 Dec 2026: kept for moderators
-- only, deleted 30 days after resolution and 90 days after the report at most).
-- Refuses unless at least one designated moderator exists.
DO $on$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM private.clubhouse_social_moderators m JOIN public.community c ON c.id = m.community_id
                 WHERE c.user_role = 'Admin' AND NOT COALESCE(c.is_disabled, false)) THEN
    RAISE EXCEPTION 'Designate at least one moderator first (ops/clubhouse_social_moderator_add.sql)';
  END IF;
  UPDATE private.clubhouse_social_switch SET reports_enabled = true, changed_at = now(), note = 'reports enabled';
END
$on$;
SELECT enabled, reports_enabled, changed_at FROM private.clubhouse_social_switch;
