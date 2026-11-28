-- Disposable database only. Separate transactions give each new collaboration
-- its real lifecycle timestamp. All writes below use the production RPCs
-- after the designated synthetic accounts, audience and connections are set.
INSERT INTO auth.users SELECT ('00000000-0000-4000-8000-00000000000' || n)::uuid FROM generate_series(1,6) n;
INSERT INTO public.hpoe_audience SELECT id FROM auth.users;
INSERT INTO public.community (id, user_id, name)
SELECT ('10000000-0000-4000-8000-00000000000' || n)::uuid,
  ('00000000-0000-4000-8000-00000000000' || n)::uuid, 'Synthetic graph account'
FROM generate_series(1,6) n;
INSERT INTO public.connections
SELECT '10000000-0000-4000-8000-000000000001',
  ('10000000-0000-4000-8000-00000000000' || n)::uuid, 'accepted'
FROM generate_series(2,6) n;

CREATE FUNCTION pg_temp.actor(n integer) RETURNS uuid LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000' || n, false)::uuid;
$$;
CREATE FUNCTION pg_temp.profile(n integer) RETURNS uuid LANGUAGE sql AS $$
  SELECT ('10000000-0000-4000-8000-00000000000' || n)::uuid;
$$;
CREATE FUNCTION pg_temp.require(ok boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION '%', label; END IF;
END;
$$;
CREATE FUNCTION pg_temp.finish_action(collaboration uuid, partner integer) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.actor(1);
  PERFORM public.hpoe_advance(auth.uid(), collaboration, 'start');
  PERFORM public.hpoe_advance(auth.uid(), collaboration, 'confirm');
  PERFORM pg_temp.actor(partner);
  PERFORM public.hpoe_advance(auth.uid(), collaboration, 'confirm');
END;
$$;
CREATE FUNCTION pg_temp.outcome(collaboration uuid, partner integer, label text) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE proposal uuid;
BEGIN
  PERFORM pg_temp.actor(1);
  PERFORM public.hpoe_change_reusable_outcome(collaboration, 'propose', 'asset', label);
  SELECT proposal_id INTO STRICT proposal FROM public.hpoe_my_reusable_outcomes(ARRAY[collaboration]);
  PERFORM pg_temp.actor(partner);
  PERFORM public.hpoe_change_reusable_outcome(collaboration, 'confirm', p_proposal => proposal);
  RETURN proposal;
END;
$$;

SET ROLE authenticated;
DO $$ BEGIN
  FOR n IN 1..6 LOOP
    PERFORM pg_temp.actor(n);
    INSERT INTO public.hpoe_opt_in VALUES (auth.uid());
  END LOOP;
END $$;

SELECT pg_temp.actor(1);
SELECT public.hpoe_invite(auth.uid(), pg_temp.profile(2), 'garden') AS root \gset
SELECT pg_temp.actor(2);
SELECT public.hpoe_advance(auth.uid(), :'root', 'accept');
SELECT pg_temp.finish_action(:'root', 2);
SELECT pg_temp.outcome(:'root', 2, 'Synthetic root checklist') AS root_outcome \gset

-- One source, two independently approved scopes.
SELECT pg_temp.actor(1);
SELECT public.hpoe_invite_follow_on(:'root', :'root_outcome', pg_temp.profile(3), 'workshop') AS left_target \gset
SELECT transfer_id AS left_grant FROM public.hpoe_my_outcome_transfers(:'root') WHERE target_scope = :'left_target' \gset
SELECT pg_temp.actor(3);
SELECT public.hpoe_advance(auth.uid(), :'left_target', 'accept');
SELECT pg_temp.actor(2);
SELECT public.hpoe_change_outcome_transfer(:'left_grant', 'confirm');
SELECT pg_temp.actor(1);
SELECT public.hpoe_invite_follow_on(:'root', :'root_outcome', pg_temp.profile(4), 'resource-guide') AS right_target \gset
SELECT transfer_id AS right_grant FROM public.hpoe_my_outcome_transfers(:'root') WHERE target_scope = :'right_target' \gset
SELECT pg_temp.actor(4);
SELECT public.hpoe_advance(auth.uid(), :'right_target', 'accept');
SELECT pg_temp.require(NOT EXISTS (SELECT FROM public.hpoe_my_outcome_transfers(:'right_target')), 'First grant incorrectly authorized sibling');
SELECT pg_temp.actor(2);
SELECT public.hpoe_change_outcome_transfer(:'right_grant', 'confirm');

SELECT pg_temp.finish_action(:'left_target', 3);
SELECT pg_temp.outcome(:'left_target', 3, 'Synthetic exercise') AS left_outcome \gset
SELECT pg_temp.finish_action(:'right_target', 4);
SELECT pg_temp.outcome(:'right_target', 4, 'Synthetic guide') AS right_outcome \gset

-- Converge the two branches on one exact target. The second edge uses the
-- existing exact-target grant flow after the target accepts.
SELECT pg_temp.actor(1);
SELECT public.hpoe_invite_follow_on(:'left_target', :'left_outcome', pg_temp.profile(5), 'garden') AS convergence \gset
SELECT transfer_id AS left_convergence FROM public.hpoe_my_outcome_transfers(:'left_target') WHERE target_scope = :'convergence' \gset
SELECT pg_temp.actor(5);
SELECT public.hpoe_advance(auth.uid(), :'convergence', 'accept');
SELECT pg_temp.actor(3);
SELECT public.hpoe_change_outcome_transfer(:'left_convergence', 'confirm');
SELECT pg_temp.actor(1);
SELECT public.hpoe_propose_outcome_transfer(:'right_target', :'right_outcome', :'convergence') AS right_convergence \gset
SELECT pg_temp.actor(5);
SELECT pg_temp.require((SELECT count(*) FROM public.hpoe_my_outcome_transfers(:'convergence')) = 1, 'Pending converging edge visible');
SELECT pg_temp.actor(4);
SELECT public.hpoe_change_outcome_transfer(:'right_convergence', 'confirm');
SELECT pg_temp.actor(5);
SELECT pg_temp.require((SELECT count(*) FROM public.hpoe_my_outcome_transfers(:'convergence')) = 2, 'Missing authorized converging edge');

SELECT pg_temp.finish_action(:'convergence', 5);
SELECT public.hpoe_change_outcome_transfer(:'right_convergence', 'report_reuse');
SELECT pg_temp.actor(1);
SELECT public.hpoe_change_outcome_transfer(:'right_convergence', 'report_reuse');
SELECT pg_temp.require((SELECT count(*) FROM public.hpoe_my_outcome_transfers(:'convergence') WHERE joint_reuse) = 1, 'Reuse report leaked to other incoming edge');
SELECT pg_temp.actor(3);
SELECT public.hpoe_change_outcome_transfer(:'left_convergence', 'withdraw');
SELECT pg_temp.actor(5);
SELECT pg_temp.require((SELECT count(*) FROM public.hpoe_my_outcome_transfers(:'convergence')
  WHERE transfer_id = :'right_convergence' AND joint_reuse) = 1, 'Withdrawal affected independently authorized grant');
SELECT pg_temp.require(NOT EXISTS (SELECT FROM public.hpoe_my_outcome_transfers(:'convergence')
  WHERE transfer_id = :'left_convergence'), 'Withdrawn convergence grant remains visible');

-- The convergence produces its own independently confirmed output.
SELECT pg_temp.outcome(:'convergence', 5, 'Synthetic improved trial') AS convergence_outcome \gset
SELECT pg_temp.actor(1);
SELECT public.hpoe_invite_follow_on(:'convergence', :'convergence_outcome', pg_temp.profile(6), 'workshop') AS repeated \gset
SELECT transfer_id AS repeated_grant FROM public.hpoe_my_outcome_transfers(:'convergence') WHERE target_scope = :'repeated' \gset
SELECT pg_temp.actor(6);
SELECT public.hpoe_advance(auth.uid(), :'repeated', 'accept');
SELECT pg_temp.actor(5);
SELECT public.hpoe_change_outcome_transfer(:'repeated_grant', 'confirm');
SELECT pg_temp.actor(6);
SELECT pg_temp.require((SELECT count(*) FROM public.hpoe_my_outcome_transfers(:'repeated')
  WHERE description = 'Synthetic improved trial') = 1, 'Repeat cycle did not use the newly confirmed outcome');
SELECT pg_temp.require(NOT EXISTS (SELECT FROM public.hpoe_my_outcome_transfers(:'convergence')), 'Earlier target leaked to later collaborator');

RESET ROLE;
UPDATE public.hpoe_outcome_transfer SET expires_at = now() - interval '1 second' WHERE id = :'repeated_grant';
SET ROLE authenticated;
SELECT pg_temp.actor(6);
SELECT pg_temp.require(NOT EXISTS (SELECT FROM public.hpoe_my_outcome_transfers(:'repeated')), 'Expired grant remains visible');
RESET ROLE;

-- The HPOE DB suite uses a dedicated database for this fixture.
DELETE FROM public.connections
WHERE from_user_id = pg_temp.profile(1)
  AND to_user_id IN (SELECT pg_temp.profile(n) FROM generate_series(2,6) n);
DELETE FROM public.community WHERE id IN (SELECT pg_temp.profile(n) FROM generate_series(1,6) n);
DELETE FROM auth.users WHERE id IN (
  SELECT ('00000000-0000-4000-8000-00000000000' || n)::uuid FROM generate_series(1,6) n
);
