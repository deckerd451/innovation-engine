-- Rollback for 20261210_nearify_encounter_rules.sql.
-- Restores production's 2026-12-10 encounter surface: promote_edge_to_connection
-- and upsert_presence_ping byte for byte, infer_ble_edges executable by members,
-- the two original interaction_edges policies and grants. Drops
-- dismiss_interaction_edge and nearify_encounter_visible. Rows are not
-- touched (dismissals made in the meantime stay). Idempotent.

BEGIN;

DROP POLICY IF EXISTS interaction_edges_select_visible_encounter ON public.interaction_edges;
DROP POLICY IF EXISTS interaction_edges_select_involving_me ON public.interaction_edges;
DROP POLICY IF EXISTS interaction_edges_update_involving_me ON public.interaction_edges;
CREATE POLICY interaction_edges_select_involving_me ON public.interaction_edges FOR SELECT
  USING ((auth.uid() = from_user_id) OR (auth.uid() = to_user_id));
CREATE POLICY interaction_edges_update_involving_me ON public.interaction_edges FOR UPDATE
  USING ((auth.uid() = from_user_id) OR (auth.uid() = to_user_id))
  WITH CHECK ((auth.uid() = from_user_id) OR (auth.uid() = to_user_id));
GRANT SELECT ON public.interaction_edges TO anon;
GRANT SELECT, UPDATE ON public.interaction_edges TO authenticated;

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

  SELECT * INTO v_edge FROM interaction_edges WHERE id = p_edge_id;
  IF NOT FOUND OR v_me NOT IN (v_edge.from_user_id, v_edge.to_user_id) THEN
    -- Same answer for "no such edge" and "not your edge": edge ids are not
    -- authorization and must not be probeable.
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
    UPDATE interaction_edges SET status = 'accepted' WHERE id = p_edge_id AND status <> 'accepted';
    RETURN jsonb_build_object('success', true, 'status', 'accepted', 'already_promoted', true, 'connection_id', v_conn.id, 'connection_created', false);
  END IF;

  IF v_conn.status = 'pending' AND v_conn.to_user_id = v_me THEN
    -- The other member already asked; this member is the recipient agreeing.
    UPDATE connections SET status = 'accepted' WHERE id = v_conn.id AND status = 'pending';
    UPDATE interaction_edges SET status = 'accepted' WHERE id = p_edge_id AND status <> 'accepted';
    RETURN jsonb_build_object('success', true, 'status', 'accepted', 'connection_id', v_conn.id, 'connection_created', false);
  END IF;

  IF v_conn.status = 'pending' THEN
    RETURN jsonb_build_object('success', true, 'status', 'pending', 'connection_id', v_conn.id, 'connection_created', false);
  END IF;

  RETURN jsonb_build_object('success', false, 'error', 'This connection request was already closed');
END;
$function$
;

CREATE OR REPLACE FUNCTION public.upsert_presence_ping(p_context_type text, p_context_id uuid, p_energy numeric, p_ttl_seconds integer DEFAULT 25)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
declare
  v_auth_id uuid;
  v_email text;
  v_comm_id uuid;
  has_auth_user_id boolean;
  has_email boolean;
begin
  v_auth_id := auth.uid();
  if v_auth_id is null then
    raise exception 'Not authenticated';
  end if;

  -- Pull email from JWT claims if present
  v_email := (current_setting('request.jwt.claims', true)::jsonb ->> 'email');

  -- Detect whether community has these columns (avoid guessing)
  select exists(
    select 1 from information_schema.columns
    where table_schema='public' and table_name='community' and column_name='auth_user_id'
  ) into has_auth_user_id;

  select exists(
    select 1 from information_schema.columns
    where table_schema='public' and table_name='community' and column_name='email'
  ) into has_email;

  -- 1) Try to find community row by auth_user_id
  if has_auth_user_id then
    execute 'select id from public.community where auth_user_id = $1 limit 1'
      into v_comm_id
      using v_auth_id;
  end if;

  -- 2) Fallback: try by email
  if v_comm_id is null and has_email and v_email is not null then
    execute 'select id from public.community where email = $1 limit 1'
      into v_comm_id
      using v_email;
  end if;

  -- 3) If still missing, create a minimal community row (best-effort)
  if v_comm_id is null then
    begin
      if has_auth_user_id and has_email and v_email is not null then
        execute 'insert into public.community (auth_user_id, email) values ($1, $2) returning id'
          into v_comm_id
          using v_auth_id, v_email;
      elsif has_auth_user_id then
        execute 'insert into public.community (auth_user_id) values ($1) returning id'
          into v_comm_id
          using v_auth_id;
      elsif has_email and v_email is not null then
        execute 'insert into public.community (email) values ($1) returning id'
          into v_comm_id
          using v_email;
      else
        raise exception 'Cannot create community user: no auth_user_id/email columns available';
      end if;
    exception when others then
      -- If your community table has required NOT NULL columns, this may fail.
      -- In that case, create the community profile via your existing frontend onboarding/ensureCommunityUser logic.
      raise exception 'No community profile for this user, and auto-create failed: %', sqlerrm;
    end;
  end if;

  -- 4) Insert presence ping using community.id (FK-safe)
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
end $function$
;

GRANT EXECUTE ON FUNCTION public.infer_ble_edges(uuid, integer, integer) TO authenticated;

DROP FUNCTION IF EXISTS public.dismiss_interaction_edge(uuid, text);
DROP FUNCTION IF EXISTS public.nearify_encounter_visible(uuid, uuid);

COMMIT;
