\set ON_ERROR_STOP 1
-- After 20261129g: Nearify presence is stored only for members whose Nearify
-- authorization is 'authorized'. Revoked, needs_reconfirmation and never-
-- authorized members store nothing new and cannot become live; they can
-- still leave (closing the row) and turn live off. Authorized members are
-- unaffected. All rows roll back.
CREATE OR REPLACE FUNCTION pg_temp.as_member(member uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN PERFORM set_config('request.jwt.claim.sub', coalesce(member::text, ''), true); END $$;
CREATE OR REPLACE FUNCTION pg_temp.ok(j jsonb) RETURNS boolean LANGUAGE sql AS $$ SELECT coalesce((j->>'success')::boolean, false) $$;

BEGIN;
DO $$
DECLARE
  ann uuid := 'a0000000-0000-4000-8000-0000000000a1'; ann_c uuid := 'c0000000-0000-4000-8000-0000000000a1';
  rev uuid := 'a0000000-0000-4000-8000-0000000000a2'; rev_c uuid := 'c0000000-0000-4000-8000-0000000000a2';
  rec uuid := 'a0000000-0000-4000-8000-0000000000a3'; rec_c uuid := 'c0000000-0000-4000-8000-0000000000a3';
  non uuid := 'a0000000-0000-4000-8000-0000000000a4'; non_c uuid := 'c0000000-0000-4000-8000-0000000000a4';
  r jsonb; n int;
BEGIN
  SET LOCAL ROLE authenticated;

  -- Authorized: unchanged behaviour.
  PERFORM pg_temp.as_member(ann);
  IF NOT pg_temp.ok(public.ingest_nearify_event_presence('ev2', 'Demo Day')) THEN RAISE EXCEPTION 'FAIL: authorized member cannot join'; END IF;
  IF NOT pg_temp.ok(public.set_nearify_event_live_presence('ev2', NULL, NULL, true)) THEN RAISE EXCEPTION 'FAIL: authorized member cannot go live'; END IF;
  BEGIN
    PERFORM public.ingest_nearify_event_presence('ev3', NULL, NULL, 'joined', rev_c);
    RAISE EXCEPTION 'FAIL: identity assertion no longer enforced';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- Revoked, needs_reconfirmation, never authorized: nothing new is stored.
  FOREACH r IN ARRAY ARRAY[to_jsonb(rev::text), to_jsonb(rec::text), to_jsonb(non::text)] LOOP
    PERFORM pg_temp.as_member((r #>> '{}')::uuid);
    IF pg_temp.ok(public.ingest_nearify_event_presence('ev2', 'Demo Day')) THEN RAISE EXCEPTION 'FAIL: % stored presence without authorization', r; END IF;
    IF pg_temp.ok(public.ingest_nearify_event_presence('ev1', 'Renamed')) THEN RAISE EXCEPTION 'FAIL: % refreshed presence without authorization', r; END IF;
    IF pg_temp.ok(public.set_nearify_event_live_presence('ev1', NULL, NULL, true)) THEN RAISE EXCEPTION 'FAIL: % went live without authorization', r; END IF;
  END LOOP;
  RESET ROLE;
  SELECT count(*) INTO n FROM public.nearify_event_presence WHERE nearify_event_id = 'ev2' AND community_id <> ann_c;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: % unauthorized presence rows stored', n; END IF;
  IF EXISTS (SELECT 1 FROM public.nearify_event_presence WHERE nearify_event_id = 'ev1' AND event_name = 'Renamed') THEN
    RAISE EXCEPTION 'FAIL: an unauthorized call changed a stored row'; END IF;

  -- Privacy-reducing actions still work without authorization.
  SET LOCAL ROLE authenticated;
  PERFORM pg_temp.as_member(rev);
  IF NOT pg_temp.ok(public.set_nearify_event_live_presence('ev1', NULL, NULL, false)) THEN RAISE EXCEPTION 'FAIL: revoked member cannot turn live off'; END IF;
  PERFORM pg_temp.as_member(rec);
  PERFORM public.ingest_nearify_event_presence('ev1', NULL, NULL, 'left');
  RESET ROLE;
  IF (SELECT is_live FROM public.nearify_event_presence WHERE community_id = rev_c AND nearify_event_id = 'ev1') THEN RAISE EXCEPTION 'FAIL: revoked member is still live'; END IF;
  IF (SELECT status || ':' || is_live FROM public.nearify_event_presence WHERE community_id = rec_c AND nearify_event_id = 'ev1') <> 'left:false' THEN
    RAISE EXCEPTION 'FAIL: leaving without authorization did not close the row'; END IF;
  IF EXISTS (SELECT 1 FROM public.nearify_event_presence WHERE community_id = non_c AND nearify_event_id <> 'ev1') THEN RAISE EXCEPTION 'FAIL: never-authorized member stored a row'; END IF;

  -- Signed out is still refused.
  SET LOCAL ROLE authenticated;
  PERFORM pg_temp.as_member(NULL);
  BEGIN
    PERFORM public.ingest_nearify_event_presence('ev2');
    RAISE EXCEPTION 'FAIL: signed-out call accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RESET ROLE;
END $$;
ROLLBACK;
