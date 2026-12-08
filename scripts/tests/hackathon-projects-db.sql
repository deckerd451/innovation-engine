-- Hackathon projects (20261208_hackathon_projects.sql) on a disposable local
-- database: a project shows only after a team member claims and publishes
-- it, names and messaging are each person's own opt-in, codes are hashed,
-- expire, can be revoked and are rate-limited, and only admins manage codes.
-- Run by scripts/tests/run-db-tests.sh after the fixture and the migration.
\set ON_ERROR_STOP 1
\set admin '10000000-0000-4000-8000-000000000001'
\set ana '10000000-0000-4000-8000-000000000002'
\set ben '10000000-0000-4000-8000-000000000003'
\set cy '10000000-0000-4000-8000-000000000004'
\set dee '10000000-0000-4000-8000-000000000005'
\set eve '10000000-0000-4000-8000-000000000006'

-- Seed: 15 projects, all unpublished, one context-only, no personal fields.
DO $$
BEGIN
  ASSERT (SELECT count(*) FROM public.hackathon_projects) = 15, 'seeded 15 projects';
  ASSERT (SELECT count(*) FROM public.hackathon_projects WHERE published_at IS NOT NULL) = 0, 'none published';
  ASSERT (SELECT count(*) FROM public.hackathon_projects WHERE context_only) = 1, 'one context-only project';
  ASSERT NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
    AND table_name LIKE 'hackathon%' AND column_name ~ '(email|school|phone|code$)'), 'no personal or plain-code columns';
  PERFORM set_config('test.project', (SELECT id::text FROM public.hackathon_projects WHERE NOT context_only ORDER BY title LIMIT 1), false);
  PERFORM set_config('test.other', (SELECT id::text FROM public.hackathon_projects WHERE NOT context_only ORDER BY title DESC LIMIT 1), false);
END $$;

-- Visitors: no table, no function.
BEGIN;
SET LOCAL ROLE anon;
DO $$
BEGIN
  BEGIN PERFORM 1 FROM public.hackathon_projects; RAISE EXCEPTION 'anon read projects';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM * FROM public.published_hackathon_projects(); RAISE EXCEPTION 'anon ran published_hackathon_projects';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM * FROM public.claim_hackathon_project('X'); RAISE EXCEPTION 'anon ran claim';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
COMMIT;

-- Members never read the tables directly; nothing is published yet.
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :'cy', true);
DO $$
BEGIN
  BEGIN PERFORM 1 FROM public.hackathon_projects; RAISE EXCEPTION 'member read projects';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM 1 FROM public.hackathon_project_claims; RAISE EXCEPTION 'member read claims';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM 1 FROM public.hackathon_project_claim_codes; RAISE EXCEPTION 'member read codes';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN INSERT INTO public.hackathon_project_claims (project_id, member_id)
    VALUES (current_setting('test.project')::uuid, 'a0000000-0000-4000-8000-000000000004');
    RAISE EXCEPTION 'member inserted a claim directly';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  ASSERT (SELECT count(*) FROM public.published_hackathon_projects()) = 0, 'nothing published before a claim';
  BEGIN PERFORM * FROM public.admin_create_hackathon_claim_code(current_setting('test.project')::uuid);
    RAISE EXCEPTION 'a member created a code';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM * FROM public.admin_hackathon_projects(); RAISE EXCEPTION 'a member listed admin projects';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.admin_unpublish_hackathon_project(current_setting('test.project')::uuid);
    RAISE EXCEPTION 'a member unpublished';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
COMMIT;

-- A disabled admin is no admin.
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :'dee', true);
DO $$
BEGIN
  BEGIN PERFORM * FROM public.admin_create_hackathon_claim_code(current_setting('test.project')::uuid);
    RAISE EXCEPTION 'a disabled admin created a code';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  ASSERT (SELECT outcome FROM public.claim_hackathon_project('ANY')) = 'not_signed_in', 'a disabled member cannot claim';
END $$;
COMMIT;

-- The admin creates a code: shown once, stored as a hash.
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :'admin', true);
DO $$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM public.admin_create_hackathon_claim_code(current_setting('test.project')::uuid);
  ASSERT r.code ~ '^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$', 'code format ' || r.code;
  ASSERT r.expires_at > now() + interval '89 days' AND r.expires_at < now() + interval '91 days', '90-day expiry';
  PERFORM set_config('test.code', r.code, false);
  BEGIN PERFORM * FROM public.admin_create_hackathon_claim_code(current_setting('test.project')::uuid, 0);
    RAISE EXCEPTION 'a 0-day code was accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  ASSERT (SELECT code_state FROM public.admin_hackathon_projects() WHERE id = current_setting('test.project')::uuid) = 'active', 'code active';
END $$;
COMMIT;
DO $$
BEGIN
  ASSERT (SELECT code_hash FROM public.hackathon_project_claim_codes WHERE project_id = current_setting('test.project')::uuid)
       <> convert_to(current_setting('test.code'), 'UTF8'), 'the code is not stored as itself';
