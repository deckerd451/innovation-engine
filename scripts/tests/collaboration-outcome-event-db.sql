\set ON_ERROR_STOP 1
-- After 20261129i: a member's collaboration_outcome_recorded event is stored
-- with no pointer; any pointer (to their own connection, another member's
-- connection or anything else) is refused; the other 13 types behave exactly
-- as before. Expected to FAIL before the migration (run-db-tests.sh checks).
CREATE OR REPLACE FUNCTION pg_temp.probe(r text, sub uuid, stmt text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE n integer;
BEGIN
  BEGIN
    PERFORM set_config('request.jwt.claim.sub', coalesce(sub::text, ''), true);
    EXECUTE format('SET LOCAL ROLE %I', r);
    EXECUTE stmt;
    GET DIAGNOSTICS n = ROW_COUNT;
    RESET ROLE;
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'probe:' || n;
  EXCEPTION
    WHEN insufficient_privilege THEN RESET ROLE; RETURN 'refused';
    WHEN check_violation THEN RESET ROLE; RETURN 'check';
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
CREATE OR REPLACE FUNCTION pg_temp.ev(usr text, typ text, etype text DEFAULT NULL, eid text DEFAULT NULL) RETURNS text LANGUAGE sql AS $$
  SELECT format('INSERT INTO public.product_events (user_id, community_id, event_type, entity_type, entity_id) VALUES (%L, NULL, %L, %L, %L)', usr, typ, etype, eid)
$$;

BEGIN;
DO $$
DECLARE
  ana uuid := 'aaaaaaaa-0000-4000-8000-00000000000a';
  bob text := 'bbbbbbbb-0000-4000-8000-00000000000b';
  own_conn text := 'ab000000-0000-4000-8000-0000000000ab';   -- Ana-Bob: Ana's own connection
  other_conn text := 'bc000000-0000-4000-8000-0000000000bc'; -- Bob-Cy: not Ana's
  t text;
BEGIN
  -- The event, as the client now sends it: no pointer, no outcome.
  PERFORM pg_temp.expect('member records collaboration_outcome_recorded', pg_temp.probe('authenticated', ana, pg_temp.ev(ana::text, 'collaboration_outcome_recorded')), '1');
  -- Any pointer is refused, so no event can reference anyone's connection.
  PERFORM pg_temp.expect('event points at another member''s connection', pg_temp.probe('authenticated', ana, pg_temp.ev(ana::text, 'collaboration_outcome_recorded', 'connection', other_conn)), 'check');
  PERFORM pg_temp.expect('event points at the member''s own connection', pg_temp.probe('authenticated', ana, pg_temp.ev(ana::text, 'collaboration_outcome_recorded', 'connection', own_conn)), 'check');
  PERFORM pg_temp.expect('event points at a person', pg_temp.probe('authenticated', ana, pg_temp.ev(ana::text, 'collaboration_outcome_recorded', 'person', 'b1000000-0000-4000-8000-00000000000b')), 'check');
  PERFORM pg_temp.expect('event carries only an entity type', pg_temp.probe('authenticated', ana, pg_temp.ev(ana::text, 'collaboration_outcome_recorded', 'connection', NULL)), 'check');
  PERFORM pg_temp.expect('event carries only an entity id', pg_temp.probe('authenticated', ana, pg_temp.ev(ana::text, 'collaboration_outcome_recorded', NULL, other_conn)), 'check');
  -- Attribution and visitors, unchanged.
  PERFORM pg_temp.expect('member records the event as another member', pg_temp.probe('authenticated', ana, pg_temp.ev(bob, 'collaboration_outcome_recorded')), 'refused');
  PERFORM pg_temp.expect('visitor records the event', pg_temp.probe('anon', NULL, pg_temp.ev(ana::text, 'collaboration_outcome_recorded')), 'refused');
  PERFORM pg_temp.expect('unknown event type', pg_temp.probe('authenticated', ana, pg_temp.ev(ana::text, 'collaboration_outcome_text')), 'check');
  -- The other 13 types still work, and keep their pointers where they had them.
  FOREACH t IN ARRAY ARRAY['session_started', 'person_viewed', 'connection_requested', 'connection_accepted',
    'opportunity_viewed', 'message_sent', 'reflection_viewed', 'capability_goal_entered', 'capability_viewed',
    'capability_selected', 'capability_saved', 'capability_tasks_imported', 'capability_outcome_recorded'] LOOP
    PERFORM pg_temp.expect(t || ' still accepted', pg_temp.probe('authenticated', ana, pg_temp.ev(ana::text, t)), '1');
  END LOOP;
  PERFORM pg_temp.expect('person_viewed still carries its pointer', pg_temp.probe('authenticated', ana, pg_temp.ev(ana::text, 'person_viewed', 'person', 'b1000000-0000-4000-8000-00000000000b')), '1');
  PERFORM pg_temp.expect('connection_accepted still carries its pointer', pg_temp.probe('authenticated', ana, pg_temp.ev(ana::text, 'connection_accepted', 'connection', own_conn)), '1');
  -- No column to hold outcome text exists or was added.
  IF (SELECT string_agg(column_name, ',' ORDER BY ordinal_position) FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'product_events')
     <> 'id,user_id,community_id,session_id,event_type,entity_type,entity_id,occurred_at' THEN
    RAISE EXCEPTION 'FAIL: product_events columns changed';
  END IF;
END $$;
ROLLBACK;
