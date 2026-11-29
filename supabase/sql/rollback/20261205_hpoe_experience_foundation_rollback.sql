BEGIN;
DROP TRIGGER hpoe_stamp_transfer_transitions ON public.hpoe_outcome_transfer;
DROP TRIGGER hpoe_stamp_outcome_transitions ON public.hpoe_reusable_outcome;
DROP TRIGGER hpoe_stamp_collaboration_transitions ON public.hpoe_collaboration;
DROP FUNCTION public.hpoe_stamp_transfer_transitions();
DROP FUNCTION public.hpoe_stamp_outcome_transitions();
DROP FUNCTION public.hpoe_stamp_collaboration_transitions();
ALTER TABLE public.hpoe_outcome_transfer DROP COLUMN target_initiator_reuse_at, DROP COLUMN target_invitee_reuse_at;
ALTER TABLE public.hpoe_reusable_outcome DROP COLUMN confirmed_at, DROP COLUMN initiator_reuse_at, DROP COLUMN invitee_reuse_at;
ALTER TABLE public.hpoe_collaboration DROP COLUMN strategy_version, DROP COLUMN planner_version,
  DROP COLUMN accepted_at, DROP COLUMN started_at, DROP COLUMN jointly_confirmed_at;
DROP TABLE public.hpoe_learning_consent;
COMMIT;
