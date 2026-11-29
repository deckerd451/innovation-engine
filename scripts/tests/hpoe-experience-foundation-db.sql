BEGIN;
INSERT INTO auth.users SELECT ('00000000-0000-4000-8000-00000000000' || n)::uuid FROM generate_series(1,3) n;
INSERT INTO public.hpoe_audience SELECT id FROM auth.users;
INSERT INTO public.hpoe_opt_in SELECT id FROM auth.users;
INSERT INTO public.community (id,user_id,name)
SELECT ('10000000-0000-4000-8000-00000000000' || n)::uuid,
 ('00000000-0000-4000-8000-00000000000' || n)::uuid,'Synthetic member'
FROM generate_series(1,3) n;
INSERT INTO public.connections VALUES
 ('10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','accepted');
INSERT INTO public.hpoe_learning_consent (user_id,scope,consent_version,expires_at)
VALUES ('00000000-0000-4000-8000-000000000002','aggregate-evaluation','v1',now()+interval '1 day');
INSERT INTO public.hpoe_collaboration (id,initiator,invitee,recipe,phase,initiator_confirmed,invitee_confirmed,created_at)
VALUES ('20000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001',
 '00000000-0000-4000-8000-000000000003','garden','started',true,true,now()-interval '1 day');
INSERT INTO public.hpoe_reusable_outcome (collaboration_id,proposal_id,proposer,kind,description,confirmed)
VALUES ('20000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001',
 '00000000-0000-4000-8000-000000000001','asset','Synthetic checklist',true);

SET LOCAL ROLE anon;
DO $$ BEGIN
  IF has_table_privilege('public.hpoe_learning_consent','SELECT,INSERT,UPDATE,DELETE') THEN
    RAISE EXCEPTION 'Anonymous learning consent privilege';
  END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
DO $$ BEGIN
  IF EXISTS (SELECT FROM public.hpoe_learning_consent) OR
    has_table_privilege('public.hpoe_learning_consent','INSERT,UPDATE') THEN
    RAISE EXCEPTION 'Cross-account consent read or premature enrollment';
  END IF;
  DELETE FROM public.hpoe_learning_consent;
  IF FOUND THEN RAISE EXCEPTION 'Cross-account consent withdrawal'; END IF;
END $$;
SELECT public.hpoe_invite(auth.uid(),'10000000-0000-4000-8000-000000000002','workshop') AS target \gset
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
SELECT public.hpoe_advance(auth.uid(), :'target', 'accept');
SELECT public.hpoe_advance(auth.uid(), :'target', 'start');
SELECT public.hpoe_advance(auth.uid(), :'target', 'confirm');
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
SELECT public.hpoe_advance(auth.uid(), :'target', 'confirm');
SELECT public.hpoe_change_reusable_outcome(:'target','propose','capability','Synthetic facilitation');
SELECT proposal_id AS proposal FROM public.hpoe_my_reusable_outcomes(ARRAY[:'target'::uuid]) \gset
SELECT public.hpoe_propose_outcome_transfer('20000000-0000-4000-8000-000000000001',
 '30000000-0000-4000-8000-000000000001', :'target') AS transfer \gset
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
SELECT public.hpoe_change_outcome_transfer(:'transfer','confirm');
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
SELECT public.hpoe_change_reusable_outcome(:'target','confirm',p_proposal=>:'proposal');
SELECT public.hpoe_change_reusable_outcome(:'target','report_reuse',p_proposal=>:'proposal');
SELECT public.hpoe_change_outcome_transfer(:'transfer','report_reuse');
RESET ROLE;

SELECT c.jointly_confirmed_at AS joint_time, o.invitee_reuse_at AS reuse_time, t.target_invitee_reuse_at AS transfer_reuse_time
FROM public.hpoe_collaboration c JOIN public.hpoe_reusable_outcome o ON o.collaboration_id=c.id
JOIN public.hpoe_outcome_transfer t ON t.target_collaboration=c.id
WHERE c.id=:'target' AND c.accepted_at <= c.started_at AND c.started_at <= c.jointly_confirmed_at
  AND o.confirmed_at <= o.invitee_reuse_at AND t.target_invitee_reuse_at IS NOT NULL
  AND o.initiator_reuse_at IS NULL AND t.target_initiator_reuse_at IS NULL
  AND c.strategy_version IS NULL AND c.planner_version IS NULL \gset

SET LOCAL ROLE authenticated;
SELECT public.hpoe_advance(auth.uid(), :'target', 'confirm');
SELECT public.hpoe_change_reusable_outcome(:'target','report_reuse',p_proposal=>:'proposal');
SELECT public.hpoe_change_outcome_transfer(:'transfer','report_reuse');
RESET ROLE;
CREATE FUNCTION pg_temp.require(ok boolean, message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION '%', message; END IF; END;
$$;
SELECT pg_temp.require(EXISTS (
  SELECT FROM public.hpoe_collaboration c JOIN public.hpoe_reusable_outcome o ON o.collaboration_id=c.id
  JOIN public.hpoe_outcome_transfer t ON t.target_collaboration=c.id
  WHERE c.id=:'target' AND c.jointly_confirmed_at=:'joint_time' AND o.invitee_reuse_at=:'reuse_time'
    AND t.target_invitee_reuse_at=:'transfer_reuse_time'
), 'Retry rewrote first-transition timestamps');
UPDATE public.hpoe_collaboration SET phase=phase WHERE id='20000000-0000-4000-8000-000000000001';
SELECT pg_temp.require(EXISTS (SELECT FROM public.hpoe_collaboration WHERE
  id='20000000-0000-4000-8000-000000000001' AND accepted_at IS NULL AND started_at IS NULL AND jointly_confirmed_at IS NULL),
  'Legacy timestamps were invented');
SET LOCAL ROLE authenticated;
SELECT pg_temp.require((SELECT count(*) FROM public.hpoe_learning_consent)=1, 'Own row unavailable');
DELETE FROM public.hpoe_learning_consent;
SELECT pg_temp.require(NOT EXISTS (SELECT FROM public.hpoe_learning_consent), 'Own withdrawal failed');
RESET ROLE;
INSERT INTO public.hpoe_learning_consent (user_id,scope,consent_version,expires_at)
VALUES ('00000000-0000-4000-8000-000000000002','aggregate-evaluation','v1',now()+interval '1 day');
DELETE FROM public.hpoe_opt_in WHERE user_id='00000000-0000-4000-8000-000000000002';
SELECT pg_temp.require(NOT EXISTS (SELECT FROM public.hpoe_learning_consent), 'Opt-out left consent record');
ROLLBACK;
