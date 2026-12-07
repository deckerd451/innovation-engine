-- Nearify reads honour Nearify authorization (20261207b), against
-- PostgreSQL (disposable local database). Run by scripts/tests/run-authz-db.sh
-- section 8, after the baselines, nearify-read-authorization-baseline.sql and
-- the migrations. Must FAIL before 20261207b. All rows roll back.
--
-- Vic (authorized) met, at Harbor Night:
--   Pat Rivers  authorized, not connected      -> "Pat R.", no photo, no bio
--   Cora Lane   authorized, accepted connection -> full name, photo, bio
--   Rex Moss    revoked                         -> not listed
--   Nia Ortiz   never linked (no row)           -> not listed
--   Ned Park    needs_reconfirmation            -> not listed (candidate rule)
\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
BEGIN;

INSERT INTO public.community (id, user_id, name, email, bio, image_url, is_hidden) VALUES
  ('10000000-0000-4000-8000-0000000000c1', 'a0000000-0000-4000-8000-0000000000c1', 'Vic Hale', 'vic@example.test', 'Vic bio', NULL, false),
  ('10000000-0000-4000-8000-0000000000c2', 'a0000000-0000-4000-8000-0000000000c2', 'Pat Rivers', 'pat@example.test', 'Pat private bio', 'https://example.test/pat.png', false),
  ('10000000-0000-4000-8000-0000000000c3', 'a0000000-0000-4000-8000-0000000000c3', 'Cora Lane', 'cora@example.test', 'Cora bio', 'https://example.test/cora.png', false),
  ('10000000-0000-4000-8000-0000000000c4', 'a0000000-0000-4000-8000-0000000000c4', 'Rex Moss', 'rex@example.test', 'Rex bio', 'https://example.test/rex.png', false),
  ('10000000-0000-4000-8000-0000000000c5', 'a0000000-0000-4000-8000-0000000000c5', 'Nia Ortiz', 'nia@example.test', 'Nia bio', NULL, false),
  ('10000000-0000-4000-8000-0000000000c6', 'a0000000-0000-4000-8000-0000000000c6', 'Ned Park', 'ned@example.test', 'Ned bio', NULL, false);

INSERT INTO public.community_experience_authorizations (community_id, experience, status) VALUES
  ('10000000-0000-4000-8000-0000000000c1', 'nearify', 'authorized'),
  ('10000000-0000-4000-8000-0000000000c2', 'nearify', 'authorized'),
  ('10000000-0000-4000-8000-0000000000c3', 'nearify', 'authorized'),
  ('10000000-0000-4000-8000-0000000000c4', 'nearify', 'revoked'),
  ('10000000-0000-4000-8000-0000000000c6', 'nearify', 'needs_reconfirmation');

INSERT INTO public.connections (from_user_id, to_user_id, status) VALUES
  ('10000000-0000-4000-8000-0000000000c3', '10000000-0000-4000-8000-0000000000c1', 'accepted');

INSERT INTO public.interaction_edges (id, from_user_id, to_user_id, status, meta) VALUES
  ('70000000-0000-4000-8000-0000000000c2', '10000000-0000-4000-8000-0000000000c1', '10000000-0000-4000-8000-0000000000c2', 'suggested', '{"event_id": "ev-harbor", "event_name": "Harbor Night", "signal_type": "qr_confirmed", "occurred_at": "2026-10-01T20:00:00Z"}'),
  ('70000000-0000-4000-8000-0000000000c3', '10000000-0000-4000-8000-0000000000c3', '10000000-0000-4000-8000-0000000000c1', 'suggested', '{"event_id": "ev-harbor", "event_name": "Harbor Night", "signal_type": "qr_confirmed", "occurred_at": "2026-10-01T20:30:00Z"}'),
  ('70000000-0000-4000-8000-0000000000c4', '10000000-0000-4000-8000-0000000000c1', '10000000-0000-4000-8000-0000000000c4', 'suggested', '{"event_id": "ev-harbor", "event_name": "Harbor Night", "signal_type": "qr_confirmed", "occurred_at": "2026-10-01T21:00:00Z"}'),
  ('70000000-0000-4000-8000-0000000000c5', '10000000-0000-4000-8000-0000000000c5', '10000000-0000-4000-8000-0000000000c1', 'suggested', '{"event_id": "ev-harbor", "event_name": "Harbor Night", "signal_type": "qr_confirmed", "occurred_at": "2026-10-01T21:30:00Z"}'),
  ('70000000-0000-4000-8000-0000000000c6', '10000000-0000-4000-8000-0000000000c1', '10000000-0000-4000-8000-0000000000c6', 'suggested', '{"event_id": "ev-harbor", "event_name": "Harbor Night", "signal_type": "qr_confirmed", "occurred_at": "2026-10-01T22:00:00Z"}');

CREATE TEMP TABLE seen (who text, r jsonb) ON COMMIT DROP;
GRANT ALL ON seen TO authenticated;

