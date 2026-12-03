\set ON_ERROR_STOP 1
-- The collaboration outcome workflow from both participants' perspectives,
-- through the real HPOE functions (hpoe_invite, hpoe_advance,
-- hpoe_change_reusable_outcome, hpoe_status, hpoe_my_collaborations,
-- hpoe_my_reusable_outcomes), as each signed-in member. After each step it
-- records what each participant's brief would read (exactly the three
-- functions the Daily Brief calls) into journey_snapshot, which
-- run-db-tests.sh hands to hpoe-outcome-journey-check.js to run through the
-- real brief engine. Refused actions must be refused by the server.
-- Synthetic accounts only. Throwaway clusters only.

CREATE TEMP TABLE journey_snapshot (seq serial, step text, viewer text, status jsonb, collaborations jsonb, outcomes jsonb);

-- Participants: Ana (A) and Ben (B), connected; Cy (C) opted in and
-- connected to Ana, but not in this collaboration.
INSERT INTO auth.users VALUES ('0a000000-0000-4000-8000-0000000000a1'), ('0a000000-0000-4000-8000-0000000000b2'), ('0a000000-0000-4000-8000-0000000000c3');
INSERT INTO public.community (id, user_id, name, skills, is_hidden, is_disabled) VALUES
  ('1a000000-0000-4000-8000-0000000000a1', '0a000000-0000-4000-8000-0000000000a1', 'Ana', ARRAY['gardening'], false, false),
  ('1a000000-0000-4000-8000-0000000000b2', '0a000000-0000-4000-8000-0000000000b2', 'Ben', ARRAY['gardening'], false, false),
  ('1a000000-0000-4000-8000-0000000000c3', '0a000000-0000-4000-8000-0000000000c3', 'Cy', ARRAY['gardening'], false, false);
INSERT INTO public.connections VALUES
  ('1a000000-0000-4000-8000-0000000000a1', '1a000000-0000-4000-8000-0000000000b2', 'accepted'),
  ('1a000000-0000-4000-8000-0000000000a1', '1a000000-0000-4000-8000-0000000000c3', 'accepted');
INSERT INTO public.hpoe_audience SELECT id FROM auth.users WHERE id::text LIKE '0a000000%';
INSERT INTO public.hpoe_opt_in SELECT id FROM auth.users WHERE id::text LIKE '0a000000%';

