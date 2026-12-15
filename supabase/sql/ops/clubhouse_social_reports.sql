-- Clubhouse social: open reports, for an admin reviewing them in the SQL editor.
-- READ-ONLY. Contains the reported message text and member names: do not
-- copy the output into issues, chats or this repository.
SELECT r.id, r.created_at, r.reason, r.note, r.sender_name, r.room, r.kind, r.text, r.target_name, r.sent_at,
       left(btrim(c.name), 80) AS reporter,
       (SELECT count(*) FROM private.clubhouse_social_reports x WHERE x.sender = r.sender AND x.created_at > now() - interval '30 days') AS reports_about_sender_30d,
       (SELECT s.until FROM private.clubhouse_social_silences s WHERE s.community_id = r.sender AND s.until > now()) AS silenced_until
FROM private.clubhouse_social_reports r
JOIN public.community c ON c.id = r.reporter
WHERE r.status = 'open'
ORDER BY r.created_at;
-- To act, as a signed-in admin through the app or here (replace the id):
--   dismiss | remove | silence_1d | silence_7d | lift
--   SELECT public.clubhouse_social_admin_act('<report id>', 'remove');
-- In the SQL editor (no signed-in user) update directly instead, e.g.:
--   BEGIN;
--   DELETE FROM private.clubhouse_social_messages WHERE id = (SELECT message_id FROM private.clubhouse_social_reports WHERE id = '<report id>');
--   INSERT INTO private.clubhouse_social_retracted (message_id) SELECT message_id FROM private.clubhouse_social_reports WHERE id = '<report id>' ON CONFLICT DO NOTHING;
--   UPDATE private.clubhouse_social_reports SET status = 'actioned', action = 'remove', resolved_at = now() WHERE id = '<report id>';
--   COMMIT;