SELECT t.act('a0000000-0000-4000-8000-0000000000c1');
SET LOCAL ROLE authenticated;
INSERT INTO seen SELECT 'vic', public.get_nearify_event_peers();
RESET ROLE;
SELECT t.act('a0000000-0000-4000-8000-0000000000c4');
SET LOCAL ROLE authenticated;
INSERT INTO seen SELECT 'rex', public.get_nearify_event_peers();
RESET ROLE;
SELECT t.act('a0000000-0000-4000-8000-0000000000c5');
SET LOCAL ROLE authenticated;
INSERT INTO seen SELECT 'nia', public.get_nearify_event_peers();
RESET ROLE;
SELECT t.act('a0000000-0000-4000-8000-0000000000c6');
SET LOCAL ROLE authenticated;
INSERT INTO seen SELECT 'ned', public.get_nearify_event_peers();
RESET ROLE;

-- Peers: authorized only.
SELECT t.eq((SELECT count(*) FROM seen, jsonb_path_query(r, '$.events[*].peers[*]') p WHERE who = 'vic'), 2,
            'Vic sees only peers whose Nearify authorization is active (Pat, Cora)');
SELECT t.eq((SELECT count(*) FROM seen WHERE who = 'vic' AND r::text ~ '(0000000000c4|0000000000c5|0000000000c6|Rex|Nia|Ned)'), 0,
            'no id, edge id or name of a revoked, unlinked or unconfirmed peer');
-- Not connected: "First L.", no photo URL, no bio.
SELECT t.eq((SELECT count(*) FROM seen, jsonb_path_query(r, '$.events[*].peers[*] ? (@.name == "Pat R." && @.avatar_url == null && @.headline == null)') p
             WHERE who = 'vic'), 1, 'a peer who is not a connection is "First L." with no photo URL or bio');
SELECT t.eq((SELECT count(*) FROM seen WHERE who = 'vic' AND r::text ~ '(Rivers|Pat private bio|pat\.png)'), 0,
            'nothing more of Pat than "Pat R."');
-- Accepted connection: full details, as before.
SELECT t.eq((SELECT count(*) FROM seen, jsonb_path_query(r, '$.events[*].peers[*] ? (@.name == "Cora Lane" && @.headline == "Cora bio" && @.avatar_url == "https://example.test/cora.png")') p
             WHERE who = 'vic'), 1, 'an accepted connection keeps full name, photo URL and bio');
-- Callers: revoked and never linked see nothing; needs_reconfirmation sees
-- their own encounters with authorized peers.
SELECT t.eq((SELECT count(*) FROM seen WHERE who = 'rex' AND (r->>'success')::boolean AND jsonb_array_length(r->'events') = 0), 1,
            'a member who revoked Nearify sees an empty list');
SELECT t.eq((SELECT count(*) FROM seen WHERE who = 'nia' AND (r->>'success')::boolean AND jsonb_array_length(r->'events') = 0), 1,
            'a member who never linked Nearify sees an empty list');
SELECT t.eq((SELECT count(*) FROM seen, jsonb_path_query(r, '$.events[*].peers[*] ? (@.name == "Vic H.")') p WHERE who = 'ned'), 1,
            'a member asked to reconfirm still sees their own encounters');

-- Filtered, not deleted.
SELECT t.eq((SELECT count(*) FROM public.interaction_edges WHERE '10000000-0000-4000-8000-0000000000c1' IN (from_user_id, to_user_id)), 5,
            'every encounter record is kept');

-- Grants: peers and recommendations for members only.
DO $$ BEGIN
  IF has_function_privilege('anon', 'public.get_nearify_event_peers()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAILED: anon can execute get_nearify_event_peers';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.get_nearify_event_peers()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAILED: members cannot execute get_nearify_event_peers';
  END IF;
  IF has_function_privilege('anon', 'public.get_nearify_event_recommendations(text, integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAILED: anon can execute get_nearify_event_recommendations';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.get_nearify_event_recommendations(text, integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAILED: members cannot execute get_nearify_event_recommendations';
  END IF;
END $$;

-- Recommendations, called as a member, honour the candidate gate.
INSERT INTO public.nearify_event_presence (community_id, nearify_event_id, event_name, status, is_live) VALUES
  ('10000000-0000-4000-8000-0000000000c1', 'ev-live', 'Live Night', 'joined', true),
  ('10000000-0000-4000-8000-0000000000c2', 'ev-live', 'Live Night', 'joined', true),
  ('10000000-0000-4000-8000-0000000000c4', 'ev-live', 'Live Night', 'joined', true);
SELECT t.act('a0000000-0000-4000-8000-0000000000c1');
SET LOCAL ROLE authenticated;
INSERT INTO seen SELECT 'vic-recs', public.get_nearify_event_recommendations('ev-live', 3);
RESET ROLE;
SELECT t.eq((SELECT jsonb_array_length(r->'recommendations') FROM seen WHERE who = 'vic-recs'), 1,
            'recommendations run for a member and list only the authorized co-attendee');

-- Co-attendee presence policy absent.
SELECT t.eq((SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'nearify_event_presence'
             AND policyname = 'Users can view co-attendees at events they''re currently at'), 0,
            'no co-attendee presence policy');

ROLLBACK;
\o
\echo 'Nearify read authorization checks passed'