END $$;

-- A wrong code says only "invalid"; the right code claims, in any case or spacing.
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :'ana', true);
DO $$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM public.claim_hackathon_project('AAAA-BBBB-CCCC');
  ASSERT r.outcome = 'invalid' AND r.project_id IS NULL, 'wrong code is invalid';
  SELECT * INTO r FROM public.claim_hackathon_project(lower(replace(current_setting('test.code'), '-', ' ')));
  ASSERT r.outcome = 'claimed' AND r.project_id = current_setting('test.project')::uuid, 'claimed with the code';
  SELECT * INTO r FROM public.claim_hackathon_project(current_setting('test.code'));
  ASSERT r.outcome = 'claimed', 'claiming twice is fine';
  ASSERT (SELECT count(*) FROM public.my_hackathon_projects()) = 1, 'one claim, not two';
  ASSERT (SELECT NOT published AND NOT show_name AND NOT allow_messages AND status = 'unknown'
            FROM public.my_hackathon_projects()), 'everything off by default';
END $$;
COMMIT;
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :'ben', true);
DO $$
BEGIN
  ASSERT (SELECT outcome FROM public.claim_hackathon_project(current_setting('test.code'))) = 'claimed', 'teammate claims too';
  ASSERT (SELECT teammates FROM public.my_hackathon_projects()) = '[{"name": "Ana Team"}]'::jsonb, 'teammates see each other';
END $$;
COMMIT;

-- Ten attempts an hour, then even the right code is refused.
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :'cy', true);
DO $$
BEGIN
  FOR i IN 1..10 LOOP
    ASSERT (SELECT outcome FROM public.claim_hackathon_project('WRONG' || i)) = 'invalid', 'attempt ' || i;
  END LOOP;
  ASSERT (SELECT outcome FROM public.claim_hackathon_project(current_setting('test.code'))) = 'rate_limited', 'rate limited';
  ASSERT (SELECT count(*) FROM public.my_hackathon_projects()) = 0, 'outsider claimed nothing';
  BEGIN PERFORM public.set_hackathon_project_choices(current_setting('test.project')::uuid, p_publish => true);
    RAISE EXCEPTION 'an outsider published';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
COMMIT;
-- An hour later the limit lifts.
UPDATE public.hackathon_claim_attempts SET attempted_at = now() - interval '61 minutes';

-- Ana publishes and sets the status; her name and messages stay off.
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :'ana', true);
DO $$
BEGIN
  PERFORM public.set_hackathon_project_choices(current_setting('test.project')::uuid, p_publish => true, p_status => 'open_to_help');
  BEGIN PERFORM public.set_hackathon_project_choices(current_setting('test.project')::uuid, p_status => 'famous');
    RAISE EXCEPTION 'unknown status accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.set_hackathon_project_choices(current_setting('test.project')::uuid, p_team_summary => 'Too short');
    RAISE EXCEPTION 'a too-short summary was accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM public.set_hackathon_project_choices(current_setting('test.project')::uuid,
    p_team_summary => '  We map flood-prone streets so neighbors can plan routes.  ');
END $$;
COMMIT;

BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :'cy', true);
DO $$
DECLARE r record;
BEGIN
  ASSERT (SELECT count(*) FROM public.published_hackathon_projects()) = 1, 'one published project';
  SELECT * INTO r FROM public.published_hackathon_projects();
  ASSERT r.id = current_setting('test.project')::uuid AND r.status = 'open_to_help', 'published with its status';
  ASSERT r.summary = 'We map flood-prone streets so neighbors can plan routes.', 'team summary, trimmed';
  ASSERT r.team = '[]'::jsonb AND NOT r.can_message, 'no names and no messaging without opt-in';
  ASSERT (SELECT count(*) FROM public.hackathon_team_contacts(current_setting('test.project')::uuid)) = 0, 'no contacts';
END $$;
COMMIT;

-- Names and messaging are each person's own choice.
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :'ana', true);
SELECT public.set_hackathon_project_choices(current_setting('test.project')::uuid, p_show_name => true);
COMMIT;
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :'ben', true);
SELECT public.set_hackathon_project_choices(current_setting('test.project')::uuid, p_allow_messages => true);
COMMIT;
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :'cy', true);
DO $$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM public.published_hackathon_projects();
  ASSERT r.team = '[{"name": "Ana Team"}]'::jsonb, 'only Ana, who chose to show her name: ' || r.team::text;
  ASSERT r.can_message, 'someone allows messages';
  ASSERT (SELECT array_agg(name) FROM public.hackathon_team_contacts(current_setting('test.project')::uuid)) = ARRAY['Ben Team'],
    'contacts are only those who allow messages';
  ASSERT (SELECT count(*) FROM public.hackathon_team_contacts(current_setting('test.other')::uuid)) = 0, 'no contacts for an unpublished project';
