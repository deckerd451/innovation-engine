-- "Did meeting at <event> lead to this collaboration?" (20261210c), against
-- PostgreSQL (disposable local database). Run by run-db-tests.sh after the
-- seed and the migration. Must FAIL before the migration. Rolls back.
\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
BEGIN;
CREATE OR REPLACE FUNCTION pg_temp.eq(p_actual anyelement, p_expected anyelement, p_label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN RAISE EXCEPTION 'FAILED: % (expected %, got %)', p_label, p_expected, p_actual; END IF;
END $$;
-- The caller's questions as "collaboration letter:event:answer".
CREATE OR REPLACE FUNCTION pg_temp.asked(p_n int) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000' || p_n, true);
  SET LOCAL ROLE authenticated;
  SELECT coalesce(string_agg(right(collaboration_id::text, 1) || ':' || event_name || ':' || coalesce(own_answer::text, '-'), ',' ORDER BY collaboration_id), '')
    INTO v FROM public.hpoe_meeting_origin(('00000000-0000-4000-8000-00000000000' || p_n)::uuid);
  RESET ROLE;
  RETURN v;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.answer(p_n int, p_actor int, p_id char, p_yes boolean) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE v boolean;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000' || p_n, true);
  SET LOCAL ROLE authenticated;
  v := public.hpoe_answer_meeting_origin(('00000000-0000-4000-8000-00000000000' || p_actor)::uuid, ('c0000000-0000-4000-8000-00000000000' || p_id)::uuid, p_yes);
  RESET ROLE;
  RETURN v;
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.asked(int), pg_temp.answer(int, int, char, boolean) TO authenticated;

-- 1. Who is asked: both confirmed, met at an event before it began, and People
--    you met's rule for the caller (caller shares; the other is authorized and discoverable).
SELECT pg_temp.eq(pg_temp.asked(1), 'a:Show & Tell:-', 'member 1 is asked about A, naming the latest event before it; not B (met after)');
SELECT pg_temp.eq(pg_temp.asked(2), 'a:Show & Tell:-,c:Show & Tell:-', 'member 2 is asked about A and C (member 4 is discoverable)');
SELECT pg_temp.eq(pg_temp.asked(4), '', 'member 4 is not asked: they do not share their Nearify activity');
SELECT pg_temp.eq(pg_temp.asked(3), '', 'member 3: B met after, D not confirmed by both');
SELECT pg_temp.eq(pg_temp.asked(6), '', 'member 6: the encounter was blocked');

-- 2. Answers are private, changeable, and only for questions actually asked.
SELECT pg_temp.eq(pg_temp.answer(1, 1, 'a', true), true, 'member 1 answers yes');
SELECT pg_temp.eq(pg_temp.asked(1), 'a:Show & Tell:true', 'member 1 sees their own answer');
SELECT pg_temp.eq(pg_temp.asked(2), 'a:Show & Tell:-,c:Show & Tell:-', 'member 2 does not see member 1''s answer');
SELECT pg_temp.eq(pg_temp.answer(1, 1, 'a', false), true, 'member 1 changes their answer');
SELECT pg_temp.eq(pg_temp.asked(1), 'a:Show & Tell:false', 'the change is kept');
SELECT pg_temp.eq(pg_temp.answer(1, 1, 'b', true), false, 'no answer for a question not asked (met after)');
SELECT pg_temp.eq(pg_temp.answer(3, 3, 'a', true), false, 'a non-participant cannot answer');
SELECT pg_temp.eq(pg_temp.answer(1, 2, 'a', true), false, 'acting as someone else is refused');
SELECT pg_temp.eq(pg_temp.answer(1, 1, 'a', NULL), false, 'no empty answer');
SELECT pg_temp.eq((SELECT count(*) FROM public.hpoe_meeting_origin), 1::bigint, 'only the one real answer is stored');
SELECT pg_temp.eq((SELECT event_id FROM public.hpoe_meeting_origin), 'ev1', 'the answer records the event it was about');
SELECT pg_temp.eq(has_function_privilege('authenticated', 'public.hpoe_meeting_origin_questions(uuid)', 'EXECUTE'), false, 'event ids stay on the server');

-- 3. No direct access; visitors can't call it.
DO $$ BEGIN
  SET LOCAL ROLE authenticated;
  PERFORM count(*) FROM public.hpoe_meeting_origin;
  RESET ROLE;
  RAISE EXCEPTION 'FAILED: members can read the answers table';
EXCEPTION WHEN insufficient_privilege THEN RESET ROLE;
END $$;
SELECT pg_temp.eq(has_function_privilege('anon', 'public.hpoe_meeting_origin(uuid)', 'EXECUTE'), false, 'visitors cannot list questions');
SELECT pg_temp.eq(has_function_privilege('anon', 'public.hpoe_answer_meeting_origin(uuid,uuid,boolean)', 'EXECUTE'), false, 'visitors cannot answer');

-- 4. Choices and removals take effect at once.
-- Someone who chose not to be discoverable is never named to the other person.
UPDATE public.community_experience_authorizations SET discoverable = false WHERE community_id = '10000000-0000-4000-8000-000000000002';
SELECT pg_temp.eq(pg_temp.asked(1), '', 'member 2 is not discoverable: member 1 is not asked about them');
SELECT pg_temp.eq(pg_temp.answer(1, 1, 'a', true), false, 'nor can member 1 answer about them');
SELECT pg_temp.eq(pg_temp.asked(2), 'a:Show & Tell:-,c:Show & Tell:-', 'member 2 still is (member 1 is discoverable)');
UPDATE public.community_experience_authorizations SET discoverable = true WHERE community_id = '10000000-0000-4000-8000-000000000002';
UPDATE public.community_experience_authorizations SET status = 'revoked', share_presence = false
  WHERE community_id = '10000000-0000-4000-8000-000000000002';
SELECT pg_temp.eq(pg_temp.asked(1), '', 'when the other member disconnects Nearify, the question goes');
UPDATE public.community_experience_authorizations SET status = 'authorized', share_presence = true
  WHERE community_id = '10000000-0000-4000-8000-000000000002';
DELETE FROM public.hpoe_audience WHERE user_id = '00000000-0000-4000-8000-000000000002';
SELECT pg_temp.eq(pg_temp.asked(1), '', 'when the other member leaves the audience, the question goes');
INSERT INTO public.hpoe_audience VALUES ('00000000-0000-4000-8000-000000000002');
DELETE FROM public.hpoe_collaboration WHERE id = 'c0000000-0000-4000-8000-00000000000a';
SELECT pg_temp.eq((SELECT count(*) FROM public.hpoe_meeting_origin), 0::bigint, 'removing the collaboration deletes the answers');

ROLLBACK;
\o
\echo hpoe-meeting-origin-db: ok