CREATE OR REPLACE FUNCTION pg_temp.who(name text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE name WHEN 'A' THEN '0a000000-0000-4000-8000-0000000000a1'::uuid WHEN 'B' THEN '0a000000-0000-4000-8000-0000000000b2'::uuid ELSE '0a000000-0000-4000-8000-0000000000c3'::uuid END $$;

-- Record what a participant's brief reads, as that participant.
CREATE OR REPLACE FUNCTION pg_temp.snap(step text, viewer text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE s jsonb; c jsonb; o jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', pg_temp.who(viewer)::text, true);
  SET LOCAL ROLE authenticated;
  SELECT to_jsonb(x) INTO s FROM public.hpoe_status(auth.uid()) x LIMIT 1;
  SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') INTO c FROM public.hpoe_my_collaborations(auth.uid(), 0) x;
  SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') INTO o FROM public.hpoe_my_reusable_outcomes(
    ARRAY(SELECT (e->>'id')::uuid FROM jsonb_array_elements(c) e WHERE (e->>'jointly_confirmed')::boolean)) x;
  RESET ROLE;
  INSERT INTO journey_snapshot (step, viewer, status, collaborations, outcomes) VALUES (step, viewer, s, c, o);
END $$;

-- Run one action as a participant; refused = the server raised a permission
-- or constraint error. Returns 'ok' or 'refused'.
CREATE OR REPLACE FUNCTION pg_temp.act(actor text, stmt text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', pg_temp.who(actor)::text, true);
  SET LOCAL ROLE authenticated;
  BEGIN
    EXECUTE stmt;
  EXCEPTION WHEN insufficient_privilege OR unique_violation OR check_violation OR invalid_parameter_value THEN
    RESET ROLE; RETURN 'refused';
  END;
  RESET ROLE; RETURN 'ok';
END $$;
CREATE OR REPLACE FUNCTION pg_temp.expect(label text, got text, want text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF got IS DISTINCT FROM want THEN RAISE EXCEPTION 'FAIL: % (got %, expected %)', label, got, want; END IF; END $$;

BEGIN;
DO $$
DECLARE
  a text := '0a000000-0000-4000-8000-0000000000a1';
  b text := '0a000000-0000-4000-8000-0000000000b2';
  c_profile text := '1a000000-0000-4000-8000-0000000000b2';
  collab uuid;
  proposal uuid;
BEGIN
  -- Ana invites Ben.
  PERFORM set_config('request.jwt.claim.sub', a, true);
  SET LOCAL ROLE authenticated;
  collab := public.hpoe_invite(auth.uid(), c_profile::uuid, 'garden');
  RESET ROLE;
  PERFORM pg_temp.snap('invited', 'A'); PERFORM pg_temp.snap('invited', 'B');
  PERFORM pg_temp.expect('Ana accepts her own invitation', pg_temp.act('A', format('SELECT public.hpoe_advance(%L, %L, %L)', a, collab, 'accept')), 'refused');
  PERFORM pg_temp.expect('Ben accepts', pg_temp.act('B', format('SELECT public.hpoe_advance(%L, %L, %L)', b, collab, 'accept')), 'ok');
  PERFORM pg_temp.snap('accepted', 'A'); PERFORM pg_temp.snap('accepted', 'B');
  PERFORM pg_temp.expect('an outcome before both confirm the first action', pg_temp.act('A', format('SELECT public.hpoe_change_reusable_outcome(%L, %L, %L, %L)', collab, 'propose', 'asset', 'Too early')), 'refused');
  PERFORM pg_temp.expect('Cy (not in it) records that it started', pg_temp.act('C', format('SELECT public.hpoe_advance(%L, %L, %L)', pg_temp.who('C'), collab, 'start')), 'refused');
  PERFORM pg_temp.expect('Ana records that they started', pg_temp.act('A', format('SELECT public.hpoe_advance(%L, %L, %L)', a, collab, 'start')), 'ok');
  PERFORM pg_temp.snap('started', 'A'); PERFORM pg_temp.snap('started', 'B');
  PERFORM pg_temp.expect('Ana confirms the first action', pg_temp.act('A', format('SELECT public.hpoe_advance(%L, %L, %L)', a, collab, 'confirm')), 'ok');
  PERFORM pg_temp.snap('a_confirmed', 'A'); PERFORM pg_temp.snap('a_confirmed', 'B');
  PERFORM pg_temp.expect('an outcome with only one confirmation', pg_temp.act('A', format('SELECT public.hpoe_change_reusable_outcome(%L, %L, %L, %L)', collab, 'propose', 'asset', 'Still early')), 'refused');
  PERFORM pg_temp.expect('Ben confirms the first action', pg_temp.act('B', format('SELECT public.hpoe_advance(%L, %L, %L)', b, collab, 'confirm')), 'ok');
  PERFORM pg_temp.snap('jointly_confirmed', 'A'); PERFORM pg_temp.snap('jointly_confirmed', 'B');

  -- The outcome.
  PERFORM pg_temp.expect('Cy proposes an outcome of their collaboration', pg_temp.act('C', format('SELECT public.hpoe_change_reusable_outcome(%L, %L, %L, %L)', collab, 'propose', 'asset', 'Not mine')), 'refused');
  PERFORM pg_temp.expect('Ana reports reuse before any outcome', pg_temp.act('A', format('SELECT public.hpoe_change_reusable_outcome(%L, %L, p_proposal => gen_random_uuid())', collab, 'report_reuse')), 'refused');
  PERFORM pg_temp.expect('Ana proposes an outcome', pg_temp.act('A', format('SELECT public.hpoe_change_reusable_outcome(%L, %L, %L, %L)', collab, 'propose', 'asset', 'Shared planting checklist')), 'ok');
  SELECT o.proposal_id INTO proposal FROM public.hpoe_reusable_outcome o WHERE o.collaboration_id = collab;
  PERFORM pg_temp.snap('proposed', 'A'); PERFORM pg_temp.snap('proposed', 'B');
  PERFORM pg_temp.expect('Ana confirms her own outcome', pg_temp.act('A', format('SELECT public.hpoe_change_reusable_outcome(%L, %L, p_proposal => %L)', collab, 'confirm', proposal)), 'refused');
  PERFORM pg_temp.expect('Cy confirms their outcome', pg_temp.act('C', format('SELECT public.hpoe_change_reusable_outcome(%L, %L, p_proposal => %L)', collab, 'confirm', proposal)), 'refused');
  PERFORM pg_temp.expect('Ben reports reuse before confirming', pg_temp.act('B', format('SELECT public.hpoe_change_reusable_outcome(%L, %L, p_proposal => %L)', collab, 'report_reuse', proposal)), 'refused');
  PERFORM pg_temp.expect('a second outcome for the same collaboration', pg_temp.act('B', format('SELECT public.hpoe_change_reusable_outcome(%L, %L, %L, %L)', collab, 'propose', 'capability', 'Another')), 'refused');
  PERFORM pg_temp.expect('Ben confirms with a stale proposal id', pg_temp.act('B', format('SELECT public.hpoe_change_reusable_outcome(%L, %L, p_proposal => gen_random_uuid())', collab, 'confirm')), 'refused');
  PERFORM pg_temp.snap('still_proposed', 'A'); PERFORM pg_temp.snap('still_proposed', 'B');
  PERFORM pg_temp.expect('Ben confirms the outcome', pg_temp.act('B', format('SELECT public.hpoe_change_reusable_outcome(%L, %L, p_proposal => %L)', collab, 'confirm', proposal)), 'ok');
  PERFORM pg_temp.snap('outcome_confirmed', 'A'); PERFORM pg_temp.snap('outcome_confirmed', 'B');
  PERFORM pg_temp.expect('Cy reports reuse', pg_temp.act('C', format('SELECT public.hpoe_change_reusable_outcome(%L, %L, p_proposal => %L)', collab, 'report_reuse', proposal)), 'refused');
  PERFORM pg_temp.expect('Ana reports reuse', pg_temp.act('A', format('SELECT public.hpoe_change_reusable_outcome(%L, %L, p_proposal => %L)', collab, 'report_reuse', proposal)), 'ok');
  PERFORM pg_temp.snap('a_reused', 'A'); PERFORM pg_temp.snap('a_reused', 'B');
  PERFORM pg_temp.expect('Ben reports reuse', pg_temp.act('B', format('SELECT public.hpoe_change_reusable_outcome(%L, %L, p_proposal => %L)', collab, 'report_reuse', proposal)), 'ok');
  PERFORM pg_temp.snap('both_reused', 'A'); PERFORM pg_temp.snap('both_reused', 'B');

  -- Withdrawal (existing behaviour, unchanged): either participant may, and
  -- the outcome is gone for both.
  PERFORM pg_temp.expect('Cy withdraws their outcome', pg_temp.act('C', format('SELECT public.hpoe_change_reusable_outcome(%L, %L)', collab, 'withdraw')), 'refused');
  PERFORM pg_temp.expect('Ben withdraws the outcome', pg_temp.act('B', format('SELECT public.hpoe_change_reusable_outcome(%L, %L)', collab, 'withdraw')), 'ok');
  PERFORM pg_temp.snap('withdrawn', 'A'); PERFORM pg_temp.snap('withdrawn', 'B');
  PERFORM pg_temp.expect('Ana confirms the withdrawn outcome', pg_temp.act('A', format('SELECT public.hpoe_change_reusable_outcome(%L, %L, p_proposal => %L)', collab, 'confirm', proposal)), 'refused');
  PERFORM pg_temp.expect('Ana reports reuse of the withdrawn outcome', pg_temp.act('A', format('SELECT public.hpoe_change_reusable_outcome(%L, %L, p_proposal => %L)', collab, 'report_reuse', proposal)), 'refused');

  -- A changed session: the request names another account than the signed-in one.
  PERFORM pg_temp.expect('an action for an account other than the signed-in one', pg_temp.act('A', format('SELECT public.hpoe_advance(%L, %L, %L)', b, collab, 'confirm')), 'refused');
  -- Cy never sees their collaboration or its outcome.
  PERFORM pg_temp.snap('outsider', 'C');
END $$;
\pset tuples_only on
\pset format unaligned
\o :snapshot_file
SELECT jsonb_agg(jsonb_build_object('step', step, 'viewer', viewer, 'status', status, 'collaborations', collaborations, 'outcomes', outcomes) ORDER BY seq) FROM journey_snapshot;
\o
ROLLBACK;
