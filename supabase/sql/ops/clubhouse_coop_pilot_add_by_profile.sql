-- Lantern Hour multiplayer: ADD a member to the supervised pilot by their verified profile id
-- (community.id), as done in pilot 1, so no sign-in email is ever typed, stored or logged.
-- Find the id read-only first (by name, then confirm exactly one eligible match), paste it below.
-- The member must have an active, visible, complete, named profile. Takes effect on their next sync.
DO $add$
DECLARE v_cid uuid := '00000000-0000-0000-0000-000000000000';  -- <- replace with the verified community.id
        v_ok boolean;
BEGIN
  SELECT (NOT COALESCE(c.is_disabled, false) AND NOT COALESCE(c.is_hidden, false) AND c.onboarding_completed IS TRUE
          AND c.profile_completed IS TRUE AND private.clubhouse_presence_named(c.name))
  INTO v_ok FROM public.community AS c WHERE c.id = v_cid;
  IF v_ok IS NULL THEN RAISE EXCEPTION 'No member profile with that id'; END IF;
  IF NOT v_ok THEN RAISE EXCEPTION 'That member is not eligible (disabled, hidden, incomplete or unnamed profile)'; END IF;
  INSERT INTO private.clubhouse_coop_pilot (community_id, note) VALUES (v_cid, 'pilot ' || now()::date) ON CONFLICT (community_id) DO NOTHING;
END
$add$;
SELECT left(btrim(c.name), 80) AS pilot_member, p.added_at
FROM private.clubhouse_coop_pilot AS p JOIN public.community AS c ON c.id = p.community_id ORDER BY p.added_at;
