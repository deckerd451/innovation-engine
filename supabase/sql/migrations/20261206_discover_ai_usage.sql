-- Discover intelligence: per-member and global daily ceilings for Gemini
-- requests made by the discover-intelligence Edge Function. Only counts and
-- the time of the last request are kept; never the text or the response.
-- Separate from HPOE's ledger (hpoe_generation_usage), which is limited to
-- the HPOE pilot audience.
BEGIN;
CREATE TABLE public.discover_ai_usage (
  day date NOT NULL,
  user_id uuid NOT NULL,
  requests integer NOT NULL CHECK (requests BETWEEN 1 AND 8),
  last_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (day, user_id)
);
ALTER TABLE public.discover_ai_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.discover_ai_usage FROM PUBLIC, anon, authenticated;

-- Reserve one request: at most 8 per member per UTC day, at least 15 seconds
-- apart, and 150 per day across everyone. Returns false when any ceiling is
-- reached. Callable only by the service role (the Edge Function).
CREATE FUNCTION public.discover_reserve_ai(p_actor uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE d date := (now() AT TIME ZONE 'UTC')::date;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(782319, 2);
  IF p_actor IS NULL THEN RETURN false; END IF;
  DELETE FROM public.discover_ai_usage WHERE day < d;
  IF (SELECT coalesce(sum(requests), 0) FROM public.discover_ai_usage WHERE day = d) >= 150 THEN
    RETURN false;
  END IF;
  INSERT INTO public.discover_ai_usage(day, user_id, requests, last_at) VALUES (d, p_actor, 1, now())
  ON CONFLICT (day, user_id) DO UPDATE
    SET requests = public.discover_ai_usage.requests + 1, last_at = now()
    WHERE public.discover_ai_usage.requests < 8
      AND public.discover_ai_usage.last_at < now() - interval '15 seconds';
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.discover_reserve_ai(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.discover_reserve_ai(uuid) TO service_role;
COMMIT;
