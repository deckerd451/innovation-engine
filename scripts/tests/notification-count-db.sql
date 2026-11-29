\set ON_ERROR_STOP 1
-- After 20261129b: signed-in members and visitors cannot run
-- get_unread_notification_count for anyone; the service role still can.
-- Fixture: scripts/tests/fixtures/notification-count-bootstrap.sql (synthetic).
CREATE OR REPLACE FUNCTION pg_temp.call_as(r text, member uuid, target uuid) RETURNS text LANGUAGE plpgsql AS $$
DECLARE c int;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', coalesce(member::text, ''), true);
  EXECUTE format('SET LOCAL ROLE %I', r);
  BEGIN
    SELECT public.get_unread_notification_count(target) INTO c;
  EXCEPTION WHEN insufficient_privilege THEN
    RESET ROLE; RETURN 'denied';
  END;
  RESET ROLE; RETURN c::text;
END $$;

BEGIN;
DO $$ BEGIN
  -- 1. Member A asking for member B's count is refused.
  IF pg_temp.call_as('authenticated', 'aaaaaaaa-0000-4000-8000-00000000000a', 'bbbbbbbb-0000-4000-8000-00000000000b') <> 'denied' THEN
    RAISE EXCEPTION 'FAIL: member A can still read member B''s unread count';
  END IF;
  -- 2. Member A asking for their own count is refused too (no caller needs it).
  IF pg_temp.call_as('authenticated', 'aaaaaaaa-0000-4000-8000-00000000000a', 'aaaaaaaa-0000-4000-8000-00000000000a') <> 'denied' THEN
    RAISE EXCEPTION 'FAIL: members can still run the function';
  END IF;
  -- 3. Visitors are refused.
  IF pg_temp.call_as('anon', NULL, 'bbbbbbbb-0000-4000-8000-00000000000b') <> 'denied' THEN
    RAISE EXCEPTION 'FAIL: visitors can run the function';
  END IF;
  -- 4. Service role keeps access and the function body is unchanged.
  IF pg_temp.call_as('service_role', NULL, 'bbbbbbbb-0000-4000-8000-00000000000b') <> '3' THEN
    RAISE EXCEPTION 'FAIL: service role lost access or the count changed';
  END IF;
  -- 5. Catalog: exactly the intended privilege.
  IF (SELECT array_agg(pg_get_userbyid(a.grantee) || '=' || a.privilege_type ORDER BY pg_get_userbyid(a.grantee), a.privilege_type) FROM pg_proc p, aclexplode(p.proacl) a WHERE p.oid = 'public.get_unread_notification_count(uuid)'::regprocedure)
     <> ARRAY['postgres=EXECUTE','service_role=EXECUTE'] THEN
    RAISE EXCEPTION 'FAIL: unexpected privilege %', (SELECT array_agg(pg_get_userbyid(a.grantee) || '=' || a.privilege_type ORDER BY pg_get_userbyid(a.grantee), a.privilege_type) FROM pg_proc p, aclexplode(p.proacl) a WHERE p.oid = 'public.get_unread_notification_count(uuid)'::regprocedure);
  END IF;
END $$;
COMMIT;
