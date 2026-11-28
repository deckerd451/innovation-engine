BEGIN;
INSERT INTO auth.users SELECT ('00000000-0000-4000-8000-00000000000' || n)::uuid
FROM generate_series(1,4) n;
INSERT INTO public.hpoe_audience SELECT id FROM auth.users;
INSERT INTO public.hpoe_opt_in SELECT id FROM auth.users;
INSERT INTO public.hpoe_collaboration (id, initiator, invitee, recipe, phase, initiator_confirmed, invitee_confirmed, created_at)
VALUES
 ('20000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','garden','started',true,true,now()-interval '1 day'),
 ('20000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003','workshop','started',true,true,now());
INSERT INTO public.hpoe_reusable_outcome (collaboration_id, proposal_id, proposer, kind, description, confirmed)
VALUES ('20000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001',
 '00000000-0000-4000-8000-000000000001','asset','Synthetic evidence only',true);

SET LOCAL ROLE anon;
DO $$ BEGIN
 IF has_function_privilege('public.hpoe_my_outcome_transfers(uuid)','EXECUTE')
    OR has_function_privilege('public.hpoe_propose_outcome_transfer(uuid,uuid,uuid)','EXECUTE')
    OR has_function_privilege('public.hpoe_outcome_transfer_targets(uuid)','EXECUTE')
    OR has_function_privilege('public.hpoe_change_outcome_transfer(uuid,text)','EXECUTE') THEN
   RAISE EXCEPTION 'Anonymous transfer RPC access';
 END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  a uuid := '00000000-0000-4000-8000-000000000001';
  b uuid := '00000000-0000-4000-8000-000000000002';
  c uuid := '00000000-0000-4000-8000-000000000003';
  unrelated uuid := '00000000-0000-4000-8000-000000000004';
  source_id uuid := '20000000-0000-4000-8000-000000000001';
  target_id uuid := '20000000-0000-4000-8000-000000000002';
  proposal uuid := '30000000-0000-4000-8000-000000000001';
  transfer uuid;
BEGIN
  IF has_table_privilege('public.hpoe_outcome_transfer','SELECT,INSERT,UPDATE,DELETE') THEN
    RAISE EXCEPTION 'Direct transfer access';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', a::text, true);
  IF (SELECT array_agg(t.target_id) FROM public.hpoe_outcome_transfer_targets(source_id) t) IS DISTINCT FROM ARRAY[target_id] THEN
    RAISE EXCEPTION 'Eligible target missing or private target disclosed';
  END IF;
  transfer := public.hpoe_propose_outcome_transfer(source_id, proposal, target_id);
  BEGIN
    PERFORM public.hpoe_change_outcome_transfer(transfer, 'confirm');
    RAISE EXCEPTION 'Self approval';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM set_config('request.jwt.claim.sub', c::text, true);
  IF EXISTS (SELECT FROM public.hpoe_my_outcome_transfers(target_id)) THEN
    RAISE EXCEPTION 'Pending proposal visible to recipient';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', b::text, true);
  PERFORM public.hpoe_change_outcome_transfer(transfer, 'confirm');
  PERFORM set_config('request.jwt.claim.sub', unrelated::text, true);
  IF EXISTS (SELECT FROM public.hpoe_outcome_transfer_targets(source_id)) THEN
    RAISE EXCEPTION 'Unrelated member discovered a target';
  END IF;
  IF EXISTS (SELECT FROM public.hpoe_my_outcome_transfers(target_id)) THEN
    RAISE EXCEPTION 'Unrelated member read the transfer';
  END IF;
  BEGIN
    PERFORM public.hpoe_change_outcome_transfer(transfer, 'withdraw');
    RAISE EXCEPTION 'Unrelated member withdrew a transfer';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM set_config('request.jwt.claim.sub', c::text, true);
  IF NOT EXISTS (SELECT FROM public.hpoe_my_outcome_transfers(target_id)
      WHERE direction = 'incoming' AND description = 'Synthetic evidence only') THEN
    RAISE EXCEPTION 'Authorized evidence unavailable in target';
  END IF;
  PERFORM public.hpoe_change_outcome_transfer(transfer, 'report_reuse');
  IF NOT EXISTS (SELECT FROM public.hpoe_my_outcome_transfers(target_id) WHERE own_reuse AND NOT joint_reuse) THEN
    RAISE EXCEPTION 'Single report counted as joint or missing';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', a::text, true);
  PERFORM public.hpoe_change_outcome_transfer(transfer, 'report_reuse');
  IF NOT EXISTS (SELECT FROM public.hpoe_my_outcome_transfers(target_id) WHERE joint_reuse) THEN
    RAISE EXCEPTION 'Joint reuse missing';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', b::text, true);
  PERFORM public.hpoe_change_reusable_outcome(source_id, 'withdraw');
  PERFORM set_config('request.jwt.claim.sub', c::text, true);
  IF EXISTS (SELECT FROM public.hpoe_my_outcome_transfers(target_id)) THEN
    RAISE EXCEPTION 'Withdrawn evidence remains visible';
  END IF;
END $$;
RESET ROLE;
ROLLBACK;
