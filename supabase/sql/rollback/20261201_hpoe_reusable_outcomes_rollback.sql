BEGIN;
DROP FUNCTION public.hpoe_my_reusable_outcomes(uuid[]);
DROP FUNCTION public.hpoe_change_reusable_outcome(uuid, text, text, text, uuid);
DROP TABLE public.hpoe_reusable_outcome;
COMMIT;
