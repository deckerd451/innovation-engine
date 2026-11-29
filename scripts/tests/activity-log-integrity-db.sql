\set ON_ERROR_STOP 1
-- After 20261129e: members can log only their own rows, about themselves, for
-- projects they work on; visitors can do nothing; a member who edits their
-- own community.role cannot read others' rows; real admins still can; no
-- signed-out or TRUNCATE privilege remains. Every legitimate writer in the
-- application still works.
CREATE OR REPLACE FUNCTION pg_temp.try_log(r text, actor uuid, auth_id uuid, community_id uuid, details jsonb) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', coalesce(actor::text, ''), true);
  EXECUTE format('SET LOCAL ROLE %I', r);
  BEGIN
    INSERT INTO public.activity_log (auth_user_id, community_user_id, action_type, details) VALUES (auth_id, community_id, 'task_completed', details);
  EXCEPTION WHEN insufficient_privilege THEN RESET ROLE; RETURN 'denied';
  END;
  RESET ROLE; RETURN 'ok';
END $$;
CREATE OR REPLACE FUNCTION pg_temp.visible(actor uuid) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE n bigint;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', actor::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM public.activity_log;
  RESET ROLE; RETURN n;
END $$;

BEGIN;
DO $$
DECLARE
  ana uuid := 'a0000000-0000-4000-8000-000000000001'; ana_c uuid := 'a1000000-0000-4000-8000-000000000001';
  ben uuid := 'b0000000-0000-4000-8000-000000000002'; ben_c uuid := 'b1000000-0000-4000-8000-000000000002';
  cal uuid := 'c0000000-0000-4000-8000-000000000003';
  dee uuid := 'd0000000-0000-4000-8000-000000000004'; dee_c uuid := 'd1000000-0000-4000-8000-000000000004';
  eve uuid := 'e0000000-0000-4000-8000-000000000005';
  p1 jsonb := '{"project_id":"11110000-0000-4000-8000-000000000001","task_id":"t2","title":"x"}';
  total bigint;
BEGIN
  -- Legitimate writers (project-tasks.js, node-panel.js) still work.
  IF pg_temp.try_log('authenticated', ana, ana, NULL, p1) <> 'ok' THEN RAISE EXCEPTION 'FAIL: project creator cannot log'; END IF;
  IF pg_temp.try_log('authenticated', ben, ben, NULL, p1) <> 'ok' THEN RAISE EXCEPTION 'FAIL: project member cannot log'; END IF;
  IF pg_temp.try_log('authenticated', ben, ben, ben_c, '{"note":"no project"}') <> 'ok' THEN RAISE EXCEPTION 'FAIL: a row about yourself without a project is refused'; END IF;
  -- Fabrication is refused.
  IF pg_temp.try_log('anon', NULL, ana, NULL, p1) <> 'denied' THEN RAISE EXCEPTION 'FAIL: visitor can log'; END IF;
  IF pg_temp.try_log('authenticated', dee, ana, NULL, '{}') <> 'denied' THEN RAISE EXCEPTION 'FAIL: member logs as someone else'; END IF;
  IF pg_temp.try_log('authenticated', dee, dee, ana_c, '{}') <> 'denied' THEN RAISE EXCEPTION 'FAIL: member logs about someone else'; END IF;
  IF pg_temp.try_log('authenticated', dee, dee, NULL, p1) <> 'denied' THEN RAISE EXCEPTION 'FAIL: non-member logs into a project'; END IF;
  IF pg_temp.try_log('authenticated', cal, cal, NULL, p1) <> 'denied' THEN RAISE EXCEPTION 'FAIL: pending member logs into a project'; END IF;

  -- Reading: a member editing their own community.role gains nothing.
  PERFORM set_config('request.jwt.claim.sub', dee::text, true);
  SET LOCAL ROLE authenticated;
  UPDATE public.community SET role = 'admin' WHERE user_id = dee;
  RESET ROLE;
  IF pg_temp.visible(dee) <> 0 THEN RAISE EXCEPTION 'FAIL: a self-set role reads others'' activity'; END IF;
  IF pg_temp.visible(ben) <> 2 THEN RAISE EXCEPTION 'FAIL: members no longer read their own rows'; END IF;
  SELECT count(*) INTO total FROM public.activity_log;
  IF pg_temp.visible(eve) <> total THEN RAISE EXCEPTION 'FAIL: a real admin lost read access'; END IF;

  -- Privileges.
  IF has_table_privilege('anon', 'public.activity_log', 'select') OR has_table_privilege('anon', 'public.activity_log', 'insert')
     OR has_table_privilege('anon', 'public.activity_log', 'truncate') OR has_table_privilege('authenticated', 'public.activity_log', 'truncate') THEN
    RAISE EXCEPTION 'FAIL: unexpected activity_log privilege';
  END IF;
  IF NOT has_table_privilege('service_role', 'public.activity_log', 'truncate') THEN RAISE EXCEPTION 'FAIL: service role changed'; END IF;
END $$;
ROLLBACK;
