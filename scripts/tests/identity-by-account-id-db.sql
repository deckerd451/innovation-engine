\set ON_ERROR_STOP 1
-- After 20261129f: get_community_id_from_auth() resolves the signed-in member
-- by account id. A profile email another member edited never resolves to
-- them; legacy accounts with no profile of their own keep resolving to their
-- unclaimed legacy row (confirmed email only); normal creators keep full use
-- of their own projects; the eight rules are unchanged.
CREATE OR REPLACE FUNCTION pg_temp.as_member(auth_id uuid, email text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', coalesce(auth_id::text, ''), true);
  PERFORM set_config('request.jwt.claim.email', coalesce(email, ''), true);
END $$;
CREATE OR REPLACE FUNCTION pg_temp.resolved(auth_id uuid, email text) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE r uuid;
BEGIN
  PERFORM pg_temp.as_member(auth_id, email);
  SET LOCAL ROLE authenticated; r := public.get_community_id_from_auth(); RESET ROLE; RETURN r;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.rename(auth_id uuid, email text, project uuid) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE n integer;
BEGIN
  PERFORM pg_temp.as_member(auth_id, email);
  SET LOCAL ROLE authenticated;
  UPDATE public.projects SET title = title || '.' WHERE id = project;
  GET DIAGNOSTICS n = ROW_COUNT;
  RESET ROLE; RETURN n;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.create_as(auth_id uuid, email text, creator uuid) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.as_member(auth_id, email);
  SET LOCAL ROLE authenticated;
  BEGIN
    INSERT INTO public.projects (id, title, creator_id) VALUES (gen_random_uuid(), 'new', creator);
  EXCEPTION WHEN insufficient_privilege THEN RESET ROLE; RETURN 'denied';
  END;
  RESET ROLE; RETURN 'ok';
END $$;

BEGIN;
DO $$
DECLARE
  ana uuid := 'a0000000-0000-4000-8000-00000000000a'; ana_c uuid := 'a1000000-0000-4000-8000-00000000000a';
  bob uuid := 'b0000000-0000-4000-8000-00000000000b'; bob_c uuid := 'b1000000-0000-4000-8000-00000000000b';
  lee uuid := '10000000-0000-4000-8000-0000000000aa'; lee_legacy uuid := '11000000-0000-4000-8000-0000000000aa';
  una uuid := '20000000-0000-4000-8000-0000000000bb';
  dup uuid := '30000000-0000-4000-8000-0000000000cc'; dup_c uuid := '31000000-0000-4000-8000-0000000000cc';
BEGIN
  -- Identity resolution.
  IF pg_temp.resolved(bob, 'bob@example.test') IS DISTINCT FROM bob_c THEN RAISE EXCEPTION 'FAIL: Bob is not resolved to his own profile'; END IF;
  IF pg_temp.resolved(ana, 'ana@example.test') IS DISTINCT FROM ana_c THEN RAISE EXCEPTION 'FAIL: Ana is not resolved to her own profile'; END IF;
  IF pg_temp.resolved(lee, 'lee@example.test') IS DISTINCT FROM lee_legacy THEN RAISE EXCEPTION 'FAIL: legacy account lost its legacy profile'; END IF;
  IF pg_temp.resolved(una, 'una@example.test') IS NOT NULL THEN RAISE EXCEPTION 'FAIL: unconfirmed email resolves to a legacy profile'; END IF;
  IF pg_temp.resolved(dup, 'dup@example.test') IS DISTINCT FROM dup_c THEN RAISE EXCEPTION 'FAIL: own profile does not win over a legacy row'; END IF;
  IF pg_temp.resolved(NULL, NULL) IS NOT NULL THEN RAISE EXCEPTION 'FAIL: signed-out caller resolves to a profile'; END IF;
  IF pg_temp.resolved(bob, 'lee@example.test') IS DISTINCT FROM bob_c THEN RAISE EXCEPTION 'FAIL: a token email overrides the account'; END IF;

  -- Projects through the eight rules plus the account-id rules beside them.
  IF pg_temp.rename(bob, 'bob@example.test', 'a2000000-0000-4000-8000-00000000000a') <> 0 THEN RAISE EXCEPTION 'FAIL: Bob can change Ana''s project'; END IF;
  IF pg_temp.rename(bob, 'bob@example.test', 'b2000000-0000-4000-8000-00000000000b') <> 1 THEN RAISE EXCEPTION 'FAIL: Bob cannot change his own project'; END IF;
  IF pg_temp.rename(ana, 'ana@example.test', 'a2000000-0000-4000-8000-00000000000a') <> 1 THEN RAISE EXCEPTION 'FAIL: Ana cannot change her own project'; END IF;
  IF pg_temp.rename(lee, 'lee@example.test', '12000000-0000-4000-8000-0000000000aa') <> 1 THEN RAISE EXCEPTION 'FAIL: legacy account cannot change its legacy project'; END IF;
  IF pg_temp.rename(una, 'una@example.test', '22000000-0000-4000-8000-0000000000bb') <> 0 THEN RAISE EXCEPTION 'FAIL: unconfirmed account changes a legacy project'; END IF;
  IF pg_temp.rename(dup, 'dup@example.test', '32000000-0000-4000-8000-0000000000cc') <> 1 THEN RAISE EXCEPTION 'FAIL: Dup cannot change own project'; END IF;
  IF pg_temp.create_as(bob, 'bob@example.test', ana_c) <> 'denied' THEN RAISE EXCEPTION 'FAIL: Bob creates a project as Ana'; END IF;
  IF pg_temp.create_as(bob, 'bob@example.test', bob_c) <> 'ok' THEN RAISE EXCEPTION 'FAIL: Bob cannot create his own project'; END IF;
  IF pg_temp.create_as(lee, 'lee@example.test', lee_legacy) <> 'ok' THEN RAISE EXCEPTION 'FAIL: legacy account cannot create as its legacy profile'; END IF;

  -- A member can still edit their own profile email; it no longer matters.
  PERFORM pg_temp.as_member(bob, 'bob@example.test');
  SET LOCAL ROLE authenticated;
  UPDATE public.community SET email = 'lee@example.test' WHERE user_id = auth.uid();
  RESET ROLE;
  IF pg_temp.resolved(lee, 'lee@example.test') IS DISTINCT FROM lee_legacy THEN RAISE EXCEPTION 'FAIL: an edited claimed email captures a legacy account'; END IF;
  IF pg_temp.rename(lee, 'lee@example.test', 'b2000000-0000-4000-8000-00000000000b') <> 0 THEN RAISE EXCEPTION 'FAIL: legacy account changes Bob''s project'; END IF;
END $$;
ROLLBACK;
