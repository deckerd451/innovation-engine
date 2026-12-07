-- Disconnecting Nearify removes the member's own event check-ins
-- (20261207c), against PostgreSQL (disposable local database). Run by
-- scripts/tests/run-db-tests.sh after nearify-presence-authorization-bootstrap.sql,
-- the production unlink function and the migration. All rows roll back.
--
-- Ann (authorized, linked to n-ann) has check-ins at ev1 and ev2. Rec
-- (needs_reconfirmation, linked to n-rec) and the others have one each.
\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
BEGIN;

CREATE OR REPLACE FUNCTION pg_temp.eq(p_actual bigint, p_expected bigint, p_label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'FAILED: % (expected %, got %)', p_label, p_expected, p_actual;
  END IF;
END $$;

INSERT INTO public.nearify_identity_map (community_id, nearify_user_id) VALUES
  ('c0000000-0000-4000-8000-0000000000a1', 'n-ann'),
  ('c0000000-0000-4000-8000-0000000000a3', 'n-rec');
INSERT INTO public.nearify_event_presence (community_id, nearify_event_id, event_name, status, is_live) VALUES
  ('c0000000-0000-4000-8000-0000000000a1', 'ev2', 'Demo Day', 'left', false);

CREATE TEMP TABLE got (who text, r jsonb) ON COMMIT DROP;
GRANT ALL ON got TO authenticated;

-- A mismatched expected id changes nothing.
SET LOCAL request.jwt.claim.sub = 'a0000000-0000-4000-8000-0000000000a1';
SET LOCAL ROLE authenticated;
INSERT INTO got SELECT 'ann-wrong', public.unlink_nearify_account('n-someone-else');
RESET ROLE;
SELECT pg_temp.eq((SELECT count(*) FROM got WHERE who = 'ann-wrong' AND r->>'error' = 'expected_mismatch'), 1, 'a mismatched expected id is refused');
SELECT pg_temp.eq((SELECT count(*) FROM public.nearify_event_presence WHERE community_id = 'c0000000-0000-4000-8000-0000000000a1'), 2, 'a refused unlink keeps the check-ins');
SELECT pg_temp.eq((SELECT count(*) FROM public.community_experience_authorizations WHERE community_id = 'c0000000-0000-4000-8000-0000000000a1' AND status = 'authorized'), 1, 'a refused unlink keeps the authorization');

-- A successful unlink removes the member's own check-ins, and only theirs.
SET LOCAL ROLE authenticated;
INSERT INTO got SELECT 'ann', public.unlink_nearify_account('n-ann');
RESET ROLE;
SELECT pg_temp.eq((SELECT count(*) FROM got WHERE who = 'ann' AND (r->>'success')::boolean AND (r->>'unlinked')::boolean AND (r->>'presence_removed')::int = 2), 1,
                  'unlink reports both check-ins removed');
SELECT pg_temp.eq((SELECT count(*) FROM public.nearify_event_presence WHERE community_id = 'c0000000-0000-4000-8000-0000000000a1'), 0, 'the member''s check-ins are gone');
SELECT pg_temp.eq((SELECT count(*) FROM public.nearify_event_presence WHERE community_id <> 'c0000000-0000-4000-8000-0000000000a1'), 3, 'everyone else''s check-ins are kept');
SELECT pg_temp.eq((SELECT count(*) FROM public.nearify_identity_map WHERE community_id = 'c0000000-0000-4000-8000-0000000000a1'), 0, 'the link is removed');
SELECT pg_temp.eq((SELECT count(*) FROM public.community_experience_authorizations WHERE community_id = 'c0000000-0000-4000-8000-0000000000a1' AND status = 'revoked' AND revoked_at IS NOT NULL), 1, 'authorization is revoked');
SELECT pg_temp.eq((SELECT count(*) FROM public.nearify_identity_map WHERE community_id = 'c0000000-0000-4000-8000-0000000000a3'), 1, 'another member''s link is untouched');

-- Again: nothing to unlink, nothing changes.
SET LOCAL ROLE authenticated;
INSERT INTO got SELECT 'ann-again', public.unlink_nearify_account('n-ann');
RESET ROLE;
SELECT pg_temp.eq((SELECT count(*) FROM got WHERE who = 'ann-again' AND (r->>'success')::boolean AND NOT (r->>'unlinked')::boolean), 1, 'a second unlink is a no-op');

-- A member asked to reconfirm can disconnect too, with the same effect.
SET LOCAL request.jwt.claim.sub = 'a0000000-0000-4000-8000-0000000000a3';
SET LOCAL ROLE authenticated;
INSERT INTO got SELECT 'rec', public.unlink_nearify_account('n-rec');
RESET ROLE;
SELECT pg_temp.eq((SELECT count(*) FROM public.nearify_event_presence WHERE community_id = 'c0000000-0000-4000-8000-0000000000a3'), 0, 'a member asked to reconfirm loses their check-ins on disconnect');
SELECT pg_temp.eq((SELECT count(*) FROM public.nearify_event_presence), 2, 'only the two disconnected members'' rows were removed');

-- Grants unchanged: members only.
DO $$ BEGIN
  IF has_function_privilege('anon', 'public.unlink_nearify_account(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAILED: anon can execute unlink_nearify_account';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.unlink_nearify_account(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAILED: members cannot execute unlink_nearify_account';
  END IF;
END $$;

ROLLBACK;
\o
\echo 'Nearify unlink presence checks passed'
