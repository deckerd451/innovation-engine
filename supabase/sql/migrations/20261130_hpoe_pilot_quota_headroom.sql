BEGIN;
SELECT pg_catalog.pg_advisory_xact_lock(782319, 1);
ALTER TABLE public.hpoe_generation_usage
  DROP CONSTRAINT hpoe_generation_usage_requests_check,
  ADD CONSTRAINT hpoe_generation_usage_requests_check CHECK (requests BETWEEN 1 AND 4);
CREATE OR REPLACE FUNCTION public.hpoe_reserve_generation(p_actor uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE d date := (now() AT TIME ZONE 'UTC')::date;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(782319, 1);
  IF p_actor IS NULL OR NOT EXISTS (SELECT 1 FROM public.hpoe_audience WHERE user_id=p_actor)
    OR NOT EXISTS (SELECT 1 FROM public.hpoe_opt_in WHERE user_id=p_actor) THEN
    RETURN false;
  END IF;
  DELETE FROM public.hpoe_generation_usage WHERE day < d;
  IF (SELECT coalesce(sum(requests),0) FROM public.hpoe_generation_usage WHERE day=d) >= 20 THEN RETURN false; END IF;
  INSERT INTO public.hpoe_generation_usage(day,user_id,requests) VALUES(d,p_actor,1)
  ON CONFLICT(day,user_id) DO UPDATE SET requests=public.hpoe_generation_usage.requests+1
  WHERE public.hpoe_generation_usage.requests < 4;
  RETURN FOUND;
END;
$$;
COMMIT;
