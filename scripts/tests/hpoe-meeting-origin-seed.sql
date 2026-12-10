-- DISPOSABLE LOCAL DATABASE ONLY. Seed for 20261210c_hpoe_meeting_origin
-- (run-db-tests.sh), after the minimal bootstrap, the HPOE bootstrap and
-- 20261128. Members c1..c6 (accounts ...01..06), all in the audience, opted
-- in and connected to each other. Nearify tables are minimal (production's
-- columns used here).
CREATE TABLE public.interaction_edges (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), from_user_id uuid NOT NULL, to_user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), status text NOT NULL DEFAULT 'suggested', type text NOT NULL DEFAULT 'qr_confirmed', meta jsonb NOT NULL DEFAULT '{}');
CREATE TABLE public.community_experience_authorizations (community_id uuid NOT NULL, experience text NOT NULL, status text NOT NULL,
  share_presence boolean NOT NULL DEFAULT false, use_context boolean NOT NULL DEFAULT false, discoverable boolean NOT NULL DEFAULT false);
INSERT INTO auth.users SELECT ('00000000-0000-4000-8000-00000000000' || n)::uuid FROM generate_series(1, 6) n;
INSERT INTO public.community (id, user_id, name, skills, is_hidden, is_disabled)
SELECT ('10000000-0000-4000-8000-00000000000' || n)::uuid, ('00000000-0000-4000-8000-00000000000' || n)::uuid, 'Synthetic ' || n, ARRAY['gardening'], false, false
FROM generate_series(1, 6) n;
INSERT INTO public.connections SELECT ('10000000-0000-4000-8000-00000000000' || a)::uuid, ('10000000-0000-4000-8000-00000000000' || b)::uuid, 'accepted'
FROM generate_series(1, 6) a, generate_series(1, 6) b WHERE a < b;
INSERT INTO public.hpoe_audience SELECT id FROM auth.users;
INSERT INTO public.hpoe_opt_in SELECT id FROM auth.users;
-- Nearify: everyone authorized and discoverable; all share their activity
-- except member 4 (linked, not sharing).
INSERT INTO public.community_experience_authorizations (community_id, experience, status, share_presence, discoverable)
SELECT ('10000000-0000-4000-8000-00000000000' || n)::uuid, 'nearify', 'authorized', n <> 4, true FROM generate_series(1, 6) n;
-- Production's member resolution; nearify_encounter_visible itself is loaded
-- by the runner from 20261210_nearify_encounter_rules.sql, byte for byte.
CREATE OR REPLACE FUNCTION public.authz_current_member_id()
 RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT c.id FROM community c WHERE c.user_id = auth.uid() LIMIT 1
$function$;
-- Collaborations (A: 1-2, B: 1-3, C: 2-4, D: 3-5 one-sided, E: 5-6).
INSERT INTO public.hpoe_collaboration (id, initiator, invitee, recipe, phase, initiator_confirmed, invitee_confirmed, created_at) VALUES
  ('c0000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', 'garden', 'started', true, true, '2026-12-01 12:00+00'),
  ('c0000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000003', 'workshop', 'started', true, true, '2026-12-01 12:00+00'),
  ('c0000000-0000-4000-8000-00000000000c', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000004', 'garden', 'started', true, true, '2026-12-01 12:00+00'),
  ('c0000000-0000-4000-8000-00000000000d', '00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000005', 'garden', 'started', true, false, '2026-12-01 12:00+00'),
  ('c0000000-0000-4000-8000-00000000000e', '00000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000006', 'garden', 'started', true, true, '2026-12-01 12:00+00');
-- Encounters: A met before (twice; the latest names the event), B only after,
-- C before (but 4 does not share), D before, E before but blocked, and one
-- with no event for A that must not be used.
INSERT INTO public.interaction_edges (from_user_id, to_user_id, created_at, status, meta) VALUES
  ('10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002', '2026-10-01 23:00+00', 'suggested', '{"event_id":"ev0","event_name":"October meetup"}'),
  ('10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', '2026-11-20 23:00+00', 'accepted', '{"event_id":"ev1","event_name":"Show & Tell"}'),
  ('10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002', '2026-11-25 23:00+00', 'suggested', '{"signal_type":"proximity"}'),
  ('10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000003', '2026-12-05 23:00+00', 'suggested', '{"event_id":"ev2","event_name":"December"}'),
  ('10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000004', '2026-11-20 23:00+00', 'suggested', '{"event_id":"ev1","event_name":"Show & Tell"}'),
  ('10000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000005', '2026-11-20 23:00+00', 'suggested', '{"event_id":"ev1","event_name":"Show & Tell"}'),
  ('10000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000006', '2026-11-20 23:00+00', 'blocked', '{"event_id":"ev1","event_name":"Show & Tell"}');
