\set ON_ERROR_STOP 1
-- After 20261129h: signed-out visitors hold no privilege on product_events;
-- signed-in members can insert and read only their own events and can no
-- longer update, delete, truncate, reference or trigger on the table. The
-- admin retention report (SECURITY DEFINER) and service_role still work.
-- Expected to FAIL before the migration (run-db-tests.sh checks that).
CREATE OR REPLACE FUNCTION pg_temp.as_role(r text, sub uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', coalesce(sub::text, ''), true);
  EXECUTE format('SET LOCAL ROLE %I', r);
END $$;
-- Runs one statement under a role and undoes it. Returns 'table' when refused
-- by a table privilege, 'rule' when refused by a row rule, or the number of
-- rows it affected.
CREATE OR REPLACE FUNCTION pg_temp.probe(r text, sub uuid, stmt text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE n integer;
BEGIN
  BEGIN
    PERFORM pg_temp.as_role(r, sub);
    EXECUTE stmt;
    GET DIAGNOSTICS n = ROW_COUNT;
    RESET ROLE;
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'probe:' || n;
  EXCEPTION
    WHEN insufficient_privilege THEN
      RESET ROLE;
      RETURN CASE WHEN SQLERRM LIKE 'permission denied for table%' THEN 'table'
                  WHEN SQLERRM LIKE '%row-level security%' THEN 'rule'
                  ELSE 'other: ' || SQLERRM END;
    WHEN raise_exception THEN
      RESET ROLE;
      IF SQLERRM LIKE 'probe:%' THEN RETURN substr(SQLERRM, 7); END IF;
      RAISE;
  END;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.expect(label text, got text, want text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF got IS DISTINCT FROM want THEN RAISE EXCEPTION 'FAIL: % (got %, expected %)', label, got, want; END IF;
END $$;

BEGIN;
DO $$
DECLARE
  ana uuid := 'aaaaaaaa-0000-4000-8000-00000000000a';
  bob uuid := 'bbbbbbbb-0000-4000-8000-00000000000b';
  ins_ana text := 'INSERT INTO public.product_events (user_id, event_type) VALUES (''aaaaaaaa-0000-4000-8000-00000000000a'', ''message_sent'')';
  ins_bob text := 'INSERT INTO public.product_events (user_id, event_type) VALUES (''bbbbbbbb-0000-4000-8000-00000000000b'', ''message_sent'')';
  n bigint;
BEGIN
  -- Signed-out visitors: no privilege at all.
  PERFORM pg_temp.expect('visitor reads events', pg_temp.probe('anon', NULL, 'SELECT * FROM public.product_events'), 'table');
  PERFORM pg_temp.expect('visitor inserts an event', pg_temp.probe('anon', NULL, ins_ana), 'table');
  PERFORM pg_temp.expect('visitor updates events', pg_temp.probe('anon', NULL, 'UPDATE public.product_events SET entity_type = NULL'), 'table');
  PERFORM pg_temp.expect('visitor deletes events', pg_temp.probe('anon', NULL, 'DELETE FROM public.product_events'), 'table');
  PERFORM pg_temp.expect('visitor truncates events', pg_temp.probe('anon', NULL, 'TRUNCATE public.product_events'), 'table');
  IF has_table_privilege('anon', 'public.product_events', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') THEN
    RAISE EXCEPTION 'FAIL: anon still holds a privilege on product_events';
  END IF;

  -- Signed-in members: own inserts and reads, exactly as before.
  PERFORM pg_temp.expect('member inserts own event (telemetry, no RETURNING)', pg_temp.probe('authenticated', ana, ins_ana), '1');
  PERFORM pg_temp.expect('member inserts own event with RETURNING', pg_temp.probe('authenticated', ana, ins_ana || ' RETURNING id'), '1');
  PERFORM pg_temp.expect('member inserts an event as another member', pg_temp.probe('authenticated', ana, ins_bob), 'rule');
  PERFORM pg_temp.expect('member reads own events only', pg_temp.probe('authenticated', ana, 'SELECT * FROM public.product_events'), '1');
  PERFORM pg_temp.expect('member reads another member''s events', pg_temp.probe('authenticated', ana, 'SELECT * FROM public.product_events WHERE user_id = ''bbbbbbbb-0000-4000-8000-00000000000b'''), '0');

  -- Signed-in members: the unused privileges are gone.
  PERFORM pg_temp.expect('member updates events', pg_temp.probe('authenticated', ana, 'UPDATE public.product_events SET entity_type = NULL'), 'table');
  PERFORM pg_temp.expect('member deletes events', pg_temp.probe('authenticated', ana, 'DELETE FROM public.product_events'), 'table');
  PERFORM pg_temp.expect('member truncates events', pg_temp.probe('authenticated', ana, 'TRUNCATE public.product_events'), 'table');
  IF has_table_privilege('authenticated', 'public.product_events', 'UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') THEN
    RAISE EXCEPTION 'FAIL: authenticated still holds an unused privilege on product_events';
  END IF;
  IF NOT has_table_privilege('authenticated', 'public.product_events', 'INSERT') OR NOT has_table_privilege('authenticated', 'public.product_events', 'SELECT') THEN
    RAISE EXCEPTION 'FAIL: authenticated lost INSERT or SELECT';
  END IF;

  -- Unaffected: the admin report (runs as its owner) and service_role.
  PERFORM pg_temp.as_role('authenticated', ana);
  SELECT (public.get_admin_retention_analytics(30)->>'events')::bigint INTO n;
  RESET ROLE;
  IF n < 2 THEN RAISE EXCEPTION 'FAIL: the admin retention report no longer reads all events (got %)', n; END IF;
  IF NOT has_table_privilege('service_role', 'public.product_events', 'SELECT,INSERT,UPDATE,DELETE') THEN
    RAISE EXCEPTION 'FAIL: service_role lost a privilege';
  END IF;

  -- The rules themselves are unchanged.
  IF (SELECT count(*) FROM pg_policies WHERE tablename = 'product_events') <> 2 THEN
    RAISE EXCEPTION 'FAIL: product_events rules changed';
  END IF;
  -- product_sessions is out of scope and keeps its privileges.
  IF NOT has_table_privilege('anon', 'public.product_sessions', 'SELECT') THEN
    RAISE EXCEPTION 'FAIL: product_sessions was changed';
  END IF;
END $$;
ROLLBACK;
