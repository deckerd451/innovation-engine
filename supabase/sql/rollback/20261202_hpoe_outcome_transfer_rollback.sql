BEGIN;

DROP FUNCTION public.hpoe_my_outcome_transfers(uuid);
DROP FUNCTION public.hpoe_outcome_transfer_targets(uuid);
DROP FUNCTION public.hpoe_change_outcome_transfer(uuid, text);
DROP FUNCTION public.hpoe_propose_outcome_transfer(uuid, uuid, uuid);
DROP FUNCTION public.hpoe_outcome_transfer_eligible(public.hpoe_collaboration, public.hpoe_collaboration);
DROP TABLE public.hpoe_outcome_transfer;
ALTER TABLE public.hpoe_reusable_outcome DROP CONSTRAINT hpoe_outcome_proposal_scope;

COMMIT;
