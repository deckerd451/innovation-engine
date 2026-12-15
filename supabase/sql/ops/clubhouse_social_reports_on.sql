-- Clubhouse social: turn REPORTS on. Only once the moderation and retention
-- policy (docs/clubhouse/social-phase1.md §6, charlestonhacks.github.io) has
-- been explicitly approved. Reports keep a copy of the reported message for
-- admins only; deleted 30 days after resolution, 90 days at most.
-- Turn off again by setting reports_enabled = false (existing reports remain
-- until the cleanup job's retention deletes them).
UPDATE private.clubhouse_social_switch SET reports_enabled = true, changed_at = now(), note = 'reports enabled after policy approval';
SELECT enabled, reports_enabled, changed_at FROM private.clubhouse_social_switch;
