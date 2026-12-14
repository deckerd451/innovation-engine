-- DISPOSABLE LOCAL DATABASE ONLY. Clubhouse presence registry
-- (20261215_clubhouse_presence_registry.sql) against
-- fixtures/clubhouse-presence-bootstrap.sql. Run by run-db-tests.sh.
-- Each statement runs on its own; t.as() switches the caller exactly as
-- PostgREST does (role + request.jwt.claim.sub). Any failed check raises.
\set ON_ERROR_STOP 1
SET client_min_messages = warning;

CREATE SCHEMA t;
GRANT USAGE ON SCHEMA t TO anon, authenticated, service_role;
-- Act as synthetic member n (0 = signed-in token with no member, -1 = anon visitor, NULL = back to postgres).
CREATE FUNCTION t.as(n int) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF n IS NULL THEN
    PERFORM set_config('role', 'none', false);
    PERFORM set_config('request.jwt.claim.sub', '', false);
  ELSIF n < 0 THEN
    PERFORM set_config('request.jwt.claim.sub', '', false);
    PERFORM set_config('role', 'anon', false);
  ELSE
    PERFORM set_config('request.jwt.claim.sub',
      CASE WHEN n = 0 THEN '10000000-0000-4000-8000-0000000000ff' ELSE format('10000000-0000-4000-8000-%s', lpad(n::text, 12, '0')) END, false);
    PERFORM set_config('role', 'authenticated', false);
  END IF;
