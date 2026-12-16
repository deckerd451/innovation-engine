-- Lantern Hour multiplayer: REMOVE a member from the pilot. Replace the email below. While the pilot list
-- is in force they are stepped out of any round on the next sync and can no longer see invitations.
DELETE FROM private.clubhouse_coop_pilot AS p
USING auth.users AS u, public.community AS c
WHERE c.user_id = u.id AND p.community_id = c.id AND lower(u.email) = lower('pilot@example.org');  -- <- replace
SELECT left(btrim(c.name), 80) AS pilot_member, p.added_at
FROM private.clubhouse_coop_pilot AS p JOIN public.community AS c ON c.id = p.community_id ORDER BY p.added_at;
