-- Connection request notes against PostgreSQL (disposable local database).
-- Run by scripts/tests/run-authz-db.sh after the connection authorization
-- migrations and supabase/sql/migrations/20261207_connection_request_note.sql.
-- Must FAIL without that migration. All rows roll back.
--
--   * the sender can add a note (1-280 characters) when sending a request
--   * nobody can change it afterwards: not the sender, not the recipient
--   * only the two members can read it; another member and a signed-out
--     caller see nothing
--   * accepting or declining leaves the note as it was
\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
BEGIN;

INSERT INTO public.community (id, user_id, name, email) VALUES
  ('10000000-0000-4000-8000-0000000000a1', 'a0000000-0000-4000-8000-0000000000a1', 'Ari', 'ari@example.test'),
  ('10000000-0000-4000-8000-0000000000b1', 'a0000000-0000-4000-8000-0000000000b1', 'Bea', 'bea@example.test'),
  ('10000000-0000-4000-8000-0000000000c1', 'a0000000-0000-4000-8000-0000000000c1', 'Cal', 'cal@example.test');

-- A note that breaks the length rule is refused (check_violation).
CREATE FUNCTION pg_temp.rejected(p_sql text, p_label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE p_sql; EXCEPTION WHEN check_violation THEN RETURN; END;
  RAISE EXCEPTION 'NOT BLOCKED: %', p_label;
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.rejected(text, text) TO authenticated;

-- Sender (Ari) sends Bea a request with a note.
SELECT t.act('a0000000-0000-4000-8000-0000000000a1');
SET LOCAL ROLE authenticated;
SELECT t.allowed($$INSERT INTO public.connections (id, from_user_id, to_user_id, status, type, request_note) VALUES ('60000000-0000-4000-8000-0000000000a1', '10000000-0000-4000-8000-0000000000a1', '10000000-0000-4000-8000-0000000000b1', 'pending', 'generic', 'Saw your flood map. I map tides too and would love to compare notes.')$$, 'Ari sends Bea a request with a note');
SELECT t.allowed($$INSERT INTO public.connections (id, from_user_id, to_user_id, status, type) VALUES ('60000000-0000-4000-8000-0000000000a2', '10000000-0000-4000-8000-0000000000a1', '10000000-0000-4000-8000-0000000000c1', 'pending', 'generic')$$, 'a request without a note still works');
SELECT pg_temp.rejected($$INSERT INTO public.connections (from_user_id, to_user_id, status, type, request_note) VALUES ('10000000-0000-4000-8000-0000000000a1', '10000000-0000-4000-8000-0000000000c1', 'pending', 'generic', repeat('x', 281))$$, 'a note over 280 characters');
SELECT pg_temp.rejected($$INSERT INTO public.connections (from_user_id, to_user_id, status, type, request_note) VALUES ('10000000-0000-4000-8000-0000000000a1', '10000000-0000-4000-8000-0000000000c1', 'pending', 'generic', '   ')$$, 'a blank note');
SELECT t.denied($$UPDATE public.connections SET request_note = 'Actually, something else' WHERE id = '60000000-0000-4000-8000-0000000000a1'$$, 'sender rewrites the note after sending');
SELECT t.denied($$UPDATE public.connections SET request_note = 'Added later' WHERE id = '60000000-0000-4000-8000-0000000000a2'$$, 'sender adds a note after sending');
RESET ROLE;

-- Recipient (Bea) reads it, cannot change it, and accepts.
SELECT t.act('a0000000-0000-4000-8000-0000000000b1');
SET LOCAL ROLE authenticated;
SELECT t.eq((SELECT count(*) FROM public.connections WHERE id = '60000000-0000-4000-8000-0000000000a1' AND request_note LIKE 'Saw your flood map.%'), 1, 'recipient reads the note');
SELECT t.denied($$UPDATE public.connections SET request_note = NULL WHERE id = '60000000-0000-4000-8000-0000000000a1'$$, 'recipient clears the note');
SELECT t.allowed($$UPDATE public.connections SET status = 'accepted' WHERE id = '60000000-0000-4000-8000-0000000000a1'$$, 'recipient accepts');
RESET ROLE;

-- Another member (Cal) and a signed-out caller see nothing of it.
SELECT t.act('a0000000-0000-4000-8000-0000000000c1');
SET LOCAL ROLE authenticated;
SELECT t.eq((SELECT count(*) FROM public.connections WHERE id = '60000000-0000-4000-8000-0000000000a1'), 0, 'another member reads the note');
RESET ROLE;
SELECT t.act(NULL, 'anon');
SET LOCAL ROLE anon;
SELECT t.eq((SELECT count(*) FROM public.connections WHERE request_note IS NOT NULL), 0, 'a signed-out caller reads notes');
RESET ROLE;

-- Ground truth: the note is unchanged after acceptance.
SELECT t.eq((SELECT count(*) FROM public.connections WHERE id = '60000000-0000-4000-8000-0000000000a1' AND status = 'accepted' AND request_note LIKE 'Saw your flood map.%'), 1, 'the note survives acceptance unchanged');
SELECT t.eq((SELECT count(*) FROM public.connections WHERE id = '60000000-0000-4000-8000-0000000000a2' AND request_note IS NULL), 1, 'no note was added later');

ROLLBACK;
\echo 'connection request note checks passed'