END $$;
GRANT EXECUTE ON FUNCTION t.as(int) TO anon, authenticated, service_role;
CREATE FUNCTION t.ok(cond boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF cond IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: %', label; END IF; END $$;
CREATE FUNCTION t.err(sql text, state text, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = state THEN RETURN; END IF;
    RAISE EXCEPTION 'FAIL: % (expected %, got % %)', label, state, SQLSTATE, SQLERRM;
  END;
  RAISE EXCEPTION 'FAIL: % (no error, expected %)', label, state;
END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA t TO anon, authenticated, service_role;
CREATE FUNCTION t.s(n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT format('5e000000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
CREATE FUNCTION t.people(j jsonb) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(string_agg((e->>0) || '@' || (e->>1) || CASE WHEN o = 1 THEN '*' ELSE '' END, ','
                     ORDER BY o = 1 DESC, (e->>0) COLLATE "C"), '')
  FROM jsonb_array_elements(j->'people') WITH ORDINALITY AS a(e, o) $$;
CREATE TABLE t.r (k text PRIMARY KEY, v jsonb);
GRANT ALL ON t.r TO anon, authenticated, service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA t TO anon, authenticated, service_role;

-- 1. Shape: unlogged, no history columns, no triggers, no publication, locked down.
SELECT t.ok((SELECT relpersistence = 'u' FROM pg_class WHERE oid = 'private.clubhouse_presence'::regclass), 'table is unlogged');
SELECT t.ok((SELECT array_agg(attname::text ORDER BY attnum) FROM pg_attribute
             WHERE attrelid = 'private.clubhouse_presence'::regclass AND attnum > 0 AND NOT attisdropped)
            = ARRAY['session_id','community_id','room','seen_at','expires_at'], 'only current-state columns, no names');
SELECT t.ok(NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'private.clubhouse_presence'::regclass AND NOT tgisinternal), 'no triggers');
SELECT t.ok(NOT EXISTS (SELECT 1 FROM pg_publication_rel WHERE prrelid = 'private.clubhouse_presence'::regclass), 'in no publication');
SELECT t.ok((SELECT relrowsecurity FROM pg_class WHERE oid = 'private.clubhouse_presence'::regclass), 'RLS on');
SELECT t.ok(NOT has_table_privilege(r, 'private.clubhouse_presence', p), format('%s has no %s', r, p))
FROM unnest(ARRAY['anon','authenticated']) r, unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE']) p;
SELECT t.ok(has_function_privilege('authenticated', p.oid, 'EXECUTE')
            = (p.oid IN ('public.clubhouse_presence_sync(uuid,text,text)'::regprocedure, 'public.clubhouse_presence_leave(uuid)'::regprocedure)),
            'authenticated executes only sync and leave: ' || p.oid::regprocedure)
FROM pg_proc p WHERE p.proname LIKE 'clubhouse_presence%';
SELECT t.ok(NOT has_function_privilege('anon', p.oid, 'EXECUTE'), 'anon executes nothing: ' || p.oid::regprocedure)
FROM pg_proc p WHERE p.proname LIKE 'clubhouse_presence%';
SELECT t.ok(p.prosecdef AND p.proconfig = ARRAY['search_path=""'], 'definer with empty search_path: ' || p.oid::regprocedure)
FROM pg_proc p WHERE p.proname LIKE 'clubhouse_presence%';
-- Invisible members can't read anything: no other callable function touches the table.
SELECT t.ok(NOT EXISTS (
  SELECT 1 FROM pg_proc p WHERE p.prosrc ILIKE '%clubhouse_presence%'
    AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
    AND p.proname NOT IN ('clubhouse_presence_sync', 'clubhouse_presence_leave')), 'no other readable path');

-- 2. Who may appear.
SELECT t.as(-1);
SELECT t.err($$SELECT public.clubhouse_presence_sync(t.s(1), 'lounge')$$, '42501', 'visitor cannot sync');
SELECT t.err($$SELECT public.clubhouse_presence_leave()$$, '42501', 'visitor cannot leave');
SELECT t.err($$SELECT * FROM private.clubhouse_presence$$, '42501', 'visitor cannot read the table');
SELECT t.as(0);
SELECT t.err($$SELECT public.clubhouse_presence_sync(t.s(1), 'lounge')$$, '42501', 'account without a member profile');
SELECT t.err($$SELECT * FROM private.clubhouse_presence$$, '42501', 'member cannot read the table');
SELECT t.err($$INSERT INTO private.clubhouse_presence VALUES (gen_random_uuid(), 'c0000000-0000-4000-8000-000000000002', 'lounge', now(), now() + interval '1 hour')$$, '42501', 'member cannot write the table');
SELECT t.err($$SELECT private.clubhouse_presence_cleanup()$$, '42501', 'member cannot run cleanup');
SELECT t.as(3);
SELECT t.err($$SELECT public.clubhouse_presence_sync(t.s(3), 'lounge')$$, '42501', 'disabled member');
SELECT t.as(4);
INSERT INTO t.r SELECT 'hidden', public.clubhouse_presence_sync(t.s(4), 'lounge');
SELECT t.as(5);
INSERT INTO t.r SELECT 'incomplete', public.clubhouse_presence_sync(t.s(5), 'lounge');
SELECT t.as(6);
INSERT INTO t.r SELECT 'blank', public.clubhouse_presence_sync(t.s(6), 'lounge');
SELECT t.as(NULL);
SELECT t.ok((SELECT v->>'reason' FROM t.r WHERE k = 'hidden') = 'profile_hidden', 'hidden profile cannot appear');
SELECT t.ok((SELECT v->>'reason' FROM t.r WHERE k = 'incomplete') = 'profile_incomplete', 'incomplete profile cannot appear');
SELECT t.ok((SELECT v->>'reason' FROM t.r WHERE k = 'blank') = 'profile_incomplete', 'whitespace-only name cannot appear');
SELECT t.ok((SELECT count(*) FROM private.clubhouse_presence) = 0, 'no rows from ineligible callers');
SELECT t.ok(NOT (SELECT v ? 'people' FROM t.r WHERE k = 'hidden'), 'ineligible callers see no one');

-- 3. Input validation and impersonation.
SELECT t.as(1);
SELECT t.err($$SELECT public.clubhouse_presence_sync(t.s(1), 'kitchen')$$, '22023', 'unknown room');
SELECT t.err($$SELECT public.clubhouse_presence_sync(NULL, 'lounge')$$, '22023', 'missing session');
SELECT t.err($$SELECT public.clubhouse_presence_sync(t.s(1), NULL)$$, '22023', 'missing room');
SELECT t.err($$SELECT public.clubhouse_presence_sync(t.s(1), 'lounge', '<script>')$$, '22023', 'malformed tag');
SELECT t.err($$SELECT public.clubhouse_presence_sync(t.s(1), 'lounge', 'x', 'Mallory')$$, '42883', 'no name parameter exists');
INSERT INTO t.r SELECT 'a1', public.clubhouse_presence_sync(t.s(1), 'lounge');
SELECT t.as(NULL);
SELECT t.ok(t.people(v) = 'Ada Test@lounge*', 'opt-in: Ada sees herself ' || t.people(v)) FROM t.r WHERE k = 'a1';
SELECT t.ok((v->>'ok')::boolean AND (v->>'visible')::boolean AND v->>'tag' ~ '^[0-9a-f]{32}$', 'sync result shape') FROM t.r WHERE k = 'a1';
SELECT t.as(2);
SELECT t.err($$SELECT public.clubhouse_presence_sync(t.s(1), 'roof')$$, '22023', 'Ben cannot use Ada''s session id');
SELECT public.clubhouse_presence_leave(t.s(1));  -- Ben "leaving" Ada's tab
SELECT t.as(NULL);
SELECT t.ok((SELECT room FROM private.clubhouse_presence WHERE session_id = t.s(1)) = 'lounge', 'Ada''s tab untouched by Ben');
SELECT t.ok((SELECT community_id FROM private.clubhouse_presence WHERE session_id = t.s(1)) = 'c0000000-0000-4000-8000-000000000001', 'row owned by Ada');

-- 4. Two members; the response is one request; tags.
SELECT t.as(2);
INSERT INTO t.r SELECT 'b1', public.clubhouse_presence_sync(t.s(2), 'workshop');
SELECT t.as(8);
INSERT INTO t.r SELECT 'g1', public.clubhouse_presence_sync(t.s(8), 'roof');
SELECT t.as(1);
INSERT INTO t.r SELECT 'a2', public.clubhouse_presence_sync(t.s(1), 'lounge');
INSERT INTO t.r SELECT 'a3', public.clubhouse_presence_sync(t.s(1), 'lounge', (SELECT v->>'tag' FROM t.r WHERE k = 'a2'));
SELECT t.as(NULL);
SELECT t.ok(t.people(v) = 'Ada Test@lounge*,<b>Gus</b>@roof,Ben Test@workshop', 'Ada sees everyone visible: ' || t.people(v)) FROM t.r WHERE k = 'a2';
SELECT t.ok((v->>'unchanged')::boolean AND NOT v ? 'people', 'unchanged tag returns no list') FROM t.r WHERE k = 'a3';
SELECT t.ok((SELECT v->'people' @> '[["<b>Gus</b>", "roof"]]' FROM t.r WHERE k = 'a2'), 'names are returned as stored data, unaltered');
SELECT t.ok((SELECT v->'people'->0->>0 FROM t.r WHERE k = 'a2') = 'Ada Test', 'the caller is listed first');
SELECT t.ok((SELECT bool_and(jsonb_typeof(e) = 'array' AND jsonb_array_length(e) = 2) FROM t.r, jsonb_array_elements(v->'people') e WHERE k = 'a2'), 'entries are [name, room] pairs');
SELECT t.as(2);
INSERT INTO t.r SELECT 'b2', public.clubhouse_presence_sync(t.s(2), 'sandbox', (SELECT v->>'tag' FROM t.r WHERE k = 'b1'));
SELECT t.as(1);
INSERT INTO t.r SELECT 'a4', public.clubhouse_presence_sync(t.s(1), 'lounge', (SELECT v->>'tag' FROM t.r WHERE k = 'a2'));
SELECT t.as(NULL);
SELECT t.ok(t.people(v) = 'Ben Test@sandbox*,<b>Gus</b>@roof,Ada Test@lounge', 'room change is immediate: ' || t.people(v)) FROM t.r WHERE k = 'b2';
SELECT t.ok(v ? 'people' AND t.people(v) LIKE '%Ben Test@sandbox%', 'a stale tag gets the new list') FROM t.r WHERE k = 'a4';

-- 5. Writes are skipped while the lease has >= 60 s left; renewed after.
UPDATE private.clubhouse_presence SET seen_at = now() - interval '20 seconds', expires_at = now() + interval '70 seconds' WHERE session_id = t.s(1);
INSERT INTO t.r SELECT 'seen_before', to_jsonb(seen_at) FROM private.clubhouse_presence WHERE session_id = t.s(1);
SELECT t.as(1);
SELECT public.clubhouse_presence_sync(t.s(1), 'lounge');
SELECT t.as(NULL);
SELECT t.ok((SELECT to_jsonb(seen_at) FROM private.clubhouse_presence WHERE session_id = t.s(1)) = (SELECT v FROM t.r WHERE k = 'seen_before'), 'no write within 30 s');
UPDATE private.clubhouse_presence SET seen_at = now() - interval '31 seconds', expires_at = now() + interval '59 seconds' WHERE session_id = t.s(1);
SELECT t.as(1);
SELECT public.clubhouse_presence_sync(t.s(1), 'lounge');
SELECT t.as(NULL);
SELECT t.ok((SELECT expires_at > now() + interval '89 seconds' AND seen_at > now() - interval '1 second' FROM private.clubhouse_presence WHERE session_id = t.s(1)), 'lease renewed to 90 s after 30 s');
SELECT t.ok((SELECT max(expires_at - seen_at) FROM private.clubhouse_presence) <= interval '90 seconds', 'no lease longer than 90 s');

-- 6. Multiple tabs: one entry per member, their most recent tab; five tabs at most.
SELECT t.as(1);
SELECT public.clubhouse_presence_sync(t.s(11), 'cellar');
SELECT t.as(NULL);
UPDATE private.clubhouse_presence SET seen_at = now() - interval '5 seconds' WHERE session_id = t.s(1);
SELECT t.as(2);
INSERT INTO t.r SELECT 'b3', public.clubhouse_presence_sync(t.s(2), 'sandbox');
SELECT t.as(1);
SELECT public.clubhouse_presence_sync(t.s(12), 'porch');
SELECT public.clubhouse_presence_sync(t.s(13), 'porch');
SELECT public.clubhouse_presence_sync(t.s(14), 'porch');
INSERT INTO t.r SELECT 'a_sixth', public.clubhouse_presence_sync(t.s(15), 'porch');
SELECT t.as(NULL);
SELECT t.ok(t.people(v) = 'Ben Test@sandbox*,<b>Gus</b>@roof,Ada Test@cellar', 'two tabs show once, newest room: ' || t.people(v)) FROM t.r WHERE k = 'b3';
SELECT t.ok((SELECT v->>'reason' FROM t.r WHERE k = 'a_sixth') = 'too_many_tabs', 'sixth tab refused');
SELECT t.ok((SELECT count(*) FROM private.clubhouse_presence WHERE community_id = 'c0000000-0000-4000-8000-000000000001') = 5, 'five tabs kept');
UPDATE private.clubhouse_presence SET expires_at = now() - interval '1 second' WHERE session_id = t.s(14);
SELECT t.as(1);
INSERT INTO t.r SELECT 'a_after_expiry', public.clubhouse_presence_sync(t.s(15), 'porch');
SELECT t.as(NULL);
SELECT t.ok((SELECT (v->>'ok')::boolean FROM t.r WHERE k = 'a_after_expiry'), 'an expired tab frees its slot');

-- 7. Expiry and cleanup-job failure: expired rows are never listed, never
--    counted and removed by the next sync even with no cleanup job.
UPDATE private.clubhouse_presence SET expires_at = now() - interval '1 second' WHERE community_id = 'c0000000-0000-4000-8000-000000000008';
SELECT t.as(2);
INSERT INTO t.r SELECT 'b_gus_expired', public.clubhouse_presence_sync(t.s(2), 'sandbox');
SELECT t.as(NULL);
SELECT t.ok(t.people(v) NOT LIKE '%Gus%', 'expired member not listed: ' || t.people(v)) FROM t.r WHERE k = 'b_gus_expired';
SELECT t.ok(NOT EXISTS (SELECT 1 FROM private.clubhouse_presence WHERE expires_at <= now()), 'sync removed expired rows');
INSERT INTO private.clubhouse_presence VALUES (t.s(99), 'c0000000-0000-4000-8000-000000000008', 'roof', now() - interval '3 minutes', now() - interval '90 seconds');
SELECT t.ok(private.clubhouse_presence_cleanup() = 1, 'cleanup removes exactly the expired row');
SELECT t.ok(private.clubhouse_presence_cleanup() = 0, 'cleanup is idempotent');
SELECT t.ok((SELECT count(*) FROM private.clubhouse_presence) = 6, 'cleanup keeps live rows');

-- 8. Disabled, hidden or deleted mid-session: gone for everyone on the next sync.
UPDATE public.community SET is_disabled = true WHERE id = 'c0000000-0000-4000-8000-000000000001';
SELECT t.as(2);
INSERT INTO t.r SELECT 'b_ada_disabled', public.clubhouse_presence_sync(t.s(2), 'sandbox');
SELECT t.as(1);
SELECT t.err($$SELECT public.clubhouse_presence_sync(t.s(1), 'lounge')$$, '42501', 'disabled member cannot sync');
SELECT public.clubhouse_presence_leave();
SELECT t.as(NULL);
SELECT t.ok(t.people(v) = 'Ben Test@sandbox*', 'disabled member disappears at once: ' || t.people(v)) FROM t.r WHERE k = 'b_ada_disabled';
SELECT t.ok(NOT EXISTS (SELECT 1 FROM private.clubhouse_presence WHERE community_id = 'c0000000-0000-4000-8000-000000000001'), 'disabled member can still leave');
UPDATE public.community SET is_disabled = false WHERE id = 'c0000000-0000-4000-8000-000000000001';
SELECT t.as(7);
SELECT public.clubhouse_presence_sync(t.s(7), 'lobby');
SELECT t.as(NULL);
UPDATE public.community SET is_hidden = true WHERE id = 'c0000000-0000-4000-8000-000000000007';
SELECT t.as(2);
INSERT INTO t.r SELECT 'b_flo_hidden', public.clubhouse_presence_sync(t.s(2), 'sandbox');
SELECT t.as(7);
INSERT INTO t.r SELECT 'flo_hidden', public.clubhouse_presence_sync(t.s(7), 'lobby');
SELECT t.as(NULL);
SELECT t.ok(t.people(v) NOT LIKE '%Flo%', 'hidden member disappears at once') FROM t.r WHERE k = 'b_flo_hidden';
SELECT t.ok((SELECT v->>'reason' FROM t.r WHERE k = 'flo_hidden') = 'profile_hidden'
            AND NOT EXISTS (SELECT 1 FROM private.clubhouse_presence WHERE community_id = 'c0000000-0000-4000-8000-000000000007'), 'hidden member''s rows removed');
UPDATE public.community SET is_hidden = false, name = 'Flo Renamed' WHERE id = 'c0000000-0000-4000-8000-000000000007';
SELECT t.as(7);
SELECT public.clubhouse_presence_sync(t.s(7), 'lobby');
SELECT t.as(2);
INSERT INTO t.r SELECT 'b_flo_renamed', public.clubhouse_presence_sync(t.s(2), 'sandbox');
SELECT t.as(NULL);
SELECT t.ok(t.people(v) LIKE '%Flo Renamed@lobby%', 'names are live from the profile') FROM t.r WHERE k = 'b_flo_renamed';
DELETE FROM public.community WHERE id = 'c0000000-0000-4000-8000-000000000007';
SELECT t.ok(NOT EXISTS (SELECT 1 FROM private.clubhouse_presence WHERE community_id = 'c0000000-0000-4000-8000-000000000007'), 'deleting a profile removes its presence');

-- 9. Sign-out and account switching on one browser.
SELECT t.as(1);
SELECT public.clubhouse_presence_sync(t.s(21), 'lounge');
SELECT public.clubhouse_presence_sync(t.s(22), 'roof');
SELECT t.as(2);
SELECT t.err($$SELECT public.clubhouse_presence_sync(t.s(21), 'lounge')$$, '22023', 'next account on the same browser cannot take over a live session id');
SELECT t.as(1);
SELECT public.clubhouse_presence_leave(t.s(21));
SELECT t.as(NULL);
SELECT t.ok(NOT EXISTS (SELECT 1 FROM private.clubhouse_presence WHERE session_id = t.s(21))
            AND EXISTS (SELECT 1 FROM private.clubhouse_presence WHERE session_id = t.s(22)), 'leave(session) removes only that tab');
SELECT t.as(0);
SELECT public.clubhouse_presence_leave();
SELECT t.as(NULL);
SELECT t.ok(EXISTS (SELECT 1 FROM private.clubhouse_presence WHERE session_id = t.s(22)), 'another account''s leave removes nothing of Ada''s');
SELECT t.as(1);
SELECT public.clubhouse_presence_leave();
SELECT t.as(NULL);
SELECT t.ok(NOT EXISTS (SELECT 1 FROM private.clubhouse_presence WHERE community_id = 'c0000000-0000-4000-8000-000000000001'), 'leave() at sign-out removes every tab');
SELECT t.ok(EXISTS (SELECT 1 FROM private.clubhouse_presence WHERE community_id = 'c0000000-0000-4000-8000-000000000002'), 'and nobody else''s');
-- After a sign-out without leave, the old row lapses; a reused id then works for the new account.
INSERT INTO private.clubhouse_presence VALUES (t.s(23), 'c0000000-0000-4000-8000-000000000001', 'lounge', now() - interval '91 seconds', now() - interval '1 second');
SELECT t.as(2);
INSERT INTO t.r SELECT 'b_reuse', public.clubhouse_presence_sync(t.s(23), 'lounge');
SELECT t.as(NULL);
SELECT t.ok((SELECT (v->>'ok')::boolean AND t.people(v) NOT LIKE '%Ada%' FROM t.r WHERE k = 'b_reuse'), 'lapsed session id is reusable and the old member is not shown');

-- 10. Whole-Clubhouse cap of 200 visible tabs.
TRUNCATE private.clubhouse_presence;
INSERT INTO public.community (id, user_id, name, onboarding_completed, profile_completed)
SELECT format('c1000000-0000-4000-8000-%s', lpad(i::text, 12, '0'))::uuid, format('11000000-0000-4000-8000-%s', lpad(i::text, 12, '0'))::uuid, 'Load ' || i, true, true
FROM generate_series(1, 200) i;
INSERT INTO private.clubhouse_presence
SELECT format('5f000000-0000-4000-8000-%s', lpad(i::text, 12, '0'))::uuid, format('c1000000-0000-4000-8000-%s', lpad(i::text, 12, '0'))::uuid, 'lobby', now(), now() + interval '90 seconds'
FROM generate_series(1, 200) i;
SELECT t.as(2);
INSERT INTO t.r SELECT 'full', public.clubhouse_presence_sync(t.s(2), 'lobby');
SELECT t.as(NULL);
SELECT t.ok((SELECT v->>'reason' FROM t.r WHERE k = 'full') = 'clubhouse_full', '201st tab refused');
INSERT INTO t.r SELECT 'size200', public.clubhouse_presence_sync(format('5f000000-0000-4000-8000-%s', lpad('1', 12, '0'))::uuid, 'lobby')
FROM (SELECT set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000001', false), set_config('role', 'authenticated', false)) x;
SELECT t.as(NULL);
SELECT t.ok(jsonb_array_length(v->'people') = 200, 'full list of 200') FROM t.r WHERE k = 'size200';
SELECT 'response bytes at 200 visible: ' || octet_length(v::text) FROM t.r WHERE k = 'size200';
DELETE FROM public.community WHERE id::text LIKE 'c1000000-%';
SELECT t.ok((SELECT count(*) FROM private.clubhouse_presence) = 0, 'cascade cleared load rows');

SELECT 'clubhouse presence checks passed';
