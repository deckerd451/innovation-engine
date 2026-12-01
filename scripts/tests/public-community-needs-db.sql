\set ON_ERROR_STOP 1
CREATE OR REPLACE FUNCTION pg_temp.ok(cond boolean, msg text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF cond IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: %', msg; END IF; END $$;

-- Owner creates a draft; it must remain private to that owner.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-000000000001', false);
INSERT INTO public.community_need_publications
  (need_title, need_summary, capabilities, action_url, status)
VALUES
  ('Improve neighborhood food access',
   'A local group needs help coordinating reliable food pickup and delivery.',
   ARRAY['Operations','Volunteer coordination','Service design'], 'https://example.org/community-need', 'draft');
SELECT pg_temp.ok((SELECT count(*) FROM community_need_publications) = 1, 'owner can read own draft');
RESET ROLE;

-- A different member cannot read or alter the owner's draft.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'b2000000-0000-0000-0000-000000000002', false);
SELECT pg_temp.ok((SELECT count(*) FROM community_need_publications) = 0, 'other member cannot read draft');
UPDATE public.community_need_publications SET status = 'published';
SELECT pg_temp.ok((SELECT count(*) FROM community_need_publications) = 0, 'other member cannot publish draft');
RESET ROLE;

-- Signed-out visitor cannot see draft, and cannot select the private owner id.
SET ROLE anon;
SELECT pg_temp.ok((SELECT count(*) FROM published_community_needs) = 0, 'visitor cannot see draft');
DO $$ BEGIN
  PERFORM owner_auth_id FROM public.community_need_publications;
  RAISE EXCEPTION 'FAIL: anon selected private owner id';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
RESET ROLE;

-- Owner explicitly publishes. The trigger sets published_at server-side.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-000000000001', false);
UPDATE public.community_need_publications SET status = 'published';
SELECT pg_temp.ok((SELECT published_at IS NOT NULL FROM community_need_publications LIMIT 1), 'publish timestamp is server-set');
RESET ROLE;

SET ROLE anon;
SELECT pg_temp.ok((SELECT count(*) FROM published_community_needs) = 1, 'visitor sees explicitly published need');
SELECT pg_temp.ok((SELECT array_length(capabilities, 1) = 3 FROM published_community_needs LIMIT 1), 'visitor sees public capability labels');
RESET ROLE;

-- Owner can withdraw or let a publication expire; neither remains in the feed.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-000000000001', false);
UPDATE public.community_need_publications SET status = 'withdrawn';
RESET ROLE;
SET ROLE anon;
SELECT pg_temp.ok((SELECT count(*) FROM published_community_needs) = 0, 'withdrawn need disappears');
RESET ROLE;

-- A published record with an expired date is excluded even if its status remains published.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-000000000001', false);
UPDATE public.community_need_publications SET status = 'published', expires_at = now() + interval '1 day';
UPDATE public.community_need_publications SET expires_at = now() - interval '1 minute';
RESET ROLE;
SET ROLE anon;
SELECT pg_temp.ok((SELECT count(*) FROM published_community_needs) = 0, 'expired need disappears');
RESET ROLE;
