-- DISPOSABLE LOCAL DATABASE ONLY. Minimal tables and a seeded scenario for
-- supabase/sql/reports/nearify_event_outcomes.sql (run-db-tests.sh).
--   Show & Tell (2026-11-01): 6 RSVPs, m6 later withdrew ('left'); 6 members
--   met someone; 4 pairs met
--     m1-m2  met, asked on 11-03, accepted; invited to collaborate 11-10, both
--            confirmed (no confirmation time before 20261205)
--     m1-m3  already connected since October
--     m4-m5  met, asked on 11-20, still pending; invited 11-12, one confirmed
--     m5-m6  met twice (both directions); asked on 12-20, after the 30 days
--   Tiny meetup (2026-12-05): 2 members met, 1 pair -> suppressed
CREATE TABLE public.community (id uuid PRIMARY KEY, user_id uuid, name text, email text);
CREATE TABLE public.nearify_event_presence (community_id uuid, nearify_event_id text, event_name text, event_starts_at timestamptz, status text, created_at timestamptz DEFAULT now());
CREATE TABLE public.interaction_edges (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), from_user_id uuid, to_user_id uuid, status text, type text, created_at timestamptz, meta jsonb);
CREATE TABLE public.connections (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), from_user_id uuid, to_user_id uuid, status text, created_at timestamptz);
CREATE TABLE public.hpoe_collaboration (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), initiator uuid, invitee uuid, phase text, initiator_confirmed boolean, invitee_confirmed boolean, created_at timestamptz);
CREATE TABLE public.hpoe_meeting_origin (collaboration_id uuid, user_id uuid, event_id text, led_to boolean);
INSERT INTO public.community (id, user_id, name, email)
SELECT ('c0000000-0000-4000-8000-00000000000' || n)::uuid, ('a0000000-0000-4000-8000-00000000000' || n)::uuid, 'Member ' || n, 'm' || n || '@example.org'
FROM generate_series(1, 6) n;
INSERT INTO public.nearify_event_presence (community_id, nearify_event_id, event_name, event_starts_at, status)
SELECT ('c0000000-0000-4000-8000-00000000000' || n)::uuid, 'ev-show', 'Show & Tell', '2026-11-01 23:00+00', 'joined' FROM generate_series(1, 6) n;
INSERT INTO public.nearify_event_presence (community_id, nearify_event_id, event_name, event_starts_at, status) VALUES
  ('c0000000-0000-4000-8000-000000000001', 'ev-tiny', 'Tiny meetup', '2026-12-05 23:00+00', 'joined'),
  ('c0000000-0000-4000-8000-000000000002', 'ev-tiny', 'Tiny meetup', '2026-12-05 23:00+00', 'joined');
INSERT INTO public.interaction_edges (from_user_id, to_user_id, status, type, created_at, meta) VALUES
  ('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'accepted', 'qr_confirmed', '2026-11-01 23:30+00', '{"event_id":"ev-show","event_name":"Show & Tell"}'),
  ('c0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000001', 'suggested', 'qr_confirmed', '2026-11-01 23:40+00', '{"event_id":"ev-show","event_name":"Show & Tell"}'),
  ('c0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000005', 'suggested', 'qr_confirmed', '2026-11-01 23:50+00', '{"event_id":"ev-show","event_name":"Show & Tell"}'),
  ('c0000000-0000-4000-8000-000000000005', 'c0000000-0000-4000-8000-000000000006', 'suggested', 'qr_confirmed', '2026-11-01 23:55+00', '{"event_id":"ev-show","event_name":"Show & Tell"}'),
  ('c0000000-0000-4000-8000-000000000006', 'c0000000-0000-4000-8000-000000000005', 'suggested', 'qr_confirmed', '2026-11-02 00:05+00', '{"event_id":"ev-show","event_name":"Show & Tell"}'),
  ('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'suggested', 'qr_confirmed', '2026-12-05 23:30+00', '{"event_id":"ev-tiny","event_name":"Tiny meetup"}');
INSERT INTO public.connections (from_user_id, to_user_id, status, created_at) VALUES
  ('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'accepted', '2026-11-03 12:00+00'),
  ('c0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000001', 'accepted', '2026-10-01 12:00+00'),
  ('c0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000005', 'pending', '2026-11-20 12:00+00'),
  ('c0000000-0000-4000-8000-000000000006', 'c0000000-0000-4000-8000-000000000005', 'pending', '2026-12-20 12:00+00');
INSERT INTO public.hpoe_collaboration (initiator, invitee, phase, initiator_confirmed, invitee_confirmed, created_at) VALUES
  ('a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'started', true, true, '2026-11-10 12:00+00'),
  ('a0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000005', 'started', true, false, '2026-11-12 12:00+00');
UPDATE public.nearify_event_presence SET status = 'left' WHERE community_id = 'c0000000-0000-4000-8000-000000000006' AND nearify_event_id = 'ev-show';
-- "Did meeting at Show & Tell lead to this?": m1 and m2 both say yes about
-- Show & Tell; m4 and m5 both say yes, but about another event, so Show &
-- Tell gets no credit for it.
INSERT INTO public.hpoe_meeting_origin (collaboration_id, user_id, event_id, led_to)
SELECT h.id, u.uid, 'ev-show', true FROM public.hpoe_collaboration h, (VALUES ('a0000000-0000-4000-8000-000000000001'::uuid), ('a0000000-0000-4000-8000-000000000002'::uuid)) u(uid)
WHERE h.initiator = 'a0000000-0000-4000-8000-000000000002';
INSERT INTO public.hpoe_meeting_origin (collaboration_id, user_id, event_id, led_to)
SELECT h.id, u.uid, 'ev-other', true FROM public.hpoe_collaboration h, (VALUES ('a0000000-0000-4000-8000-000000000004'::uuid), ('a0000000-0000-4000-8000-000000000005'::uuid)) u(uid)
WHERE h.initiator = 'a0000000-0000-4000-8000-000000000004';
