-- Separate Nearify permissions (20261207d), against PostgreSQL (disposable
-- local database). Run by scripts/tests/run-db-tests.sh after
-- nearify-permissions-prod-baseline.sql, nearify-permissions-seed.sql and the
-- migration. Must FAIL before the migration. All rows roll back.
\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
BEGIN;

CREATE OR REPLACE FUNCTION pg_temp.eq(p_actual bigint, p_expected bigint, p_label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'FAILED: % (expected %, got %)', p_label, p_expected, p_actual;
  END IF;
END $$;
CREATE TEMP TABLE got (n serial, who text, r jsonb) ON COMMIT DROP;
GRANT ALL ON got TO authenticated;
GRANT USAGE ON SEQUENCE got_n_seq TO authenticated;
-- as(member) then a call: rows land in got under that label.
CREATE OR REPLACE FUNCTION pg_temp.as_member(p_user text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_user, true);
END $$;
CREATE OR REPLACE FUNCTION pg_temp.last(p_who text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT r FROM got WHERE who = p_who ORDER BY n DESC LIMIT 1 $$;

\set ann 'a0000000-0000-4000-8000-0000000000d1'
\set bo  'a0000000-0000-4000-8000-0000000000d2'
\set rec 'a0000000-0000-4000-8000-0000000000d3'
\set rev 'a0000000-0000-4000-8000-0000000000d4'
\set cy  'a0000000-0000-4000-8000-0000000000d5'

-- Backfill: existing links keep "use my profile", nothing else, unconfirmed.
SELECT pg_temp.eq((SELECT count(*) FROM public.community_experience_authorizations
  WHERE status IN ('authorized','needs_reconfirmation') AND use_context AND NOT share_presence AND NOT discoverable AND choices_confirmed_at IS NULL), 3,
  'existing links keep use_context only, unconfirmed');
SELECT pg_temp.eq((SELECT count(*) FROM public.community_experience_authorizations WHERE status = 'revoked' AND NOT use_context), 1,
  'a disconnected member gets nothing');
SELECT pg_temp.eq((SELECT count(*) FROM public.nearify_event_presence), 1, 'existing check-ins are kept by the migration');

-- Ann reads her choices.
SELECT pg_temp.as_member(:'ann');
SET LOCAL ROLE authenticated;
INSERT INTO got (who, r) SELECT 'ann-perm', public.get_nearify_permissions();
RESET ROLE;
SELECT pg_temp.eq((SELECT count(*) FROM got WHERE who = 'ann-perm' AND r->>'status' = 'authorized' AND (r->>'use_context')::boolean
  AND NOT (r->>'share_presence')::boolean AND NOT (r->>'discoverable')::boolean AND NOT (r->>'choices_confirmed')::boolean), 1, 'Ann sees her choices');

-- Sharing off: no new check-in, no live; "left" still closes an old one.
SET LOCAL ROLE authenticated;
INSERT INTO got (who, r) SELECT 'ann-join', public.ingest_nearify_event_presence('ev1', 'Hack Night', NULL, 'joined');
INSERT INTO got (who, r) SELECT 'ann-live', public.set_nearify_event_live_presence('ev1', 'Hack Night', NULL, true);
INSERT INTO got (who, r) SELECT 'ann-left', public.ingest_nearify_event_presence('ev0', 'Old Night', NULL, 'left');
RESET ROLE;
SELECT pg_temp.eq((SELECT count(*) FROM public.nearify_event_presence WHERE nearify_event_id = 'ev1'), 0, 'no check-in is stored while sharing is off');
SELECT pg_temp.eq((SELECT count(*) FROM public.nearify_event_presence WHERE nearify_event_id = 'ev0' AND status = 'left'), 1, 'a left signal still closes an old check-in');

-- People you met needs the viewer's sharing.
SELECT pg_temp.as_member(:'bo');
SET LOCAL ROLE authenticated;
INSERT INTO got (who, r) SELECT 'bo-peers-off', public.get_nearify_event_peers();
RESET ROLE;
SELECT pg_temp.eq(jsonb_array_length(pg_temp.last('bo-peers-off')->'events'), 0, 'People you met is empty while the viewer does not share');

-- Members choose. Members cannot write the table directly.
SELECT pg_temp.as_member(:'ann');
SET LOCAL ROLE authenticated;
INSERT INTO got (who, r) SELECT 'ann-set', public.set_nearify_permissions(true, NULL, true);
RESET ROLE;
SELECT pg_temp.eq((SELECT count(*) FROM got WHERE who = 'ann-set' AND (r->>'share_presence')::boolean AND (r->>'use_context')::boolean
  AND (r->>'discoverable')::boolean AND (r->>'choices_confirmed')::boolean), 1, 'Ann turns on sharing and being shown; use_context unchanged');
DO $$ BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-0000000000d2', true);
  SET LOCAL ROLE authenticated;
  BEGIN
    UPDATE public.community_experience_authorizations SET discoverable = true;
    RAISE EXCEPTION 'NOT DENIED: member writes their permissions directly';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RESET ROLE;
END $$;
SELECT pg_temp.as_member(:'bo');
SET LOCAL ROLE authenticated;
INSERT INTO got (who, r) SELECT 'bo-set', public.set_nearify_permissions(true, NULL, NULL);
RESET ROLE;

-- Sharing on: check-ins and live are stored.
SELECT pg_temp.as_member(:'ann');
SET LOCAL ROLE authenticated;
INSERT INTO got (who, r) SELECT 'ann-join2', public.ingest_nearify_event_presence('ev1', 'Hack Night', NULL, 'joined');
INSERT INTO got (who, r) SELECT 'ann-live2', public.set_nearify_event_live_presence('ev1', 'Hack Night', NULL, true);
RESET ROLE;
SELECT pg_temp.as_member(:'bo');
SET LOCAL ROLE authenticated;
INSERT INTO got (who, r) SELECT 'bo-join', public.ingest_nearify_event_presence('ev1', 'Hack Night', NULL, 'joined');
INSERT INTO got (who, r) SELECT 'bo-live', public.set_nearify_event_live_presence('ev1', 'Hack Night', NULL, true);
RESET ROLE;
SELECT pg_temp.eq((SELECT count(*) FROM public.nearify_event_presence WHERE nearify_event_id = 'ev1' AND is_live), 2, 'with sharing on, both are checked in live');

-- Bo (sharing, using context, not shown) sees Ann (shown) everywhere.
SELECT pg_temp.as_member(:'bo');
SET LOCAL ROLE authenticated;
INSERT INTO got (who, r) SELECT 'bo-recs', public.get_nearify_event_recommendations('ev1', 3);
INSERT INTO got (who, r) SELECT 'bo-signals', public.get_nearify_live_attendee_signals(ARRAY['n-ann']);
INSERT INTO got (who, r) SELECT 'bo-enrich', public.get_nearify_relationship_enrichment(ARRAY['n-ann']);
INSERT INTO got (who, r) SELECT 'bo-peers', public.get_nearify_event_peers();
RESET ROLE;
SELECT pg_temp.eq(jsonb_array_length(pg_temp.last('bo-recs')->'recommendations'), 1, 'Bo is recommended Ann, who chose to be shown');
SELECT pg_temp.eq((SELECT count(*) FROM jsonb_object_keys(pg_temp.last('bo-signals')->'signals') k WHERE k = 'n-ann'), 1, 'live signals include Ann');
SELECT pg_temp.eq((SELECT count(*) FROM jsonb_object_keys(pg_temp.last('bo-enrich')->'enrichment') k WHERE k = 'n-ann'), 1, 'enrichment includes Ann');
SELECT pg_temp.eq((SELECT count(*) FROM jsonb_path_query(pg_temp.last('bo-peers'), '$.events[*].peers[*]')), 1, 'Bo sees Ann in People you met');

-- Ann (shown) does not see Bo (not shown).
SELECT pg_temp.as_member(:'ann');
SET LOCAL ROLE authenticated;
INSERT INTO got (who, r) SELECT 'ann-recs', public.get_nearify_event_recommendations('ev1', 3);
INSERT INTO got (who, r) SELECT 'ann-signals', public.get_nearify_live_attendee_signals(ARRAY['n-bo']);
INSERT INTO got (who, r) SELECT 'ann-enrich', public.get_nearify_relationship_enrichment(ARRAY['n-bo']);
INSERT INTO got (who, r) SELECT 'ann-between', public.get_nearify_between_intelligence(ARRAY['n-bo']);
INSERT INTO got (who, r) SELECT 'ann-peers', public.get_nearify_event_peers();
RESET ROLE;
SELECT pg_temp.eq(jsonb_array_length(pg_temp.last('ann-recs')->'recommendations'), 0, 'Bo, not shown, is not recommended');
SELECT pg_temp.eq((SELECT count(*) FROM jsonb_object_keys(pg_temp.last('ann-signals')->'signals')), 0, 'Bo is not in live signals');
SELECT pg_temp.eq((SELECT count(*) FROM jsonb_object_keys(pg_temp.last('ann-enrich')->'enrichment')), 0, 'Bo is not in enrichment');
SELECT pg_temp.eq((SELECT count(*) FROM got WHERE who = 'ann-between' AND r::text ~ 'n-bo'), 0, 'Bo is not in between-events intelligence');
SELECT pg_temp.eq((SELECT count(*) FROM jsonb_path_query(pg_temp.last('ann-peers'), '$.events[*].peers[*]')), 0, 'Bo is not in Ann''s People you met');

-- Bo stops using his profile: his recommendations, signals, enrichment and
-- between-events go quiet; Ann is still shown to others.
SELECT pg_temp.as_member(:'bo');
SET LOCAL ROLE authenticated;
INSERT INTO got (who, r) SELECT 'bo-ctx-off', public.set_nearify_permissions(NULL, false, NULL);
INSERT INTO got (who, r) SELECT 'bo-recs2', public.get_nearify_event_recommendations('ev1', 3);
INSERT INTO got (who, r) SELECT 'bo-signals2', public.get_nearify_live_attendee_signals(ARRAY['n-ann']);
INSERT INTO got (who, r) SELECT 'bo-enrich2', public.get_nearify_relationship_enrichment(ARRAY['n-ann']);
INSERT INTO got (who, r) SELECT 'bo-between2', public.get_nearify_between_intelligence(ARRAY['n-ann']);
RESET ROLE;
SELECT pg_temp.eq(jsonb_array_length(pg_temp.last('bo-recs2')->'recommendations'), 0, 'no recommendations without use_context');
SELECT pg_temp.eq((SELECT count(*) FROM jsonb_object_keys(pg_temp.last('bo-signals2')->'signals')), 0, 'no live signals without use_context');
SELECT pg_temp.eq((SELECT count(*) FROM jsonb_object_keys(pg_temp.last('bo-enrich2')->'enrichment')), 0, 'no enrichment without use_context');
SELECT pg_temp.eq((SELECT count(*) FROM got WHERE who = 'bo-between2' AND r::text ~ 'n-ann'), 0, 'no between-events intelligence without use_context');

-- Recommendations also need the viewer's own sharing.
SELECT pg_temp.as_member(:'bo');
SET LOCAL ROLE authenticated;
INSERT INTO got (who, r) SELECT 'bo-ctx-on', public.set_nearify_permissions(NULL, true, NULL);
RESET ROLE;
UPDATE public.community_experience_authorizations SET share_presence = false WHERE community_id = 'c0000000-0000-4000-8000-0000000000d2';
SET LOCAL ROLE authenticated;
INSERT INTO got (who, r) SELECT 'bo-recs3', public.get_nearify_event_recommendations('ev1', 3);
RESET ROLE;
SELECT pg_temp.eq(jsonb_array_length(pg_temp.last('bo-recs3')->'recommendations'), 0, 'no recommendations while the viewer does not share');

-- Turning sharing off deletes the member's own check-ins.
SELECT pg_temp.as_member(:'ann');
SET LOCAL ROLE authenticated;
INSERT INTO got (who, r) SELECT 'ann-share-off', public.set_nearify_permissions(false, NULL, NULL);
RESET ROLE;
SELECT pg_temp.eq((pg_temp.last('ann-share-off')->>'presence_removed')::int, 2, 'turning sharing off removes both of Ann''s check-ins');
SELECT pg_temp.eq((SELECT count(*) FROM public.nearify_event_presence WHERE community_id = 'c0000000-0000-4000-8000-0000000000d1'), 0, 'Ann has no check-ins left');
SELECT pg_temp.eq((SELECT count(*) FROM public.nearify_event_presence WHERE community_id = 'c0000000-0000-4000-8000-0000000000d2'), 1, 'Bo''s check-in is kept');

-- Only while connected.
SELECT pg_temp.as_member(:'rev');
SET LOCAL ROLE authenticated;
INSERT INTO got (who, r) SELECT 'rev-set', public.set_nearify_permissions(true, true, true);
RESET ROLE;
SELECT pg_temp.as_member(:'rec');
SET LOCAL ROLE authenticated;
INSERT INTO got (who, r) SELECT 'rec-set', public.set_nearify_permissions(NULL, NULL, true);
RESET ROLE;
SELECT pg_temp.eq((SELECT count(*) FROM got WHERE who = 'rev-set' AND r->>'error' = 'Nearify is not connected'), 1, 'a disconnected member cannot turn anything on');
SELECT pg_temp.eq((SELECT count(*) FROM public.community_experience_authorizations WHERE community_id = 'c0000000-0000-4000-8000-0000000000d4' AND (share_presence OR use_context OR discoverable)), 0, 'nothing changed for the disconnected member');
SELECT pg_temp.eq((SELECT count(*) FROM got WHERE who = 'rec-set' AND (r->>'discoverable')::boolean), 1, 'a member asked to reconfirm can still choose');

-- Linking: a new link starts narrow; re-linking keeps choices; a link after
-- Disconnect starts narrow again.
SELECT pg_temp.as_member(:'cy');
SET LOCAL ROLE authenticated;
INSERT INTO got (who, r) SELECT 'cy-link', public.link_nearify_account('n-cy');
RESET ROLE;
SELECT pg_temp.eq((SELECT count(*) FROM public.community_experience_authorizations WHERE community_id = 'c0000000-0000-4000-8000-0000000000d5'
  AND status = 'authorized' AND use_context AND NOT share_presence AND NOT discoverable AND choices_confirmed_at IS NULL), 1, 'a new link starts with use_context only');
UPDATE public.community_experience_authorizations SET share_presence = true, discoverable = true, choices_confirmed_at = now() WHERE community_id = 'c0000000-0000-4000-8000-0000000000d5';
SET LOCAL ROLE authenticated;
INSERT INTO got (who, r) SELECT 'cy-relink', public.link_nearify_account('n-cy');
RESET ROLE;
SELECT pg_temp.eq((SELECT count(*) FROM public.community_experience_authorizations WHERE community_id = 'c0000000-0000-4000-8000-0000000000d5'
  AND share_presence AND discoverable AND choices_confirmed_at IS NOT NULL), 1, 're-linking an active link keeps the member''s choices');
UPDATE public.community_experience_authorizations SET status = 'revoked', revoked_at = now() WHERE community_id = 'c0000000-0000-4000-8000-0000000000d5';
SET LOCAL ROLE authenticated;
INSERT INTO got (who, r) SELECT 'cy-relink2', public.link_nearify_account('n-cy');
RESET ROLE;
SELECT pg_temp.eq((SELECT count(*) FROM public.community_experience_authorizations WHERE community_id = 'c0000000-0000-4000-8000-0000000000d5'
  AND status = 'authorized' AND use_context AND NOT share_presence AND NOT discoverable AND choices_confirmed_at IS NULL), 1, 'a link after Disconnect starts narrow again');

-- Grants.
DO $$ BEGIN
  IF has_function_privilege('authenticated', 'public.nearify_scope_allowed(uuid, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAILED: members can execute nearify_scope_allowed';
  END IF;
  IF has_function_privilege('anon', 'public.get_nearify_permissions()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.set_nearify_permissions(boolean, boolean, boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAILED: anon can execute the permission RPCs';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.get_nearify_permissions()', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.set_nearify_permissions(boolean, boolean, boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAILED: members cannot execute the permission RPCs';
  END IF;
END $$;

ROLLBACK;
\o
\echo 'Nearify separate permission checks passed'
