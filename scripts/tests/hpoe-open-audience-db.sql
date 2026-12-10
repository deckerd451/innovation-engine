-- HPOE open audience (20261210b), against PostgreSQL (disposable local
-- database). Run by run-db-tests.sh after the seed and the migration. Must
-- FAIL before the migration. Everything rolls back.
\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
BEGIN;
CREATE OR REPLACE FUNCTION pg_temp.eq(p_actual anyelement, p_expected anyelement, p_label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN RAISE EXCEPTION 'FAILED: % (expected %, got %)', p_label, p_expected, p_actual; END IF;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.audience() RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(right(user_id::text, 1) || ':' || (to_jsonb(a)->>'added_by'), ',' ORDER BY user_id) FROM public.hpoe_audience a $$;

-- 1. The pilot row is kept as the operator's; every account with a profile is added.
SELECT pg_temp.eq(pg_temp.audience(), '1:operator,2:open_release,3:open_release,4:open_release',
  'pilot kept as operator; accounts with a profile added; no profile, no row');

-- 2. A new profile, and a claimed one, add their account.
INSERT INTO public.community (id, user_id, name) VALUES ('10000000-0000-4000-8000-000000000008', '00000000-0000-4000-8000-000000000008', 'New 8');
UPDATE public.community SET user_id = '00000000-0000-4000-8000-000000000007' WHERE id = '10000000-0000-4000-8000-000000000005';
SELECT pg_temp.eq(pg_temp.audience(), '1:operator,2:open_release,3:open_release,4:open_release,7:open_release,8:open_release',
  'new and claimed profiles join the audience');
-- A profile pointing at no account adds nothing.
INSERT INTO public.community (id, user_id, name) VALUES ('10000000-0000-4000-8000-000000000099', NULL, 'No account');
SELECT pg_temp.eq((SELECT count(*) FROM public.hpoe_audience), 6::bigint, 'no account, no row');

-- 3. Removal sticks: ordinary edits, even ones that rewrite user_id to itself, don't re-add.
DELETE FROM public.hpoe_audience WHERE user_id = '00000000-0000-4000-8000-000000000002';
UPDATE public.community SET name = 'Renamed 2', user_id = user_id WHERE id = '10000000-0000-4000-8000-000000000002';
SELECT pg_temp.eq((SELECT count(*) FROM public.hpoe_audience WHERE user_id = '00000000-0000-4000-8000-000000000002'), 0::bigint,
  'a removed member stays removed after a profile edit');

-- 4. A member who was outside the pilot can now opt in themselves, and nobody is opted in for them.
SELECT pg_temp.eq((SELECT count(*) FROM public.hpoe_opt_in), 0::bigint, 'no one is opted in by the release');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000003', true);
INSERT INTO public.hpoe_opt_in VALUES (auth.uid());
RESET ROLE;
SELECT pg_temp.eq((SELECT count(*) FROM public.hpoe_opt_in WHERE user_id = '00000000-0000-4000-8000-000000000003'), 1::bigint,
  'a newly included member can opt in');
-- A removed member still cannot.
DO $$ BEGIN
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);
  INSERT INTO public.hpoe_opt_in VALUES (auth.uid());
  RESET ROLE;
  RAISE EXCEPTION 'FAILED: a removed member could opt in';
EXCEPTION WHEN insufficient_privilege THEN RESET ROLE;
END $$;

-- 5. Members can't call the trigger function or write the audience.
SELECT pg_temp.eq(has_function_privilege('authenticated', 'public.hpoe_audience_add_member()', 'EXECUTE'), false, 'members cannot run the trigger function');
SELECT pg_temp.eq(has_function_privilege('anon', 'public.hpoe_audience_add_member()', 'EXECUTE'), false, 'visitors cannot run the trigger function');
SELECT pg_temp.eq(has_table_privilege('authenticated', 'public.hpoe_audience', 'INSERT'), false, 'members cannot add themselves to the audience');

ROLLBACK;
\o
\echo hpoe-open-audience-db: ok
