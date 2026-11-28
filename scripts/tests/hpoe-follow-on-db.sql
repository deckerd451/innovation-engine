BEGIN;
INSERT INTO auth.users SELECT ('00000000-0000-4000-8000-00000000000' || n)::uuid FROM generate_series(1,4) n;
INSERT INTO public.hpoe_audience SELECT id FROM auth.users;
INSERT INTO public.hpoe_opt_in SELECT id FROM auth.users;
INSERT INTO public.community (id, user_id, name)
SELECT ('10000000-0000-4000-8000-00000000000' || n)::uuid,
  ('00000000-0000-4000-8000-00000000000' || n)::uuid, 'Fictional'
FROM generate_series(1,4) n;
INSERT INTO public.connections VALUES
 ('10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002', 'accepted'),
 ('10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000003', 'accepted');
INSERT INTO public.hpoe_collaboration (id, initiator, invitee, recipe, phase, initiator_confirmed, invitee_confirmed, created_at)
VALUES ('20000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001',
 '00000000-0000-4000-8000-000000000002','garden','started',true,true,now()-interval '1 day');
INSERT INTO public.hpoe_reusable_outcome (collaboration_id, proposal_id, proposer, kind, description, confirmed)
VALUES ('20000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001',
 '00000000-0000-4000-8000-000000000001','asset','Synthetic private checklist',true);

SET LOCAL ROLE anon;
DO $$ BEGIN
 IF has_function_privilege('public.hpoe_invite_follow_on(uuid,uuid,uuid,text)','EXECUTE') THEN
   RAISE EXCEPTION 'Anonymous follow-on invocation';
 END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  a uuid := '00000000-0000-4000-8000-000000000001';
  b uuid := '00000000-0000-4000-8000-000000000002';
  c uuid := '00000000-0000-4000-8000-000000000003';
  source_id uuid := '20000000-0000-4000-8000-000000000001';
  proposal uuid := '30000000-0000-4000-8000-000000000001';
  invitee uuid := '10000000-0000-4000-8000-000000000003';
  target_id uuid;
  transfer uuid;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', c::text, true);
  BEGIN
    PERFORM public.hpoe_invite_follow_on(source_id, proposal, invitee, 'workshop');
    RAISE EXCEPTION 'Non-source member created follow-on';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub', a::text, true);
  BEGIN
    PERFORM public.hpoe_invite_follow_on(source_id, proposal, '10000000-0000-4000-8000-000000000002', 'workshop');
    RAISE EXCEPTION 'Original partner accepted as new participant';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  target_id := public.hpoe_invite_follow_on(source_id, proposal, invitee, 'workshop');
  SELECT transfer_id INTO STRICT transfer FROM public.hpoe_my_outcome_transfers(source_id)
    WHERE target_scope = target_id AND NOT source_confirmed AND NOT target_accepted;
  PERFORM set_config('request.jwt.claim.sub', b::text, true);
  BEGIN
    PERFORM public.hpoe_change_outcome_transfer(transfer, 'confirm');
    RAISE EXCEPTION 'Source authorized before target accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub', c::text, true);
  IF EXISTS (SELECT FROM public.hpoe_my_outcome_transfers(target_id)) THEN
    RAISE EXCEPTION 'Pending target saw source information';
  END IF;
  PERFORM public.hpoe_advance(c, target_id, 'accept');
  IF EXISTS (SELECT FROM public.hpoe_my_outcome_transfers(target_id)) THEN
    RAISE EXCEPTION 'Accepted target saw unapproved source information';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', b::text, true);
  IF NOT EXISTS (SELECT FROM public.hpoe_my_outcome_transfers(source_id)
    WHERE transfer_id = transfer AND target_accepted AND NOT source_confirmed) THEN
    RAISE EXCEPTION 'Source cannot distinguish accepted pending authorization';
  END IF;
  PERFORM public.hpoe_change_outcome_transfer(transfer, 'confirm');
  PERFORM set_config('request.jwt.claim.sub', c::text, true);
  IF NOT EXISTS (SELECT FROM public.hpoe_my_outcome_transfers(target_id)
      WHERE source_confirmed AND description = 'Synthetic private checklist') THEN
    RAISE EXCEPTION 'Source outcome unavailable to authorized target';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', a::text, true);
  PERFORM public.hpoe_change_reusable_outcome(source_id, 'withdraw');
  PERFORM set_config('request.jwt.claim.sub', c::text, true);
  IF EXISTS (SELECT FROM public.hpoe_my_outcome_transfers(target_id)) OR
     NOT EXISTS (SELECT FROM public.hpoe_my_collaborations(c) WHERE id = target_id AND phase = 'accepted') THEN
    RAISE EXCEPTION 'Withdrawal did not remove the source grant while preserving the target';
  END IF;
END $$;
RESET ROLE;
ROLLBACK;