END $$;
COMMIT;

-- A hidden member's name is never listed, even when they chose to show it.
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :'eve', true);
DO $$
BEGIN
  ASSERT (SELECT outcome FROM public.claim_hackathon_project(current_setting('test.code'))) = 'claimed', 'Eve claims';
  PERFORM public.set_hackathon_project_choices(current_setting('test.project')::uuid, p_show_name => true);
  ASSERT (SELECT team FROM public.published_hackathon_projects()) = '[{"name": "Ana Team"}]'::jsonb, 'hidden member not listed';
END $$;
COMMIT;
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :'ben', true);
DO $$
BEGIN
  ASSERT (SELECT teammates FROM public.my_hackathon_projects()) = '[{"name": "Ana Team"}]'::jsonb,
    'a hidden teammate is not named to the team either: ' || (SELECT teammates FROM public.my_hackathon_projects())::text;
END $$;
COMMIT;
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :'eve', true);
DO $$
BEGIN
  PERFORM public.withdraw_hackathon_project_claim(current_setting('test.project')::uuid);
  ASSERT (SELECT count(*) FROM public.my_hackathon_projects()) = 0, 'Eve withdrew';
END $$;
COMMIT;

-- Withdrawing removes the claim at once; the last claimer leaving unpublishes.
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :'ana', true);
SELECT public.withdraw_hackathon_project_claim(current_setting('test.project')::uuid);
DO $$
BEGIN
  ASSERT (SELECT team FROM public.published_hackathon_projects()) = '[]'::jsonb, 'Ana''s name gone at once';
  ASSERT (SELECT count(*) FROM public.published_hackathon_projects()) = 1, 'still published while Ben remains';
END $$;
COMMIT;
DO $$
BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM public.hackathon_project_claims
                      WHERE member_id = 'a0000000-0000-4000-8000-000000000002'), 'Ana''s claim row is deleted, not kept';
END $$;
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :'ben', true);
SELECT public.withdraw_hackathon_project_claim(current_setting('test.project')::uuid);
DO $$
BEGIN
  ASSERT (SELECT count(*) FROM public.published_hackathon_projects()) = 0, 'unpublished when the last claimer leaves';
END $$;
COMMIT;

-- Revoked and expired codes stop working; admins unpublish and remove claims.
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :'ana', true);
DO $$
BEGIN
  ASSERT (SELECT outcome FROM public.claim_hackathon_project(current_setting('test.code'))) = 'claimed', 'Ana claims again';
  PERFORM public.set_hackathon_project_choices(current_setting('test.project')::uuid, p_publish => true);
END $$;
COMMIT;
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :'admin', true);
DO $$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM public.admin_hackathon_projects() WHERE id = current_setting('test.project')::uuid;
  ASSERT r.published AND jsonb_array_length(r.claimers) = 1 AND r.claimers->0->>'name' = 'Ana Team', 'admin sees the claimer';
  PERFORM public.admin_unpublish_hackathon_project(current_setting('test.project')::uuid);
  ASSERT NOT (SELECT published FROM public.admin_hackathon_projects() WHERE id = current_setting('test.project')::uuid), 'admin unpublished';
  PERFORM public.admin_remove_hackathon_claim(current_setting('test.project')::uuid, 'a0000000-0000-4000-8000-000000000002');
  ASSERT jsonb_array_length((SELECT claimers FROM public.admin_hackathon_projects() WHERE id = current_setting('test.project')::uuid)) = 0, 'claim removed';
  PERFORM public.admin_revoke_hackathon_claim_code(current_setting('test.project')::uuid);
  ASSERT (SELECT code_state FROM public.admin_hackathon_projects() WHERE id = current_setting('test.project')::uuid) = 'revoked', 'revoked';
  SELECT * INTO r FROM public.admin_create_hackathon_claim_code(current_setting('test.other')::uuid, 30);
  PERFORM set_config('test.other_code', r.code, false);
END $$;
COMMIT;
UPDATE public.hackathon_project_claim_codes SET expires_at = now() - interval '1 second'
 WHERE project_id = current_setting('test.other')::uuid;
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :'ana', true);
DO $$
BEGIN
  ASSERT (SELECT outcome FROM public.claim_hackathon_project(current_setting('test.code'))) = 'invalid', 'revoked code refused';
  ASSERT (SELECT outcome FROM public.claim_hackathon_project(current_setting('test.other_code'))) = 'invalid', 'expired code refused';
  ASSERT (SELECT count(*) FROM public.my_hackathon_projects()) = 0, 'nothing claimed';
END $$;
COMMIT;

\echo 'hackathon projects: seed, visitors, direct reads, admin gate, hashed codes, claim, rate limit, opt-in names and messaging, hidden members, withdrawal, revoke, expiry, admin unpublish and removal: ok'
