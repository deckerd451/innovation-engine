-- Clubhouse social: DESIGNATE a moderator. Replace the email below with the
-- moderator's sign-in email. They must already be an active CharlestonHacks
-- admin (community.user_role = 'Admin'); the server checks both on every
-- moderation call, so removing the admin role also removes moderation access.
-- Reports and member names become visible to this person in the panel at
-- https://charlestonhacks.com/clubhouse/moderate/ .
DO $add$
DECLARE v_email text := 'moderator@example.org';  -- <- replace
        v_cid uuid; v_admin boolean;
BEGIN
  SELECT c.id, (c.user_role = 'Admin' AND NOT COALESCE(c.is_disabled, false)) INTO v_cid, v_admin
  FROM auth.users AS u JOIN public.community AS c ON c.user_id = u.id
  WHERE lower(u.email) = lower(v_email);
  IF v_cid IS NULL THEN RAISE EXCEPTION 'No member profile for that email'; END IF;
  IF NOT v_admin THEN RAISE EXCEPTION 'That member is not an active admin'; END IF;
  INSERT INTO private.clubhouse_social_moderators (community_id, note) VALUES (v_cid, 'designated ' || now()::date)
  ON CONFLICT (community_id) DO NOTHING;
END
$add$;
SELECT left(btrim(c.name), 80) AS moderator, m.added_at
FROM private.clubhouse_social_moderators m JOIN public.community c ON c.id = m.community_id ORDER BY m.added_at;
