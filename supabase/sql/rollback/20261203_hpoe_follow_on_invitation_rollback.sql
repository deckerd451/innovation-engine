BEGIN;
DROP FUNCTION public.hpoe_invite_follow_on(uuid, uuid, uuid, text);
DROP FUNCTION public.hpoe_my_outcome_transfers(uuid);
ALTER FUNCTION public.hpoe_my_outcome_transfers_v1(uuid) RENAME TO hpoe_my_outcome_transfers;
GRANT EXECUTE ON FUNCTION public.hpoe_my_outcome_transfers(uuid) TO authenticated;
COMMIT;
