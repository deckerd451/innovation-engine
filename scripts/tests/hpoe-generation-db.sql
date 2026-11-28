DO $$
DECLARE actor uuid;
BEGIN
  IF has_function_privilege('authenticated','public.hpoe_reserve_generation(uuid)','EXECUTE') OR has_function_privilege('anon','public.hpoe_reserve_generation(uuid)','EXECUTE') OR NOT has_function_privilege('service_role','public.hpoe_reserve_generation(uuid)','EXECUTE') THEN RAISE EXCEPTION 'RPC privileges incorrect'; END IF;
  IF has_table_privilege('authenticated','public.hpoe_generation_usage','SELECT') THEN RAISE EXCEPTION 'Usage exposed'; END IF;
  IF public.hpoe_reserve_generation(gen_random_uuid()) THEN RAISE EXCEPTION 'Unknown actor accepted'; END IF;
  FOR i IN 1..11 LOOP
    actor := gen_random_uuid();
    INSERT INTO auth.users(id) VALUES(actor);
    INSERT INTO public.hpoe_audience(user_id) VALUES(actor);
    IF public.hpoe_reserve_generation(actor) THEN RAISE EXCEPTION 'Missing consent accepted'; END IF;
    INSERT INTO public.hpoe_opt_in(user_id) VALUES(actor);
    IF i = 1 THEN
      INSERT INTO public.hpoe_generation_usage(day, user_id, requests)
      VALUES ((now() AT TIME ZONE 'UTC')::date - 1, actor, 2);
      PERFORM set_config('TimeZone', 'Pacific/Kiritimati', true);
    END IF;
    IF i <= 10 THEN
      IF NOT public.hpoe_reserve_generation(actor) OR NOT public.hpoe_reserve_generation(actor) THEN RAISE EXCEPTION 'Eligible reservation denied'; END IF;
      IF public.hpoe_reserve_generation(actor) THEN RAISE EXCEPTION 'Account cap exceeded'; END IF;
      IF (SELECT count(*) FROM public.hpoe_generation_usage WHERE user_id = actor
        AND day = (now() AT TIME ZONE 'UTC')::date AND requests = 2) <> 1
        OR EXISTS (SELECT FROM public.hpoe_generation_usage WHERE day < (now() AT TIME ZONE 'UTC')::date)
      THEN RAISE EXCEPTION 'UTC rollover incorrect'; END IF;
    ELSE
      IF public.hpoe_reserve_generation(actor) THEN RAISE EXCEPTION 'Global cap exceeded'; END IF;
    END IF;
  END LOOP;
END $$;
