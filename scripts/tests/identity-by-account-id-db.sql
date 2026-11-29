\set ON_ERROR_STOP 1
-- After 20261129f: get_community_id_from_auth() resolves the signed-in member
-- by account id. A profile email another member edited never resolves to
-- them; legacy accounts with no profile of their own keep resolving to their
-- unclaimed legacy row (confirmed email only, case-insensitive, oldest first);
-- normal creators keep full use of their own projects and connections; the
-- eight rules are unchanged.
--
-- Every write below is a probe: it runs in a subtransaction that is always
-- undone, so the checks do not depend on each other. Expected to FAIL before
-- the migration (run-db-tests.sh checks that).
CREATE OR REPLACE FUNCTION pg_temp.as_member(auth_id uuid, email text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', coalesce(auth_id::text, ''), true);
  PERFORM set_config('request.jwt.claim.email', coalesce(email, ''), true);
END $$;
CREATE OR REPLACE FUNCTION pg_temp.resolved(auth_id uuid, email text, fn text DEFAULT 'get_community_id_from_auth') RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE r uuid;
BEGIN
  PERFORM pg_temp.as_member(auth_id, email);
  SET LOCAL ROLE authenticated;
  EXECUTE format('SELECT public.%I()', fn) INTO r;
  RESET ROLE; RETURN r;
END $$;
-- Runs one statement as the member and undoes it. Returns the number of rows
-- it changed, or -1 when it was refused with a permission error.
CREATE OR REPLACE FUNCTION pg_temp.probe(auth_id uuid, email text, stmt text) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE n integer;
BEGIN
  BEGIN
    PERFORM pg_temp.as_member(auth_id, email);
    SET LOCAL ROLE authenticated;
    EXECUTE stmt;
    GET DIAGNOSTICS n = ROW_COUNT;
    RESET ROLE;
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'probe:' || n;
  EXCEPTION
    WHEN insufficient_privilege THEN RESET ROLE; RETURN -1;
    WHEN raise_exception THEN
      RESET ROLE;
      IF SQLERRM LIKE 'probe:%' THEN RETURN substr(SQLERRM, 7)::integer; END IF;
      RAISE;
  END;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.expect(label text, got integer, want integer) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF got IS DISTINCT FROM want THEN RAISE EXCEPTION 'FAIL: % (got %, expected %)', label, got, want; END IF;
END $$;

BEGIN;
DO $$
DECLARE
  ana uuid := 'a0000000-0000-4000-8000-00000000000a'; ana_c uuid := 'a1000000-0000-4000-8000-00000000000a';
  bob uuid := 'b0000000-0000-4000-8000-00000000000b'; bob_c uuid := 'b1000000-0000-4000-8000-00000000000b';
  cy  uuid := 'c0000000-0000-4000-8000-00000000000c'; cy_c  uuid := 'c1000000-0000-4000-8000-00000000000c';
  lee uuid := '10000000-0000-4000-8000-0000000000aa'; lee_legacy uuid := '11000000-0000-4000-8000-0000000000aa';
  una uuid := '20000000-0000-4000-8000-0000000000bb';
  dup uuid := '30000000-0000-4000-8000-0000000000cc'; dup_c uuid := '31000000-0000-4000-8000-0000000000cc';
  kim uuid := '40000000-0000-4000-8000-0000000000dd'; kim_legacy uuid := '41000000-0000-4000-8000-0000000000dd';
  twin uuid := '50000000-0000-4000-8000-0000000000ee'; twin_old uuid := '58000000-0000-4000-8000-0000000000ee';
  tie uuid := '60000000-0000-4000-8000-0000000000ff'; tie_a uuid := '61000000-0000-4000-8000-0000000000ff';
  max uuid := '70000000-0000-4000-8000-000000000011';
  rec record;
BEGIN
  -- 1. Identity resolution.
  IF pg_temp.resolved(bob, 'bob@example.test') IS DISTINCT FROM bob_c THEN RAISE EXCEPTION 'FAIL: Bob is not resolved to his own profile'; END IF;
  IF pg_temp.resolved(ana, 'ana@example.test') IS DISTINCT FROM ana_c THEN RAISE EXCEPTION 'FAIL: Ana is not resolved to her own profile'; END IF;
  IF pg_temp.resolved(lee, 'lee@example.test') IS DISTINCT FROM lee_legacy THEN RAISE EXCEPTION 'FAIL: legacy account lost its legacy profile'; END IF;
  IF pg_temp.resolved(una, 'una@example.test') IS NOT NULL THEN RAISE EXCEPTION 'FAIL: unconfirmed email resolves to a legacy profile'; END IF;
  IF pg_temp.resolved(dup, 'dup@example.test') IS DISTINCT FROM dup_c THEN RAISE EXCEPTION 'FAIL: own profile does not win over a legacy row'; END IF;
  IF pg_temp.resolved(NULL, NULL) IS NOT NULL THEN RAISE EXCEPTION 'FAIL: signed-out caller resolves to a profile'; END IF;
  IF pg_temp.resolved(NULL, 'lee@example.test') IS NOT NULL THEN RAISE EXCEPTION 'FAIL: an email without an account resolves to a profile'; END IF;
  IF pg_temp.resolved(bob, 'lee@example.test') IS DISTINCT FROM bob_c THEN RAISE EXCEPTION 'FAIL: a token email overrides the account'; END IF;
  IF pg_temp.resolved(max, 'lee@example.test') IS NOT NULL THEN RAISE EXCEPTION 'FAIL: a token email that is not the account''s own resolves a legacy row'; END IF;

  -- 2. Case-insensitive, space-insensitive legacy match (as claiming does).
  IF pg_temp.resolved(kim, 'kim@example.test') IS DISTINCT FROM kim_legacy THEN RAISE EXCEPTION 'FAIL: legacy email differing only in case/spaces does not resolve'; END IF;
  IF pg_temp.resolved(kim, 'KIM@Example.test') IS DISTINCT FROM kim_legacy THEN RAISE EXCEPTION 'FAIL: token email in another case does not resolve'; END IF;

  -- 3. Deterministic choice: oldest legacy row, then smallest id; stable.
  IF pg_temp.resolved(twin, 'twin@example.test') IS DISTINCT FROM twin_old THEN RAISE EXCEPTION 'FAIL: the oldest legacy row is not chosen'; END IF;
  IF pg_temp.resolved(tie, 'tie@example.test') IS DISTINCT FROM tie_a THEN RAISE EXCEPTION 'FAIL: equal-age legacy rows are not ordered by id'; END IF;
  FOR i IN 1..5 LOOP
    IF pg_temp.resolved(twin, 'twin@example.test') IS DISTINCT FROM twin_old THEN RAISE EXCEPTION 'FAIL: resolution is not stable'; END IF;
  END LOOP;
  -- An account can never have two profiles of its own (community.user_id is unique).
  BEGIN
    INSERT INTO public.community (id, user_id, name, email) VALUES (gen_random_uuid(), bob, 'Bob 2', 'bob2@example.test');
    RAISE EXCEPTION 'FAIL: a second own profile was accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;

  -- 4. Agreement with the account-id resolvers for every account with a profile.
  FOR rec IN SELECT c.user_id, u.email FROM public.community c JOIN auth.users u ON u.id = c.user_id LOOP
    IF pg_temp.resolved(rec.user_id, rec.email) IS DISTINCT FROM pg_temp.resolved(rec.user_id, rec.email, 'authz_current_member_id')
       OR pg_temp.resolved(rec.user_id, rec.email) IS DISTINCT FROM pg_temp.resolved(rec.user_id, rec.email, 'current_community_id') THEN
      RAISE EXCEPTION 'FAIL: resolvers disagree for account %', rec.user_id;
    END IF;
  END LOOP;

  -- 5. A legacy row claimed by another account no longer resolves by email.
  UPDATE public.community SET user_id = max WHERE id = lee_legacy;
  IF pg_temp.resolved(lee, 'lee@example.test') IS NOT NULL THEN RAISE EXCEPTION 'FAIL: a claimed legacy row still resolves for the email account'; END IF;
  IF pg_temp.resolved(max, 'max@example.test') IS DISTINCT FROM lee_legacy THEN RAISE EXCEPTION 'FAIL: the claiming account does not resolve to the claimed row'; END IF;
  UPDATE public.community SET user_id = NULL WHERE id = lee_legacy;
END $$;

-- 6. Projects (3 of the 8 rules) and connections (5 of the 8 rules), first as
-- deployed (with the connection trigger), then with the trigger disabled so
-- the five connection rules are tested on their own.
CREATE OR REPLACE FUNCTION pg_temp.check_rules(with_trigger boolean) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  ana uuid := 'a0000000-0000-4000-8000-00000000000a'; ana_c uuid := 'a1000000-0000-4000-8000-00000000000a';
  bob uuid := 'b0000000-0000-4000-8000-00000000000b'; bob_c uuid := 'b1000000-0000-4000-8000-00000000000b';
  cy  uuid := 'c0000000-0000-4000-8000-00000000000c'; cy_c  uuid := 'c1000000-0000-4000-8000-00000000000c';
  lee uuid := '10000000-0000-4000-8000-0000000000aa'; lee_legacy uuid := '11000000-0000-4000-8000-0000000000aa';
  una uuid := '20000000-0000-4000-8000-0000000000bb';
  dup uuid := '30000000-0000-4000-8000-0000000000cc'; dup_c uuid := '31000000-0000-4000-8000-0000000000cc';
  kim uuid := '40000000-0000-4000-8000-0000000000dd'; kim_legacy uuid := '41000000-0000-4000-8000-0000000000dd';
  t text := CASE WHEN with_trigger THEN ' (as deployed)' ELSE ' (rules alone)' END;
  ana_cy text := '''ac000000-0000-4000-8000-0000000000ac''';  -- Ana -> Cy, pending
  cy_ana text := '''ca000000-0000-4000-8000-0000000000ca''';  -- Cy -> Ana, pending
  ana_bob text := '''ab000000-0000-4000-8000-0000000000ab'''; -- Ana -> Bob, pending
BEGIN
  -- Projects: "Users can create projects", "Creators can update/delete their projects".
  PERFORM pg_temp.expect('Bob changes Ana''s project' || t, pg_temp.probe(bob, 'bob@example.test', 'UPDATE public.projects SET title = title || ''.'' WHERE id = ''a2000000-0000-4000-8000-00000000000a'''), 0);
  PERFORM pg_temp.expect('Bob deletes Ana''s project' || t, pg_temp.probe(bob, 'bob@example.test', 'DELETE FROM public.projects WHERE id = ''a2000000-0000-4000-8000-00000000000a'''), 0);
  PERFORM pg_temp.expect('Bob creates a project as Ana' || t, pg_temp.probe(bob, 'bob@example.test', format('INSERT INTO public.projects (id, title, creator_id) VALUES (gen_random_uuid(), ''x'', %L)', ana_c)), -1);
  PERFORM pg_temp.expect('Bob changes his own project' || t, pg_temp.probe(bob, 'bob@example.test', 'UPDATE public.projects SET title = title || ''.'' WHERE id = ''b2000000-0000-4000-8000-00000000000b'''), 1);
  PERFORM pg_temp.expect('Bob deletes his own project' || t, pg_temp.probe(bob, 'bob@example.test', 'DELETE FROM public.projects WHERE id = ''b2000000-0000-4000-8000-00000000000b'''), 1);
  PERFORM pg_temp.expect('Bob creates his own project' || t, pg_temp.probe(bob, 'bob@example.test', format('INSERT INTO public.projects (id, title, creator_id) VALUES (gen_random_uuid(), ''x'', %L)', bob_c)), 1);
  PERFORM pg_temp.expect('Ana changes her own project' || t, pg_temp.probe(ana, 'ana@example.test', 'UPDATE public.projects SET title = title || ''.'' WHERE id = ''a2000000-0000-4000-8000-00000000000a'''), 1);
  PERFORM pg_temp.expect('Dup changes own project' || t, pg_temp.probe(dup, 'dup@example.test', 'UPDATE public.projects SET title = title || ''.'' WHERE id = ''32000000-0000-4000-8000-0000000000cc'''), 1);
  PERFORM pg_temp.expect('legacy account changes its legacy project' || t, pg_temp.probe(lee, 'lee@example.test', 'UPDATE public.projects SET title = title || ''.'' WHERE id = ''12000000-0000-4000-8000-0000000000aa'''), 1);
  PERFORM pg_temp.expect('legacy account creates as its legacy profile' || t, pg_temp.probe(lee, 'lee@example.test', format('INSERT INTO public.projects (id, title, creator_id) VALUES (gen_random_uuid(), ''x'', %L)', lee_legacy)), 1);
  PERFORM pg_temp.expect('unconfirmed account changes a legacy project' || t, pg_temp.probe(una, 'una@example.test', 'UPDATE public.projects SET title = title || ''.'' WHERE id = ''22000000-0000-4000-8000-0000000000bb'''), 0);
  PERFORM pg_temp.expect('legacy account changes Bob''s project' || t, pg_temp.probe(lee, 'lee@example.test', 'UPDATE public.projects SET title = title || ''.'' WHERE id = ''b2000000-0000-4000-8000-00000000000b'''), 0);

  -- Connections, someone else's: Bob is on neither Ana<->Cy request.
  --   "Users can create connection requests" (insert as someone else)
  PERFORM pg_temp.expect('Bob sends a request as Ana' || t, pg_temp.probe(bob, 'bob@example.test', format('INSERT INTO public.connections (from_user_id, to_user_id) VALUES (%L, %L)', ana_c, cy_c)), -1);
  --   "Connections: sender can cancel pending", "Users can cancel sent connection requests", "Users can cancel sent requests"
  PERFORM pg_temp.expect('Bob cancels Ana''s request to Cy' || t, coalesce(nullif(pg_temp.probe(bob, 'bob@example.test', 'UPDATE public.connections SET status = ''canceled'' WHERE id = ' || ana_cy), -1), 0), 0);
  PERFORM pg_temp.expect('Bob edits Ana''s request to Cy' || t, coalesce(nullif(pg_temp.probe(bob, 'bob@example.test', 'UPDATE public.connections SET context_reason = ''x'' WHERE id = ' || ana_cy), -1), 0), 0);
  --   "Connections: receiver can update" (accept a request sent to someone else)
  PERFORM pg_temp.expect('Bob accepts Cy''s request to Ana' || t, coalesce(nullif(pg_temp.probe(bob, 'bob@example.test', 'UPDATE public.connections SET status = ''accepted'' WHERE id = ' || cy_ana), -1), 0), 0);
  --   An UPDATE with no WHERE clause is not limited by the SELECT rule, so it
  --   reaches every row the four update rules let through: only Bob's own
  --   connection (Ana -> Bob), never Ana <-> Cy.
  PERFORM pg_temp.expect('Bob''s unfiltered update reaches only his own connection' || t, pg_temp.probe(bob, 'bob@example.test', 'UPDATE public.connections SET context_reason = ''x'''), 1);

  -- Connections, one's own, through the same five rules.
  PERFORM pg_temp.expect('Ana sends a request as herself' || t, pg_temp.probe(ana, 'ana@example.test', format('INSERT INTO public.connections (from_user_id, to_user_id) VALUES (%L, %L)', ana_c, dup_c)), 1);
  PERFORM pg_temp.expect('Bob sends a request as himself' || t, pg_temp.probe(bob, 'bob@example.test', format('INSERT INTO public.connections (from_user_id, to_user_id) VALUES (%L, %L)', bob_c, cy_c)), 1);
  PERFORM pg_temp.expect('Ana cancels her own request' || t, pg_temp.probe(ana, 'ana@example.test', 'UPDATE public.connections SET status = ''canceled'' WHERE id = ' || ana_cy), 1);
  PERFORM pg_temp.expect('Ana accepts a request sent to her' || t, pg_temp.probe(ana, 'ana@example.test', 'UPDATE public.connections SET status = ''accepted'' WHERE id = ' || cy_ana), 1);
  PERFORM pg_temp.expect('Bob accepts the request Ana sent him' || t, pg_temp.probe(bob, 'bob@example.test', 'UPDATE public.connections SET status = ''accepted'' WHERE id = ' || ana_bob), 1);
  PERFORM pg_temp.expect('Cy cancels her own request' || t, pg_temp.probe(cy, 'cy@example.test', 'UPDATE public.connections SET status = ''canceled'' WHERE id = ' || cy_ana), 1);
END $$;

DO $$ BEGIN PERFORM pg_temp.check_rules(true); END $$;
ALTER TABLE public.connections DISABLE TRIGGER enforce_connection_authorization;
DO $$ BEGIN PERFORM pg_temp.check_rules(false); END $$;
ALTER TABLE public.connections ENABLE TRIGGER enforce_connection_authorization;

-- 7. A member can still edit their own profile email; it no longer matters.
DO $$
DECLARE
  bob uuid := 'b0000000-0000-4000-8000-00000000000b'; bob_c uuid := 'b1000000-0000-4000-8000-00000000000b';
  lee uuid := '10000000-0000-4000-8000-0000000000aa'; lee_legacy uuid := '11000000-0000-4000-8000-0000000000aa';
BEGIN
  PERFORM pg_temp.as_member(bob, 'bob@example.test');
  SET LOCAL ROLE authenticated;
  UPDATE public.community SET email = 'LEE@example.test' WHERE user_id = auth.uid();
  RESET ROLE;
  IF pg_temp.resolved(lee, 'lee@example.test') IS DISTINCT FROM lee_legacy THEN RAISE EXCEPTION 'FAIL: an edited claimed email captures a legacy account'; END IF;
  IF pg_temp.resolved(bob, 'bob@example.test') IS DISTINCT FROM bob_c THEN RAISE EXCEPTION 'FAIL: editing one''s own email changes one''s identity'; END IF;
  PERFORM pg_temp.expect('legacy account changes Bob''s project after Bob''s email edit', pg_temp.probe(lee, 'lee@example.test', 'UPDATE public.projects SET title = title || ''.'' WHERE id = ''b2000000-0000-4000-8000-00000000000b'''), 0);
  PERFORM pg_temp.expect('legacy account cancels Bob''s request after Bob''s email edit', coalesce(nullif(pg_temp.probe(lee, 'lee@example.test', 'UPDATE public.connections SET status = ''canceled'' WHERE from_user_id = ''b1000000-0000-4000-8000-00000000000b'''), -1), 0), 0);
END $$;
ROLLBACK;
