-- Nearify encounter records follow People you met's rule (Nearify privacy
-- remediation, items 4 and 5; 2026-12-10).
--
-- interaction_edges holds encounters between two members (QR confirmations,
-- Nearify evidence, Bluetooth proximity). Production on 2026-12-10:
--   - Its row rules compared auth.uid() (an account id) with from_user_id /
--     to_user_id (member ids), so direct reads matched nothing. Nothing
--     leaked, but the rules were not the intended ones and were granted to
--     every role, including signed-out visitors (SELECT).
--   - Members could UPDATE any column of an encounter they were part of.
--   - infer_ble_edges let any signed-in member create encounter records from
--     Bluetooth presence overlap. No consent exists for proximity inference.
--     It is dormant: 0 presence sessions, 2 beacons, 0 Bluetooth encounters.
--   - upsert_presence_ping resolved the member by the email claim (community
--     has no auth_user_id column), could attach presence to an unclaimed
--     legacy profile with that email, created profiles on the fly, and had no
--     search_path.
--
-- After this migration:
--   1. Reading an encounter directly requires the same rule as People you met
--      (nearify_encounter_visible): the member is a participant, is linked and
--      shares Nearify activity; the other participant is authorized and
--      discoverable; hidden members only to accepted connections. Signed-out
--      visitors lose SELECT. Members lose UPDATE.
--   2. Dismissing (ignored / blocked) goes through dismiss_interaction_edge.
--      Either participant may always dismiss; blocked is final.
--   3. promote_edge_to_connection refuses an encounter the member cannot see,
--      with the same "Edge not found" answer, locks the encounter before
--      checking its status, and only ever accepts a suggested one, so a
--      concurrent block always wins. Otherwise production's text.
--   4. infer_ble_edges is no longer executable by members (service_role
--      keeps it). Its body is unchanged. Restoring it waits for a consent
--      mechanism for proximity inference.
--   5. upsert_presence_ping resolves the member by account id only, never
--      creates a profile, and pins search_path. Same inserted row.
--
-- Not changed: encounter rows (1 in production), connections, presence
-- sessions, Nearify ingestion functions (service_role only), the People you
-- met function.
--
-- Guarded: stops, changing nothing, unless infer_ble_edges, upsert_presence_ping
-- and promote_edge_to_connection are production's reviewed definitions (or
-- this migration's own), and interaction_edges carries either production's
-- two policies or this migration's one.
--
-- Rollback: supabase/sql/rollback/20261210_nearify_encounter_rules_rollback.sql
-- (byte-for-byte functions, original policies and grants). Idempotent.

BEGIN;

DO $guard$
DECLARE
  v_md5 text;
  v_policies text;
BEGIN
  IF to_regclass('public.interaction_edges') IS NULL THEN
    RAISE EXCEPTION 'interaction_edges is missing; not applying';
  END IF;
  IF to_regprocedure('public.authz_current_member_id()') IS NULL THEN
    RAISE EXCEPTION 'authz_current_member_id() is missing; not applying';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
                 AND table_name = 'community_experience_authorizations' AND column_name = 'discoverable') THEN
    RAISE EXCEPTION 'Nearify permissions (20261207d) are not applied; not applying';
  END IF;

  v_md5 := md5(pg_get_functiondef('public.infer_ble_edges(uuid,integer,integer)'::regprocedure));
  IF v_md5 <> 'aa6f5ece495f1b84b6631a813cd3dbcf' THEN
    RAISE EXCEPTION 'infer_ble_edges is not the reviewed definition (md5 %); not applying', v_md5;
  END IF;
  v_md5 := md5(pg_get_functiondef('public.upsert_presence_ping(text,uuid,numeric,integer)'::regprocedure));
  IF v_md5 NOT IN ('ffe19a7c391e4137ba0b01d923e8aa46', 'e180850296626cbd896adbf5676296bf') THEN
    RAISE EXCEPTION 'upsert_presence_ping is not the reviewed definition (md5 %); not applying', v_md5;
  END IF;
  v_md5 := md5(pg_get_functiondef('public.promote_edge_to_connection(uuid)'::regprocedure));
  IF v_md5 NOT IN ('8997407401c869ff89bd6a00804c19fe', 'be86402814d0cadf5428485ec8c0db97') THEN
    RAISE EXCEPTION 'promote_edge_to_connection is not the reviewed definition (md5 %); not applying', v_md5;
  END IF;

  SELECT string_agg(policyname || '|' || cmd || '|' || coalesce(qual, '') || '|' || coalesce(with_check, ''), ';' ORDER BY policyname)
    INTO v_policies
    FROM pg_policies WHERE schemaname = 'public' AND tablename = 'interaction_edges';
  IF v_policies IS DISTINCT FROM
       'interaction_edges_select_involving_me|SELECT|((auth.uid() = from_user_id) OR (auth.uid() = to_user_id))|;'
       || 'interaction_edges_update_involving_me|UPDATE|((auth.uid() = from_user_id) OR (auth.uid() = to_user_id))|((auth.uid() = from_user_id) OR (auth.uid() = to_user_id))'
     AND v_policies IS DISTINCT FROM
       'interaction_edges_select_visible_encounter|SELECT|nearify_encounter_visible(from_user_id, to_user_id)|' THEN
    RAISE EXCEPTION 'interaction_edges policies are not the reviewed ones (%); not applying', v_policies;
  END IF;
