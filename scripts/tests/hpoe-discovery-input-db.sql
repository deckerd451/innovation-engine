BEGIN;
INSERT INTO auth.users SELECT ('00000000-0000-4000-8000-00000000000' || n)::uuid FROM generate_series(1,4) n;
INSERT INTO public.hpoe_audience SELECT id FROM auth.users;
INSERT INTO public.hpoe_opt_in SELECT id FROM auth.users;
INSERT INTO public.community (id,user_id,name,skills)
SELECT ('10000000-0000-4000-8000-00000000000' || n)::uuid,
  ('00000000-0000-4000-8000-00000000000' || n)::uuid,'Synthetic member',
  CASE WHEN n=1 THEN ARRAY['teaching'] ELSE ARRAY['planning'] END
FROM generate_series(1,4) n;
INSERT INTO public.connections VALUES
 ('10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','accepted');
INSERT INTO public.hpoe_collaboration (id, initiator, invitee, recipe, phase, initiator_confirmed, invitee_confirmed, created_at) VALUES
 ('20000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003','garden','started',true,true,now()-interval '1 day'),
 ('20000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','workshop','accepted',false,false,now());
INSERT INTO public.hpoe_reusable_outcome (collaboration_id, proposal_id, proposer, kind, description, confirmed)
VALUES ('20000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001',
 '00000000-0000-4000-8000-000000000001','asset','Sensitive description must not enter discovery snapshot',true);
INSERT INTO public.hpoe_outcome_transfer (id, source_collaboration, source_proposal, target_collaboration, proposer, source_confirmed)
VALUES ('40000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',
 '30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002',
 '00000000-0000-4000-8000-000000000001',true);

SET LOCAL ROLE anon;
DO $$ BEGIN
  IF has_function_privilege('public.hpoe_get_discovery_input(uuid)','EXECUTE') OR
    has_function_privilege('public.hpoe_change_discovery_input(uuid,text,jsonb,uuid,timestamptz)','EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous discovery access';
  END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  target uuid := '20000000-0000-4000-8000-000000000002';
  source uuid := '20000000-0000-4000-8000-000000000001';
  input jsonb := '{"aspiration":"Fictional lesson","outputs":["lesson"],"capabilities":["teaching"],
    "resources":["worksheet"],"availableResources":["room"],"constraints":{"maxMinutes":20},
    "steps":[{"action":"Try worksheet","requires":["worksheet"],"capabilities":["teaching"],"produces":"lesson","minutes":10}],
    "outcomeResources":[{"kind":"worksheet","transferId":"40000000-0000-4000-8000-000000000001"}]}';
  first uuid; second uuid;
BEGIN
  IF has_table_privilege('public.hpoe_discovery_input','SELECT,INSERT,UPDATE,DELETE') THEN
    RAISE EXCEPTION 'Direct discovery access';
  END IF;
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
  BEGIN
    PERFORM public.hpoe_change_discovery_input(source,'publish',input,NULL,now()+interval '1 day');
    RAISE EXCEPTION 'Out-of-scope evidence accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.hpoe_change_discovery_input(target,'publish',input || '{"unknown":"ignored"}',NULL,now()+interval '1 day');
    RAISE EXCEPTION 'Unknown key accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  first := public.hpoe_change_discovery_input(target,'publish',input,NULL,now()+interval '1 day');
  BEGIN
    PERFORM public.hpoe_change_discovery_input(target,'approve',NULL,first);
    RAISE EXCEPTION 'Self approval';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',true);
  IF EXISTS (SELECT FROM public.hpoe_get_discovery_input(target)) THEN RAISE EXCEPTION 'Cross-pair read'; END IF;
  BEGIN
    PERFORM public.hpoe_change_discovery_input(target,'withdraw',NULL,first);
    RAISE EXCEPTION 'Cross-pair withdrawal';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
  IF NOT EXISTS (SELECT FROM public.hpoe_get_discovery_input(target) d WHERE NOT own_input AND approved_at IS NULL
    AND scoped_outcomes->0->>'kind' = 'worksheet' AND NOT (d.input ? 'outcomeResources')
    AND participant_capabilities @> '[{"own":false,"skills":["teaching"]}]') THEN
    RAISE EXCEPTION 'Safe review projection missing';
  END IF;
  IF EXISTS (SELECT FROM public.hpoe_get_discovery_input(target) d WHERE row_to_json(d)::text LIKE '%Sensitive description%' OR row_to_json(d)::text LIKE '%Synthetic member%') THEN
    RAISE EXCEPTION 'Source description leaked to discovery snapshot';
  END IF;
  PERFORM public.hpoe_change_discovery_input(target,'approve',NULL,first);
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
  second := public.hpoe_change_discovery_input(target,'publish',input,first,now()+interval '1 day');
  IF first = second OR EXISTS (SELECT FROM public.hpoe_get_discovery_input(target) WHERE approved_at IS NOT NULL)
    THEN RAISE EXCEPTION 'Old approval carried across revisions'; END IF;
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
  BEGIN
    PERFORM public.hpoe_change_discovery_input(target,'approve',NULL,first);
    RAISE EXCEPTION 'Stale approval accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM public.hpoe_change_discovery_input(target,'approve',NULL,second);
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
  PERFORM public.hpoe_change_reusable_outcome(source,'withdraw');
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
  IF EXISTS (SELECT FROM public.hpoe_get_discovery_input(target) WHERE scoped_outcomes <> '[]'::jsonb) THEN
    RAISE EXCEPTION 'Withdrawn outcome survives in snapshot';
  END IF;
  PERFORM public.hpoe_change_discovery_input(target,'withdraw',NULL,second);
  IF EXISTS (SELECT FROM public.hpoe_get_discovery_input(target)) THEN RAISE EXCEPTION 'Plan withdrawal failed'; END IF;
END $$;
RESET ROLE;
UPDATE public.hpoe_collaboration SET phase = 'accepted' WHERE id = '20000000-0000-4000-8000-000000000002';
INSERT INTO public.hpoe_discovery_input(collaboration_id,author,input,published_at,expires_at)
VALUES ('20000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001',
  '{"aspiration":"expired private plan"}',now()-interval '2 days',now()-interval '1 day');
DELETE FROM public.hpoe_audience WHERE user_id = '00000000-0000-4000-8000-000000000001';
SET LOCAL ROLE authenticated;
DO $$
DECLARE target uuid := '20000000-0000-4000-8000-000000000002'; expired uuid;
BEGIN
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
  SELECT revision INTO STRICT expired FROM public.hpoe_get_discovery_input(target)
  WHERE input IS NULL AND approved_at IS NULL AND scoped_outcomes = '[]'::jsonb
    AND participant_capabilities = '[]'::jsonb;
  PERFORM public.hpoe_change_discovery_input(target,'withdraw',NULL,expired);
  IF EXISTS (SELECT FROM public.hpoe_get_discovery_input(target)) THEN
    RAISE EXCEPTION 'Withdrawal-only projection did not remove plan';
  END IF;
END $$;
RESET ROLE;
ROLLBACK;
