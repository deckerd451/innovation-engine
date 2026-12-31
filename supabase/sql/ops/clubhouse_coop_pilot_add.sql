-- Lantern Hour multiplayer: ADD a member to the supervised pilot. Replace the email below with the
-- member's sign-in email (by email, because names are not unique). The member must have an active,
-- visible, complete, named profile. Takes effect on their next sync. Nobody else is affected.
DO $add$
DECLARE v_email text := 'pilot@example.org';  -- <- replace
        v_n integer; v_cid uuid; v_ok boolean;
BEGIN
  SELECT count(*) INTO v_n FROM auth.users AS u JOIN public.community AS c ON c.user_id = u.id WHERE lower(u.email) = lower(v_email);
  IF v_n <> 1 THEN RAISE EXCEPTION 'Expected exactly one member profile for that email, found %', v_n; END IF;
  SELECT c.id, (NOT COALESCE(c.is_disabled, false) AND NOT COALESCE(c.is_hidden, false) AND c.onboarding_completed IS TRUE
                AND c.profile_completed IS TRUE AND private.clubhouse_presence_named(c.name))
  INTO v_cid, v_ok
  FROM auth.users AS u JOIN public.community AS c ON c.user_id = u.id WHERE lower(u.email) = lower(v_email);
  IF NOT v_ok THEN RAISE EXCEPTION 'That member is not eligible (disabled, hidden, incomplete or unnamed profile)'; END IF;
  INSERT INTO private.clubhouse_coop_pilot (community_id, note) VALUES (v_cid, 'pilot ' || now()::date) ON CONFLICT (community_id) DO NOTHING;
END
$add$;
SELECT left(btrim(c.name), 80) AS pilot_member, p.added_at
FROM private.clubhouse_coop_pilot AS p JOIN public.community AS c ON c.id = p.community_id ORDER BY p.added_at;
