\set ON_ERROR_STOP 1
-- After 20261129c: signed-in members can record their own Capability Journey
-- steps; other event types, other members' ids and visitors are still refused.
CREATE OR REPLACE FUNCTION pg_temp.try_insert(r text, member uuid, owner uuid, kind text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', coalesce(member::text, ''), true);
  EXECUTE format('SET LOCAL ROLE %I', r);
  BEGIN
    INSERT INTO public.product_events (user_id, event_type) VALUES (owner, kind);
  EXCEPTION WHEN check_violation THEN RESET ROLE; RETURN 'check';
          WHEN insufficient_privilege THEN RESET ROLE; RETURN 'denied';
  END;
  RESET ROLE; RETURN 'ok';
END $$;

BEGIN;
DO $$
DECLARE a uuid := 'aaaaaaaa-0000-4000-8000-00000000000a'; b uuid := 'bbbbbbbb-0000-4000-8000-00000000000b'; t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['capability_goal_entered','capability_viewed','capability_selected',
                           'capability_saved','capability_tasks_imported','capability_outcome_recorded'] LOOP
    IF pg_temp.try_insert('authenticated', a, a, t) <> 'ok' THEN RAISE EXCEPTION 'FAIL: % refused for own row', t; END IF;
  END LOOP;
  IF pg_temp.try_insert('authenticated', a, a, 'reflection_viewed') <> 'ok' THEN RAISE EXCEPTION 'FAIL: existing type refused'; END IF;
  IF pg_temp.try_insert('authenticated', a, a, 'capability_secret_goal') <> 'check' THEN RAISE EXCEPTION 'FAIL: unknown type accepted'; END IF;
  IF pg_temp.try_insert('authenticated', a, b, 'capability_saved') <> 'denied' THEN RAISE EXCEPTION 'FAIL: member wrote an event as someone else'; END IF;
  IF pg_temp.try_insert('anon', NULL, a, 'capability_saved') <> 'denied' THEN RAISE EXCEPTION 'FAIL: visitor wrote an event'; END IF;
END $$;
COMMIT;