END $guard$;

CREATE OR REPLACE FUNCTION public.nearify_encounter_visible(p_from_user_id uuid, p_to_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  -- People you met's rule (get_nearify_event_peers), for one encounter and
  -- the signed-in member:
  --   - the member is one of its two participants (by account id);
  --   - the member is linked, not disconnected, and shares Nearify activity;
  --   - the other participant is authorized and lets Nearify show them;
  --   - a member hidden from discovery is seen only by accepted connections.
  WITH me AS (
    SELECT public.authz_current_member_id() AS id
  ), pair AS (
    SELECT me.id AS me_id,
           CASE WHEN p_from_user_id = me.id THEN p_to_user_id
                WHEN p_to_user_id = me.id THEN p_from_user_id END AS peer_id
    FROM me
  )
  SELECT COALESCE((
    SELECT EXISTS (SELECT 1 FROM community_experience_authorizations a
                   WHERE a.community_id = pair.me_id AND a.experience = 'nearify'
                     AND a.status <> 'revoked' AND a.share_presence)
       AND EXISTS (SELECT 1 FROM community_experience_authorizations a
                   WHERE a.community_id = pair.peer_id AND a.experience = 'nearify'
                     AND a.status = 'authorized' AND a.discoverable)
       AND (NOT EXISTS (SELECT 1 FROM community h WHERE h.id = pair.peer_id AND h.is_hidden IS TRUE)
            OR EXISTS (SELECT 1 FROM connections k
                       WHERE k.status = 'accepted'
                         AND ((k.from_user_id = pair.me_id AND k.to_user_id = pair.peer_id)
                           OR (k.to_user_id = pair.me_id AND k.from_user_id = pair.peer_id))))
    FROM pair
    WHERE pair.me_id IS NOT NULL AND pair.peer_id IS NOT NULL AND pair.peer_id <> pair.me_id
  ), false)
$function$;

REVOKE ALL ON FUNCTION public.nearify_encounter_visible(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.nearify_encounter_visible(uuid, uuid) TO authenticated, service_role;

-- 1. Encounter rows: People you met's rule for reads; no direct writes.
DROP POLICY IF EXISTS interaction_edges_select_involving_me ON public.interaction_edges;
DROP POLICY IF EXISTS interaction_edges_update_involving_me ON public.interaction_edges;
DROP POLICY IF EXISTS interaction_edges_select_visible_encounter ON public.interaction_edges;
CREATE POLICY interaction_edges_select_visible_encounter ON public.interaction_edges
  FOR SELECT TO authenticated
  USING (public.nearify_encounter_visible(from_user_id, to_user_id));
REVOKE ALL ON public.interaction_edges FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.interaction_edges FROM authenticated;
GRANT SELECT ON public.interaction_edges TO authenticated;

-- 2. Dismissing.
CREATE OR REPLACE FUNCTION public.dismiss_interaction_edge(p_edge_id uuid, p_status text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me   uuid := public.authz_current_member_id();
  v_edge interaction_edges%ROWTYPE;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Sign in as a community member' USING ERRCODE = '42501';
  END IF;
  IF p_status IS NULL OR p_status NOT IN ('ignored', 'blocked') THEN
    RETURN jsonb_build_object('success', false, 'error', 'Status must be ignored or blocked');
  END IF;

  SELECT * INTO v_edge FROM interaction_edges WHERE id = p_edge_id FOR UPDATE;
  -- Either participant may always dismiss, even after disconnecting Nearify:
  -- dismissing only ever hides. Not yours and not found get the same answer.
  IF NOT FOUND OR v_me NOT IN (v_edge.from_user_id, v_edge.to_user_id) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Edge not found');
  END IF;
  -- Blocked is final; repeating a dismissal changes nothing.
  IF v_edge.status = 'blocked' OR v_edge.status = p_status THEN
    RETURN jsonb_build_object('success', true, 'status', v_edge.status, 'changed', false);
  END IF;

  UPDATE interaction_edges SET status = p_status WHERE id = p_edge_id;
  RETURN jsonb_build_object('success', true, 'status', p_status, 'changed', true);
END;
$function$;
REVOKE ALL ON FUNCTION public.dismiss_interaction_edge(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dismiss_interaction_edge(uuid, text) TO authenticated, service_role;

-- 3. Promotion follows the same rule. Grants are unchanged by CREATE OR REPLACE.
CREATE OR REPLACE FUNCTION public.promote_edge_to_connection(p_edge_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := public.authz_current_member_id();
  v_edge interaction_edges%ROWTYPE;
  v_other uuid;
  v_conn connections%ROWTYPE;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Sign in to connect' USING ERRCODE = '42501';
  END IF;

  -- Lock the encounter before reading its status and hold it to commit, so a
  -- concurrent dismiss_interaction_edge either lands first (and is seen
  -- below) or waits for this promotion: a block is never overwritten (20261210).
  SELECT * INTO v_edge FROM interaction_edges WHERE id = p_edge_id FOR UPDATE;
  IF NOT FOUND OR v_me NOT IN (v_edge.from_user_id, v_edge.to_user_id) THEN
    -- Same answer for "no such edge" and "not your edge": edge ids are not
    -- authorization and must not be probeable.
    RETURN jsonb_build_object('success', false, 'error', 'Edge not found');
  END IF;
  -- Same rule as People you met (20261210): an encounter the member cannot
  -- see cannot be turned into a connection request either. Same answer as
  -- "no such edge", so hidden encounters are not probeable.
  IF NOT public.nearify_encounter_visible(v_edge.from_user_id, v_edge.to_user_id) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Edge not found');
  END IF;
  IF v_edge.status IN ('ignored', 'blocked') THEN
    RETURN jsonb_build_object('success', false, 'error', 'This suggestion was dismissed');
  END IF;
  v_other := CASE WHEN v_edge.from_user_id = v_me THEN v_edge.to_user_id ELSE v_edge.from_user_id END;

  -- Serialize both members' taps on this pair (either edge direction) until
  -- commit. Without it, simultaneous taps each find no connection and send
  -- reciprocal requests, and neither tap reaches the acceptance below. The
  -- next statement takes a fresh snapshot, so the second tap sees the first.
  PERFORM pg_advisory_xact_lock(hashtextextended(
    'connection-pair:' || LEAST(v_me, v_other)::text || ':' || GREATEST(v_me, v_other)::text, 0));

  SELECT * INTO v_conn FROM connections
  WHERE (from_user_id = v_me AND to_user_id = v_other) OR (from_user_id = v_other AND to_user_id = v_me)
  ORDER BY (status = 'accepted') DESC, (status = 'pending') DESC
  LIMIT 1;

  IF NOT FOUND THEN
    INSERT INTO connections (from_user_id, to_user_id, status, type)
    VALUES (v_me, v_other, 'pending', 'generic')
    RETURNING * INTO v_conn;
    RETURN jsonb_build_object('success', true, 'status', 'pending', 'connection_id', v_conn.id, 'connection_created', true);
  END IF;

  IF v_conn.status = 'accepted' THEN
    UPDATE interaction_edges SET status = 'accepted' WHERE id = p_edge_id AND status = 'suggested';
    RETURN jsonb_build_object('success', true, 'status', 'accepted', 'already_promoted', true, 'connection_id', v_conn.id, 'connection_created', false);
  END IF;

  IF v_conn.status = 'pending' AND v_conn.to_user_id = v_me THEN
    -- The other member already asked; this member is the recipient agreeing.
    UPDATE connections SET status = 'accepted' WHERE id = v_conn.id AND status = 'pending';
    UPDATE interaction_edges SET status = 'accepted' WHERE id = p_edge_id AND status = 'suggested';
    RETURN jsonb_build_object('success', true, 'status', 'accepted', 'connection_id', v_conn.id, 'connection_created', false);
  END IF;

  IF v_conn.status = 'pending' THEN
    RETURN jsonb_build_object('success', true, 'status', 'pending', 'connection_id', v_conn.id, 'connection_created', false);
  END IF;

  RETURN jsonb_build_object('success', false, 'error', 'This connection request was already closed');
END;
$function$
;

-- 4. No member-run proximity inference until consent exists for it.
REVOKE EXECUTE ON FUNCTION public.infer_ble_edges(uuid, integer, integer) FROM PUBLIC, anon, authenticated;

-- 5. Presence pings by account id. Grants are unchanged by CREATE OR REPLACE.
CREATE OR REPLACE FUNCTION public.upsert_presence_ping(p_context_type text, p_context_id uuid, p_energy numeric, p_ttl_seconds integer DEFAULT 25)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  -- The signed-in account's own profile (community.user_id = auth.uid()),
  -- as every other member function resolves it. Never a profile found by
  -- the email claim, and never a profile created here (20261210).
  v_comm_id uuid := public.authz_current_member_id();
begin
  if v_comm_id is null then
    raise exception 'Sign in as a community member to share presence'
      using errcode = '42501';
  end if;

  insert into public.presence_sessions (
    id, user_id, context_type, context_id,
    energy, expires_at,
    created_at, updated_at,
    is_active, last_seen
  )
  values (
    gen_random_uuid(),
    v_comm_id,
    p_context_type,
    p_context_id,
    p_energy,
    now() + make_interval(secs => p_ttl_seconds),
    now(),
    now(),
    true,
    now()
  );
end $function$;

COMMIT;
