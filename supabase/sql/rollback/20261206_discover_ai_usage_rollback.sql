-- Removes only the Discover intelligence quota objects. The Edge Function
-- then fails closed (its reservation call errors and it answers 503).
BEGIN;
DROP FUNCTION IF EXISTS public.discover_reserve_ai(uuid);
DROP TABLE IF EXISTS public.discover_ai_usage;
COMMIT;
