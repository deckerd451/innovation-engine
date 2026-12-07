-- DISPOSABLE LOCAL DATABASE ONLY. Members and links as they would stand in
-- production before 20261207d, applied after nearify-permissions-prod-baseline.sql
-- and before the migration (so the backfill is tested). Used by run-db-tests.sh.
--   Ann  authorized, linked n-ann, an old check-in at ev0
--   Bo   authorized, linked n-bo
--   Rec  needs_reconfirmation, linked n-rec
--   Rev  revoked (disconnected)
--   Cy   never linked
INSERT INTO public.community (id, user_id, name, skills) VALUES
  ('c0000000-0000-4000-8000-0000000000d1', 'a0000000-0000-4000-8000-0000000000d1', 'Ann Lee', 'python,design'),
  ('c0000000-0000-4000-8000-0000000000d2', 'a0000000-0000-4000-8000-0000000000d2', 'Bo Kim', 'python'),
  ('c0000000-0000-4000-8000-0000000000d3', 'a0000000-0000-4000-8000-0000000000d3', 'Rec Diaz', 'python'),
  ('c0000000-0000-4000-8000-0000000000d4', 'a0000000-0000-4000-8000-0000000000d4', 'Rev Ng', 'python'),
  ('c0000000-0000-4000-8000-0000000000d5', 'a0000000-0000-4000-8000-0000000000d5', 'Cy Fox', 'python');
INSERT INTO public.nearify_identity_map (community_id, nearify_user_id) VALUES
  ('c0000000-0000-4000-8000-0000000000d1', 'n-ann'),
  ('c0000000-0000-4000-8000-0000000000d2', 'n-bo'),
  ('c0000000-0000-4000-8000-0000000000d3', 'n-rec');
INSERT INTO public.community_experience_authorizations (community_id, experience, status, authorized_at, revoked_at) VALUES
  ('c0000000-0000-4000-8000-0000000000d1', 'nearify', 'authorized', now(), NULL),
  ('c0000000-0000-4000-8000-0000000000d2', 'nearify', 'authorized', now(), NULL),
  ('c0000000-0000-4000-8000-0000000000d3', 'nearify', 'needs_reconfirmation', now(), NULL),
  ('c0000000-0000-4000-8000-0000000000d4', 'nearify', 'revoked', now(), now());
INSERT INTO public.nearify_event_presence (community_id, nearify_event_id, event_name, status, is_live) VALUES
  ('c0000000-0000-4000-8000-0000000000d1', 'ev0', 'Old Night', 'joined', false);
INSERT INTO public.interaction_edges (from_user_id, to_user_id, status, meta) VALUES
  ('c0000000-0000-4000-8000-0000000000d1', 'c0000000-0000-4000-8000-0000000000d2', 'suggested', '{"event_id": "ev0", "event_name": "Old Night", "signal_type": "qr_confirmed"}');
