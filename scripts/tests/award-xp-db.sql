\set ON_ERROR_STOP 1
-- After 20261129d: members and visitors cannot run award_xp; the service role
-- still can; the existing XP feature (a member updating their own
-- community.xp/level directly) still works, because XP is untrusted,
-- member-editable display data by design (docs/XP_UNTRUSTED_DISPLAY_DATA.md).
CREATE OR REPLACE FUNCTION pg_temp.award_as(r text, member uuid) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', coalesce(member::text, ''), true);
  EXECUTE format('SET LOCAL ROLE %I', r);
  BEGIN
    PERFORM public.award_xp(1000000, 'forged_action', '{"x":1}'::jsonb);
  EXCEPTION WHEN insufficient_privilege THEN RESET ROLE; RETURN 'denied';
  END;
  RESET ROLE; RETURN 'ran';
END $$;

BEGIN;
DO $$
DECLARE a uuid := 'aaaaaaaa-0000-4000-8000-00000000000a'; xp_before int; logs_before bigint;
BEGIN
  SELECT xp INTO xp_before FROM public.community WHERE user_id = a;
  SELECT count(*) INTO logs_before FROM public.activity_log;
  -- 1. Members and visitors are refused, and nothing is written.
  IF pg_temp.award_as('authenticated', a) <> 'denied' THEN RAISE EXCEPTION 'FAIL: member can still call award_xp'; END IF;
  IF pg_temp.award_as('anon', NULL) <> 'denied' THEN RAISE EXCEPTION 'FAIL: visitor can call award_xp'; END IF;
  IF (SELECT xp FROM public.community WHERE user_id = a) <> xp_before THEN RAISE EXCEPTION 'FAIL: XP changed by a refused call'; END IF;
  IF (SELECT count(*) FROM public.activity_log) <> logs_before THEN RAISE EXCEPTION 'FAIL: activity_log written by a refused call'; END IF;
  -- 2. Service role keeps execute.
  IF NOT has_function_privilege('service_role', 'public.award_xp(integer, text, jsonb)', 'execute') THEN
    RAISE EXCEPTION 'FAIL: service role lost access';
  END IF;
  -- 3. Catalog: exactly the intended privilege.
  IF (SELECT array_agg(pg_get_userbyid(x.grantee) || '=' || x.privilege_type ORDER BY pg_get_userbyid(x.grantee), x.privilege_type)
      FROM pg_proc p, aclexplode(p.proacl) x WHERE p.oid = 'public.award_xp(integer, text, jsonb)'::regprocedure)
     IS DISTINCT FROM ARRAY['postgres=EXECUTE','service_role=EXECUTE'] THEN
    RAISE EXCEPTION 'FAIL: unexpected award_xp privilege';
  END IF;
  -- 4. The existing XP feature is preserved: a member still updates their own
  --    XP and level directly (untrusted display data, not evidence).
  PERFORM set_config('request.jwt.claim.sub', a::text, true);
  SET LOCAL ROLE authenticated;
  UPDATE public.community SET xp = xp + 10, level = 2 WHERE user_id = a;
  RESET ROLE;
  IF (SELECT xp FROM public.community WHERE user_id = a) <> xp_before + 10 THEN
    RAISE EXCEPTION 'FAIL: the existing client-side XP update no longer works';
  END IF;
END $$;
ROLLBACK;
