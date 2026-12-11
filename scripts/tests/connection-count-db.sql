-- Connection counts (20261210d), against PostgreSQL (disposable local
-- database). Run by run-db-tests.sh after the production baseline and the
-- migration. Must FAIL before the migration. Everything rolls back.
\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
BEGIN;
CREATE OR REPLACE FUNCTION pg_temp.eq(p_actual anyelement, p_expected anyelement, p_label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN RAISE EXCEPTION 'FAILED: % (expected %, got %)', p_label, p_expected, p_actual; END IF;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.counts() RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(right(name, 1) || ':' || coalesce(connection_count::text, 'null'), ',' ORDER BY name) FROM public.community $$;

-- 1. The counts that had drifted are right; nothing else was touched (D has
--    no connections and keeps NULL).
SELECT pg_temp.eq(pg_temp.counts(), 'A:0,B:1,C:1,D:null', 'drifted counts recomputed, others left alone');

-- 2. A asks B; B accepts, as B. Both counts change, not only B's.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000a', true);
INSERT INTO public.connections (from_user_id, to_user_id, status)
  VALUES ('10000000-0000-4000-8000-00000000000a', '10000000-0000-4000-8000-00000000000b', 'pending');
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000b', true);
UPDATE public.connections SET status = 'accepted'
  WHERE from_user_id = '10000000-0000-4000-8000-00000000000a' AND to_user_id = '10000000-0000-4000-8000-00000000000b';
RESET ROLE;
SELECT pg_temp.eq(pg_temp.counts(), 'A:1,B:2,C:1,D:null', 'accepting updates the requester''s count too');

-- 3. C removes the connection with B, as C: both go down.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000c', true);
DELETE FROM public.connections WHERE from_user_id = '10000000-0000-4000-8000-00000000000c' AND to_user_id = '10000000-0000-4000-8000-00000000000b';
RESET ROLE;
SELECT pg_temp.eq(pg_temp.counts(), 'A:1,B:1,C:0,D:null', 'removing updates both');

-- 4. Members still can't write someone else's row directly, or call the function.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000a', true);
UPDATE public.community SET connection_count = 99, name = 'Hijacked' WHERE id = '10000000-0000-4000-8000-00000000000b';
RESET ROLE;
SELECT pg_temp.eq((SELECT name || ':' || connection_count FROM public.community WHERE id = '10000000-0000-4000-8000-00000000000b'), 'Member B:1', 'no direct write to another member''s row');
SELECT pg_temp.eq(has_function_privilege('authenticated', 'public.update_connection_count()', 'EXECUTE'), false, 'members cannot execute the function');
SELECT pg_temp.eq(has_function_privilege('anon', 'public.update_connection_count()', 'EXECUTE'), false, 'visitors cannot execute the function');

-- 5. It runs as its owner with an empty search_path.
SELECT pg_temp.eq((SELECT prosecdef FROM pg_proc WHERE oid = 'public.update_connection_count()'::regprocedure), true, 'security definer');
SELECT pg_temp.eq((SELECT proconfig::text FROM pg_proc WHERE oid = 'public.update_connection_count()'::regprocedure), '{"search_path=\"\""}', 'empty search_path');

ROLLBACK;
\o
\echo connection counts: ok
