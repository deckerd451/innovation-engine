-- Nearify encounter records follow People you met's rule (20261210), against
-- PostgreSQL (disposable local database). Run by scripts/tests/run-db-tests.sh
-- after nearify-encounter-rules-prod-baseline.sql and the migration. Must FAIL
-- before the migration. Everything rolls back.
\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
BEGIN;

CREATE OR REPLACE FUNCTION pg_temp.eq(p_actual anyelement, p_expected anyelement, p_label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'FAILED: % (expected %, got %)', p_label, p_expected, p_actual;
  END IF;
END $$;
-- Sign in as an account (NULL = signed out), with an optional email claim.
CREATE OR REPLACE FUNCTION pg_temp.as_account(p_user text, p_email text DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', coalesce(p_user, ''), true);
  PERFORM set_config('request.jwt.claims', CASE WHEN p_email IS NULL THEN '{}' ELSE jsonb_build_object('email', p_email)::text END, true);
END $$;
CREATE TEMP TABLE got (n serial, who text, r jsonb) ON COMMIT DROP;
GRANT ALL ON got TO anon, authenticated;
GRANT USAGE ON SEQUENCE got_n_seq TO anon, authenticated;
CREATE OR REPLACE FUNCTION pg_temp.last(p_who text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT r FROM got WHERE who = p_who ORDER BY n DESC LIMIT 1 $$;

-- Members. Account ids a…, member ids c…, edges e….
--   Ann, Bo  authorized, share, discoverable
--   Pat      authorized, shares, not discoverable
--   Rev      disconnected (revoked)
--   Rec      needs reconfirmation, share, discoverable
--   Hid      authorized, share, discoverable, hidden from discovery (Bo is a connection)
--   Cy       never linked
--   Leg      unclaimed legacy profile with email new@example.org (no account)
INSERT INTO public.community (id, user_id, name, email) VALUES
  ('c0000000-0000-4000-8000-0000000000e1', 'a0000000-0000-4000-8000-0000000000e1', 'Ann Lee', 'ann@example.org'),
  ('c0000000-0000-4000-8000-0000000000e2', 'a0000000-0000-4000-8000-0000000000e2', 'Bo Kim', 'bo@example.org'),
  ('c0000000-0000-4000-8000-0000000000e3', 'a0000000-0000-4000-8000-0000000000e3', 'Pat Ruiz', 'pat@example.org'),
  ('c0000000-0000-4000-8000-0000000000e4', 'a0000000-0000-4000-8000-0000000000e4', 'Rev Ng', 'rev@example.org'),
  ('c0000000-0000-4000-8000-0000000000e5', 'a0000000-0000-4000-8000-0000000000e5', 'Rec Diaz', 'rec@example.org'),
  ('c0000000-0000-4000-8000-0000000000e6', 'a0000000-0000-4000-8000-0000000000e6', 'Hid Park', 'hid@example.org'),
  ('c0000000-0000-4000-8000-0000000000e7', 'a0000000-0000-4000-8000-0000000000e7', 'Cy Fox', 'cy@example.org'),
  ('c0000000-0000-4000-8000-0000000000e8', NULL, 'Leg Acy', 'new@example.org');
UPDATE public.community SET is_hidden = true WHERE id = 'c0000000-0000-4000-8000-0000000000e6';
INSERT INTO public.community_experience_authorizations (community_id, experience, status, share_presence, use_context, discoverable) VALUES
  ('c0000000-0000-4000-8000-0000000000e1', 'nearify', 'authorized', true, true, true),
  ('c0000000-0000-4000-8000-0000000000e2', 'nearify', 'authorized', true, true, true),
  ('c0000000-0000-4000-8000-0000000000e3', 'nearify', 'authorized', true, true, false),
  ('c0000000-0000-4000-8000-0000000000e4', 'nearify', 'revoked', false, false, false),
  ('c0000000-0000-4000-8000-0000000000e5', 'nearify', 'needs_reconfirmation', true, true, true),
  ('c0000000-0000-4000-8000-0000000000e6', 'nearify', 'authorized', true, true, true);
INSERT INTO public.connections (from_user_id, to_user_id, status) VALUES
  ('c0000000-0000-4000-8000-0000000000e2', 'c0000000-0000-4000-8000-0000000000e6', 'accepted');
INSERT INTO public.interaction_edges (id, from_user_id, to_user_id, status, type, meta) VALUES
  ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-0000000000e1', 'c0000000-0000-4000-8000-0000000000e2', 'suggested', 'qr_confirmed', '{"event_id":"ev1","signal_type":"qr_confirmed"}'),
  ('e0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-0000000000e1', 'c0000000-0000-4000-8000-0000000000e3', 'suggested', 'qr_confirmed', '{"event_id":"ev2","signal_type":"qr_confirmed"}'),
  ('e0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-0000000000e1', 'c0000000-0000-4000-8000-0000000000e4', 'suggested', 'qr_confirmed', '{"event_id":"ev3","signal_type":"qr_confirmed"}'),
  ('e0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-0000000000e1', 'c0000000-0000-4000-8000-0000000000e6', 'suggested', 'qr_confirmed', '{"event_id":"ev4","signal_type":"qr_confirmed"}'),
  ('e0000000-0000-4000-8000-000000000005', 'c0000000-0000-4000-8000-0000000000e2', 'c0000000-0000-4000-8000-0000000000e6', 'suggested', 'qr_confirmed', '{"event_id":"ev5","signal_type":"qr_confirmed"}'),
  ('e0000000-0000-4000-8000-000000000006', 'c0000000-0000-4000-8000-0000000000e2', 'c0000000-0000-4000-8000-0000000000e5', 'suggested', 'qr_confirmed', '{"event_id":"ev6","signal_type":"qr_confirmed"}'),
  ('e0000000-0000-4000-8000-000000000007', 'c0000000-0000-4000-8000-0000000000e7', 'c0000000-0000-4000-8000-0000000000e1', 'suggested', 'qr_confirmed', '{"event_id":"ev7","signal_type":"qr_confirmed"}');
INSERT INTO public.beacons (id, beacon_key, label, kind) VALUES
  ('b0000000-0000-4000-8000-000000000001', 'k1', 'Hall', 'event');

-- Each member's direct read of interaction_edges, as edge numbers, and People
-- you met's edges for the same member. They must be the same set.
CREATE OR REPLACE FUNCTION pg_temp.direct(p_user text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM pg_temp.as_account(p_user);
  SET LOCAL ROLE authenticated;
  SELECT coalesce(string_agg(right(id::text, 1), ',' ORDER BY id), '') INTO v FROM public.interaction_edges;
  RESET ROLE;
  RETURN v;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.met(p_user text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v jsonb; s text;
BEGIN
  PERFORM pg_temp.as_account(p_user);
  SET LOCAL ROLE authenticated;
  v := public.get_nearify_event_peers();
  RESET ROLE;
  SELECT coalesce(string_agg(right(p->>'edge_id', 1), ',' ORDER BY p->>'edge_id'), '') INTO s
    FROM jsonb_array_elements(v->'events') ev, jsonb_array_elements(ev->'peers') p;
  RETURN s;
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.direct(text), pg_temp.met(text), pg_temp.as_account(text, text) TO authenticated, anon;

-- 1. Reads: People you met's rule, member by member.
SELECT pg_temp.eq(pg_temp.direct('a0000000-0000-4000-8000-0000000000e1'), '1', 'Ann sees only her encounter with Bo');
SELECT pg_temp.eq(pg_temp.direct('a0000000-0000-4000-8000-0000000000e2'), '1,5', 'Bo sees Ann, and Hid (a connection); not Rec (unconfirmed)');
SELECT pg_temp.eq(pg_temp.direct('a0000000-0000-4000-8000-0000000000e3'), '2', 'Pat sees Ann, though Pat is not discoverable');
SELECT pg_temp.eq(pg_temp.direct('a0000000-0000-4000-8000-0000000000e4'), '', 'a disconnected member sees no encounters');
SELECT pg_temp.eq(pg_temp.direct('a0000000-0000-4000-8000-0000000000e5'), '6', 'an unconfirmed member still sees their own, as in People you met');
SELECT pg_temp.eq(pg_temp.direct('a0000000-0000-4000-8000-0000000000e6'), '4,5', 'a hidden member sees others normally');
SELECT pg_temp.eq(pg_temp.direct('a0000000-0000-4000-8000-0000000000e7'), '', 'a never-linked member sees nothing');
DO $$
DECLARE u text;
BEGIN
  FOREACH u IN ARRAY ARRAY['e1','e2','e3','e4','e5','e6','e7'] LOOP
    PERFORM pg_temp.eq(pg_temp.direct('a0000000-0000-4000-8000-0000000000' || u), pg_temp.met('a0000000-0000-4000-8000-0000000000' || u),
      'direct reads match People you met for member ' || u);
  END LOOP;
END $$;

-- Signed-out visitors cannot read the table at all.
DO $$
BEGIN
  PERFORM pg_temp.as_account(NULL);
  SET LOCAL ROLE anon;
  PERFORM count(*) FROM public.interaction_edges;
  RESET ROLE;
  RAISE EXCEPTION 'FAILED: signed-out visitors can still query interaction_edges';
EXCEPTION WHEN insufficient_privilege THEN RESET ROLE;
END $$;

-- 2. No direct writes: members can't edit an encounter row.
DO $$
BEGIN
  PERFORM pg_temp.as_account('a0000000-0000-4000-8000-0000000000e1');
  SET LOCAL ROLE authenticated;
  UPDATE public.interaction_edges SET status = 'accepted', confidence = 1 WHERE id = 'e0000000-0000-4000-8000-000000000001';
  RESET ROLE;
  RAISE EXCEPTION 'FAILED: a member can still UPDATE interaction_edges directly';
EXCEPTION WHEN insufficient_privilege THEN RESET ROLE;
END $$;
DO $$
BEGIN
  PERFORM pg_temp.as_account('a0000000-0000-4000-8000-0000000000e1');
  SET LOCAL ROLE authenticated;
  INSERT INTO public.interaction_edges (from_user_id, to_user_id) VALUES ('c0000000-0000-4000-8000-0000000000e1', 'c0000000-0000-4000-8000-0000000000e2');
  RESET ROLE;
  RAISE EXCEPTION 'FAILED: a member can INSERT encounter records directly';
EXCEPTION WHEN insufficient_privilege THEN RESET ROLE;
END $$;

-- 3. Dismissing through dismiss_interaction_edge.
SELECT pg_temp.as_account('a0000000-0000-4000-8000-0000000000e1');
SET LOCAL ROLE authenticated;
INSERT INTO got (who, r) SELECT 'ann-ignore', public.dismiss_interaction_edge('e0000000-0000-4000-8000-000000000001', 'ignored');
INSERT INTO got (who, r) SELECT 'ann-block', public.dismiss_interaction_edge('e0000000-0000-4000-8000-000000000001', 'blocked');
INSERT INTO got (who, r) SELECT 'ann-unblock', public.dismiss_interaction_edge('e0000000-0000-4000-8000-000000000001', 'ignored');
INSERT INTO got (who, r) SELECT 'ann-accept', public.dismiss_interaction_edge('e0000000-0000-4000-8000-000000000002', 'accepted');
RESET ROLE;
SELECT pg_temp.eq(pg_temp.last('ann-ignore') @> '{"success":true,"status":"ignored","changed":true}', true, 'a participant ignores an encounter');
SELECT pg_temp.eq(pg_temp.last('ann-block') @> '{"success":true,"status":"blocked","changed":true}', true, 'a participant blocks an encounter');
SELECT pg_temp.eq(pg_temp.last('ann-unblock') @> '{"success":true,"status":"blocked","changed":false}', true, 'blocked is final');
SELECT pg_temp.eq(pg_temp.last('ann-accept')->>'success', 'false', 'dismissing cannot set accepted');
SELECT pg_temp.eq((SELECT status FROM public.interaction_edges WHERE id = 'e0000000-0000-4000-8000-000000000002'), 'suggested', 'a refused dismissal changes nothing');
-- A disconnected member can still dismiss their own encounter; a stranger can't.
SELECT pg_temp.as_account('a0000000-0000-4000-8000-0000000000e4');
SET LOCAL ROLE authenticated;
INSERT INTO got (who, r) SELECT 'rev-block', public.dismiss_interaction_edge('e0000000-0000-4000-8000-000000000003', 'blocked');
RESET ROLE;
SELECT pg_temp.eq(pg_temp.last('rev-block')->>'changed', 'true', 'a disconnected member can still block their encounter');
SELECT pg_temp.as_account('a0000000-0000-4000-8000-0000000000e7');
SET LOCAL ROLE authenticated;
INSERT INTO got (who, r) SELECT 'cy-block', public.dismiss_interaction_edge('e0000000-0000-4000-8000-000000000005', 'blocked');
RESET ROLE;
SELECT pg_temp.eq(pg_temp.last('cy-block')->>'error', 'Edge not found', 'a non-participant cannot dismiss, and learns nothing');
SELECT pg_temp.eq((SELECT status FROM public.interaction_edges WHERE id = 'e0000000-0000-4000-8000-000000000005'), 'suggested', 'a stranger''s attempt changes nothing');
DO $$
BEGIN
  PERFORM pg_temp.as_account(NULL);
  SET LOCAL ROLE anon;
  PERFORM public.dismiss_interaction_edge('e0000000-0000-4000-8000-000000000005', 'blocked');
  RESET ROLE;
  RAISE EXCEPTION 'FAILED: signed-out visitors can call dismiss_interaction_edge';
EXCEPTION WHEN insufficient_privilege THEN RESET ROLE;
END $$;

-- 4. Promotion: an encounter the member can't see can't become a request.
SELECT pg_temp.as_account('a0000000-0000-4000-8000-0000000000e1');
SET LOCAL ROLE authenticated;
INSERT INTO got (who, r) SELECT 'ann-promote-pat', public.promote_edge_to_connection('e0000000-0000-4000-8000-000000000002');
INSERT INTO got (who, r) SELECT 'ann-promote-hid', public.promote_edge_to_connection('e0000000-0000-4000-8000-000000000004');
RESET ROLE;
SELECT pg_temp.eq(pg_temp.last('ann-promote-pat')->>'error', 'Edge not found', 'Ann cannot request Pat, who is not discoverable');
SELECT pg_temp.eq(pg_temp.last('ann-promote-hid')->>'error', 'Edge not found', 'Ann cannot request a hidden member she is not connected to');
SELECT pg_temp.as_account('a0000000-0000-4000-8000-0000000000e5');
SET LOCAL ROLE authenticated;
INSERT INTO got (who, r) SELECT 'rec-promote-bo', public.promote_edge_to_connection('e0000000-0000-4000-8000-000000000006');
RESET ROLE;
SELECT pg_temp.as_account('a0000000-0000-4000-8000-0000000000e2');
SET LOCAL ROLE authenticated;
INSERT INTO got (who, r) SELECT 'bo-promote-rec', public.promote_edge_to_connection('e0000000-0000-4000-8000-000000000006');
RESET ROLE;
SELECT pg_temp.eq(pg_temp.last('rec-promote-bo')->>'status', 'pending', 'an encounter the member sees can still become a request');
SELECT pg_temp.eq(pg_temp.last('bo-promote-rec')->>'error', 'Edge not found', 'not towards an unconfirmed member');
SELECT pg_temp.as_account('a0000000-0000-4000-8000-0000000000e3');
SET LOCAL ROLE authenticated;
INSERT INTO got (who, r) SELECT 'pat-promote-ann', public.promote_edge_to_connection('e0000000-0000-4000-8000-000000000002');
RESET ROLE;
SELECT pg_temp.eq(pg_temp.last('pat-promote-ann')->>'status', 'pending', 'Pat can request Ann, whom Pat sees');
SELECT pg_temp.eq((SELECT count(*) FROM public.connections
  WHERE '{c0000000-0000-4000-8000-0000000000e1,c0000000-0000-4000-8000-0000000000e6}'::uuid[] @> ARRAY[from_user_id, to_user_id]), 0::bigint,
  'no request was created towards the hidden member');
SELECT pg_temp.eq((SELECT count(*) FROM public.connections WHERE from_user_id = 'c0000000-0000-4000-8000-0000000000e2'
  AND to_user_id = 'c0000000-0000-4000-8000-0000000000e5'), 0::bigint, 'Bo''s refused promote created nothing');

-- 5. Proximity inference is not member-callable; service_role keeps it.
DO $$
BEGIN
  PERFORM pg_temp.as_account('a0000000-0000-4000-8000-0000000000e1');
  SET LOCAL ROLE authenticated;
  PERFORM public.infer_ble_edges(NULL, 120, 240);
  RESET ROLE;
  RAISE EXCEPTION 'FAILED: members can still run infer_ble_edges';
EXCEPTION WHEN insufficient_privilege THEN RESET ROLE;
END $$;
SELECT pg_temp.eq(has_function_privilege('service_role', 'public.infer_ble_edges(uuid,integer,integer)', 'EXECUTE'), true, 'service_role keeps infer_ble_edges');

-- 6. Presence pings resolve the member by account id only.
SELECT pg_temp.as_account('a0000000-0000-4000-8000-0000000000e1', 'someone-else@example.org');
SET LOCAL ROLE authenticated;
SELECT public.upsert_presence_ping('beacon', 'b0000000-0000-4000-8000-000000000001', 0.7, 25);
RESET ROLE;
SELECT pg_temp.eq((SELECT count(*) FROM public.presence_sessions WHERE user_id = 'c0000000-0000-4000-8000-0000000000e1'), 1::bigint,
  'a member''s ping is stored against their own profile, whatever the email claim');
-- An account with no profile, whose email matches an unclaimed legacy profile.
DO $$
BEGIN
  PERFORM pg_temp.as_account('a0000000-0000-4000-8000-0000000000e9', 'new@example.org');
  SET LOCAL ROLE authenticated;
  PERFORM public.upsert_presence_ping('beacon', 'b0000000-0000-4000-8000-000000000001', 0.7, 25);
  RESET ROLE;
  RAISE EXCEPTION 'FAILED: an account without a profile could ping';
EXCEPTION WHEN insufficient_privilege THEN RESET ROLE;
END $$;
SELECT pg_temp.eq((SELECT count(*) FROM public.presence_sessions WHERE user_id = 'c0000000-0000-4000-8000-0000000000e8'), 0::bigint,
  'no presence is attached to a legacy profile by email');
SELECT pg_temp.eq((SELECT count(*) FROM public.community), 8::bigint, 'no profile is created by a ping');
DO $$
BEGIN
  PERFORM pg_temp.as_account(NULL);
  SET LOCAL ROLE authenticated;
  PERFORM public.upsert_presence_ping('beacon', 'b0000000-0000-4000-8000-000000000001', 0.7, 25);
  RESET ROLE;
  RAISE EXCEPTION 'FAILED: a ping without an account was accepted';
EXCEPTION WHEN insufficient_privilege THEN RESET ROLE;
END $$;
SELECT pg_temp.eq((SELECT proconfig::text FROM pg_proc WHERE oid = 'public.upsert_presence_ping(text,uuid,numeric,integer)'::regprocedure),
  '{"search_path=public, pg_temp"}', 'upsert_presence_ping pins search_path');

ROLLBACK;
\o
\echo nearify-encounter-rules-db: ok
