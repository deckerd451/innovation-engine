BEGIN;
DROP FUNCTION public.hpoe_get_discovery_input(uuid);
DROP FUNCTION public.hpoe_change_discovery_input(uuid,text,jsonb,uuid,timestamptz);
DROP FUNCTION public.hpoe_valid_discovery_input(jsonb);
DROP FUNCTION public.hpoe_valid_discovery_terms(jsonb,integer);
DROP TABLE public.hpoe_discovery_input;
COMMIT;
