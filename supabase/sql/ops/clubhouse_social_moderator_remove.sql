-- Clubhouse social: REMOVE a moderator. Replace the email. Takes effect on their next call.
DELETE FROM private.clubhouse_social_moderators m
USING public.community c, auth.users u
WHERE m.community_id = c.id AND c.user_id = u.id AND lower(u.email) = lower('moderator@example.org');  -- <- replace
SELECT left(btrim(c.name), 80) AS moderator, m.added_at
FROM private.clubhouse_social_moderators m JOIN public.community c ON c.id = m.community_id ORDER BY m.added_at;
