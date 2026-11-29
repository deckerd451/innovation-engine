-- Project and connection rules identify the signed-in member by account id
-- (20261129f). Disposable local database only; all rows roll back.
-- Must FAIL before the migration: a member whose sign-in email matches
-- another profile row (a legacy unclaimed profile, or a profile whose owner
-- set its email to that address) was treated as that row.
\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
BEGIN;

-- Rows affected by a statement, or -1 when it is refused outright.
CREATE OR REPLACE FUNCTION pg_temp.n(p_sql text) RETURNS int LANGUAGE plpgsql AS $$
DECLARE c int;
BEGIN
  BEGIN EXECUTE p_sql; GET DIAGNOSTICS c = ROW_COUNT;
  EXCEPTION WHEN insufficient_privilege THEN RETURN -1;
  END;
  RETURN c;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.expect(p_got int, p_want int, p_label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_got IS DISTINCT FROM p_want THEN RAISE EXCEPTION 'FAILED: % (got %, expected %)', p_label, p_got, p_want; END IF;
END $$;
-- Sign in as an account whose verified sign-in email is p_email.
CREATE OR REPLACE FUNCTION pg_temp.signin(p_user uuid, p_email text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM t.act(p_user);
  PERFORM set_config('request.jwt.claim.email', p_email, true);
END $$;

-- Ana: ordinary member. Ben: changed his profile email; an older unclaimed
-- profile still carries his sign-in address. Cy: changed his profile email;
-- Dee set her own profile email to Cy's sign-in address.
INSERT INTO public.community (id, user_id, name, email) VALUES
  ('20000000-0000-4000-8000-00000000000a', 'b0000000-0000-4000-8000-00000000000a', 'Ana', 'ana@example.test'),
  ('20000000-0000-4000-8000-00000000000b', 'b0000000-0000-4000-8000-00000000000b', 'Ben', 'ben.public@example.test'),
  ('20000000-0000-4000-8000-0000000000b0', NULL, 'Ben (legacy)', 'ben@example.test'),
  ('20000000-0000-4000-8000-00000000000c', 'b0000000-0000-4000-8000-00000000000c', 'Cy', 'cy.public@example.test'),
  ('20000000-0000-4000-8000-00000000000d', 'b0000000-0000-4000-8000-00000000000d', 'Dee', 'cy@example.test');
INSERT INTO public.projects (id, creator_id, title, description) VALUES
  ('30000000-0000-4000-8000-0000000000b0', '20000000-0000-4000-8000-0000000000b0', 'Legacy project', 'x'),
  ('30000000-0000-4000-8000-00000000000b', '20000000-0000-4000-8000-00000000000b', 'Ben project', 'x'),
  ('30000000-0000-4000-8000-00000000000d', '20000000-0000-4000-8000-00000000000d', 'Dee project', 'x');
INSERT INTO public.connections (id, from_user_id, to_user_id, status) VALUES
  ('40000000-0000-4000-8000-0000000000ad', '20000000-0000-4000-8000-00000000000a', '20000000-0000-4000-8000-00000000000d', 'pending'),
  ('40000000-0000-4000-8000-0000000000da', '20000000-0000-4000-8000-00000000000d', '20000000-0000-4000-8000-00000000000a', 'pending');

-- Ben is not treated as the unclaimed legacy profile.
SELECT pg_temp.signin('b0000000-0000-4000-8000-00000000000b', 'ben@example.test');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect(pg_temp.n($$UPDATE public.projects SET title = 'changed' WHERE id = '30000000-0000-4000-8000-0000000000b0'$$), 0, 'Ben edits the unclaimed legacy profile''s project');
SELECT pg_temp.expect(pg_temp.n($$DELETE FROM public.projects WHERE id = '30000000-0000-4000-8000-0000000000b0'$$), 0, 'Ben deletes the unclaimed legacy profile''s project');
SELECT pg_temp.expect(pg_temp.n($$INSERT INTO public.projects (creator_id, title, description) VALUES ('20000000-0000-4000-8000-0000000000b0', 'as legacy', 'x')$$), -1, 'Ben creates a project as the legacy profile');
-- ...and keeps every legitimate ability.
SELECT pg_temp.expect(pg_temp.n($$UPDATE public.projects SET title = 'Ben project v2' WHERE id = '30000000-0000-4000-8000-00000000000b'$$), 1, 'Ben edits his own project');
SELECT pg_temp.expect(pg_temp.n($$INSERT INTO public.projects (creator_id, title, description) VALUES ('20000000-0000-4000-8000-00000000000b', 'new', 'x')$$), 1, 'Ben creates a project as himself');
SELECT pg_temp.expect(pg_temp.n($$INSERT INTO public.connections (from_user_id, to_user_id, status) VALUES ('20000000-0000-4000-8000-00000000000b', '20000000-0000-4000-8000-00000000000a', 'pending')$$), 1, 'Ben sends a request as himself');
SELECT pg_temp.expect(pg_temp.n($$DELETE FROM public.projects WHERE id = '30000000-0000-4000-8000-00000000000b'$$), 1, 'Ben deletes his own project');
RESET ROLE;

-- Cy is not treated as Dee, whose profile email is Cy's sign-in address.
SELECT pg_temp.signin('b0000000-0000-4000-8000-00000000000c', 'cy@example.test');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect(greatest(pg_temp.n($$UPDATE public.connections SET status = 'accepted' WHERE id = '40000000-0000-4000-8000-0000000000ad'$$), 0), 0, 'Cy answers a request sent to Dee');
SELECT pg_temp.expect(greatest(pg_temp.n($$UPDATE public.connections SET status = 'canceled' WHERE id = '40000000-0000-4000-8000-0000000000da'$$), 0), 0, 'Cy cancels a request Dee sent');
SELECT pg_temp.expect(pg_temp.n($$UPDATE public.projects SET title = 'changed' WHERE id = '30000000-0000-4000-8000-00000000000d'$$), 0, 'Cy edits Dee''s project');
SELECT pg_temp.expect(pg_temp.n($$INSERT INTO public.connections (from_user_id, to_user_id, status) VALUES ('20000000-0000-4000-8000-00000000000d', '20000000-0000-4000-8000-00000000000b', 'pending')$$), -1, 'Cy sends a request as Dee');
RESET ROLE;

-- Dee, signed in as herself, still answers and cancels her own requests.
SELECT pg_temp.signin('b0000000-0000-4000-8000-00000000000d', 'dee@example.test');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect(pg_temp.n($$UPDATE public.connections SET status = 'canceled' WHERE id = '40000000-0000-4000-8000-0000000000da'$$), 1, 'Dee cancels her own pending request');
SELECT pg_temp.expect(pg_temp.n($$UPDATE public.projects SET title = 'Dee v2' WHERE id = '30000000-0000-4000-8000-00000000000d'$$), 1, 'Dee edits her own project');
RESET ROLE;

-- Legacy profiles keep working once claimed at sign-in (claim links user_id).
UPDATE public.community SET user_id = 'b0000000-0000-4000-8000-0000000000e0' WHERE id = '20000000-0000-4000-8000-0000000000b0';
SELECT pg_temp.signin('b0000000-0000-4000-8000-0000000000e0', 'ben@example.test');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect(pg_temp.n($$UPDATE public.projects SET title = 'Legacy v2' WHERE id = '30000000-0000-4000-8000-0000000000b0'$$), 1, 'the claimed legacy profile edits its project');
RESET ROLE;

-- No rule identifies members by email any more.
SELECT pg_temp.expect((SELECT count(*)::int FROM pg_policies WHERE schemaname = 'public'
  AND coalesce(qual, '') || coalesce(with_check, '') ~ 'get_community_id_from_auth'), 0, 'rules still using get_community_id_from_auth');

ROLLBACK;
\o
\echo 'member identity by account id: ok'
