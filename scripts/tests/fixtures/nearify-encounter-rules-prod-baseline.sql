-- DISPOSABLE LOCAL DATABASE ONLY. Production's encounter-record surface as it
-- stood on 2026-12-10 (read-only export), for 20261210_nearify_encounter_rules.
-- Used by run-db-tests.sh. Never run against a Supabase project.
--
-- Byte-identical to production (pg_get_functiondef md5, checked by the runner):
--   authz_current_member_id, nearify_scope_allowed, get_nearify_event_peers,
--   infer_ble_edges, upsert_presence_ping, promote_edge_to_connection.
-- Tables carry production's columns, checks, RLS policies and grants for
-- interaction_edges, presence_sessions and beacons. The connections triggers
-- (authorization, notifications, counts) are not modelled: these tests are
-- about who can see, change and create encounter records.
DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE service_role NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

CREATE TABLE public.community (id uuid PRIMARY KEY, user_id uuid, name text, email text, bio text, image_url text, is_hidden boolean DEFAULT false);
CREATE TABLE public.connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  from_user_id uuid NOT NULL REFERENCES public.community(id) ON DELETE CASCADE,
  to_user_id uuid NOT NULL REFERENCES public.community(id) ON DELETE CASCADE,
  created_at timestamptz DEFAULT now(),
  status text DEFAULT 'pending' CHECK (status = ANY (ARRAY['pending','accepted','rejected','canceled'])),
  type text DEFAULT 'generic' CHECK (type = ANY (ARRAY['generic','friend','mentor','collaborator','follower','ble_proximity'])),
  CONSTRAINT connections_no_self_connection CHECK (from_user_id <> to_user_id),
  CONSTRAINT unique_connection_from_to UNIQUE (from_user_id, to_user_id));
CREATE TABLE public.community_experience_authorizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), community_id uuid NOT NULL, experience text NOT NULL,
  status text NOT NULL DEFAULT 'authorized', authorized_at timestamptz, revoked_at timestamptz,
  created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
  share_presence boolean NOT NULL DEFAULT false, use_context boolean NOT NULL DEFAULT false,
  discoverable boolean NOT NULL DEFAULT false, choices_confirmed_at timestamptz);

CREATE TABLE public.beacons (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), beacon_key text NOT NULL, label text NOT NULL, kind text NOT NULL, group_id uuid, is_active boolean DEFAULT true, meta jsonb DEFAULT '{}'::jsonb, created_at timestamptz DEFAULT now());
ALTER TABLE public.beacons ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated users can read beacons" ON public.beacons FOR SELECT TO authenticated USING (true);
GRANT ALL ON public.beacons TO anon, authenticated;

CREATE TABLE public.presence_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES public.community(id) ON DELETE CASCADE,
  context_type text DEFAULT 'general' CHECK (context_type IS NULL OR context_type = ANY (ARRAY['theme','project','profile','general','beacon'])),
  context_id uuid DEFAULT '00000000-0000-0000-0000-000000000000'::uuid,
  energy numeric DEFAULT 1.0 CHECK (energy >= 0 AND energy <= 1),
  expires_at timestamptz NOT NULL, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
  is_active boolean DEFAULT true, last_seen timestamptz DEFAULT now());
ALTER TABLE public.presence_sessions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view their own presence sessions" ON public.presence_sessions FOR SELECT TO authenticated
  USING (user_id IN (SELECT community.id FROM community WHERE community.user_id = auth.uid()));
CREATE POLICY "Users can insert their own presence sessions" ON public.presence_sessions FOR INSERT
  WITH CHECK (user_id IN (SELECT community.id FROM community WHERE community.user_id = auth.uid()));
CREATE POLICY "Users can update their own presence sessions" ON public.presence_sessions FOR UPDATE
  USING (user_id IN (SELECT community.id FROM community WHERE community.user_id = auth.uid()))
  WITH CHECK (user_id IN (SELECT community.id FROM community WHERE community.user_id = auth.uid()));
CREATE POLICY "Users can delete their own presence sessions" ON public.presence_sessions FOR DELETE
  USING (user_id IN (SELECT community.id FROM community WHERE community.user_id = auth.uid()));
GRANT ALL ON public.presence_sessions TO anon, authenticated;

CREATE TABLE public.interaction_edges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  from_user_id uuid NOT NULL REFERENCES public.community(id) ON DELETE CASCADE,
  to_user_id uuid NOT NULL REFERENCES public.community(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'suggested' CHECK (status = ANY (ARRAY['suggested','accepted','ignored','blocked'])),
  type text NOT NULL DEFAULT 'ble_proximity',
  beacon_id uuid REFERENCES public.beacons(id) ON DELETE SET NULL,
  overlap_seconds integer NOT NULL DEFAULT 0,
  confidence numeric NOT NULL DEFAULT 0.5,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb);
CREATE INDEX interaction_edges_users_idx ON public.interaction_edges (from_user_id, to_user_id, created_at DESC);
ALTER TABLE public.interaction_edges ENABLE ROW LEVEL SECURITY;
CREATE POLICY interaction_edges_select_involving_me ON public.interaction_edges FOR SELECT
  USING ((auth.uid() = from_user_id) OR (auth.uid() = to_user_id));
CREATE POLICY interaction_edges_update_involving_me ON public.interaction_edges FOR UPDATE
  USING ((auth.uid() = from_user_id) OR (auth.uid() = to_user_id))
  WITH CHECK ((auth.uid() = from_user_id) OR (auth.uid() = to_user_id));
GRANT SELECT ON public.interaction_edges TO anon;
GRANT SELECT, UPDATE ON public.interaction_edges TO authenticated;

CREATE OR REPLACE FUNCTION public.authz_current_member_id()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT c.id FROM community c WHERE c.user_id = auth.uid() LIMIT 1
$function$
;

CREATE OR REPLACE FUNCTION public.nearify_scope_allowed(p_community_id uuid, p_scope text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE((
    SELECT CASE p_scope
             WHEN 'share_presence' THEN a.share_presence
             WHEN 'use_context'    THEN a.use_context
             WHEN 'discoverable'   THEN a.discoverable
           END
    FROM community_experience_authorizations a
    WHERE a.community_id = p_community_id AND a.experience = 'nearify'
  ), false);
$function$
;

CREATE OR REPLACE FUNCTION public.get_nearify_event_peers()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_community_id  UUID;
  v_caller_status TEXT;
  v_result        JSONB;
BEGIN
  -- Resolve current user's community ID
  SELECT id INTO v_community_id
  FROM community
  WHERE user_id = auth.uid()
  LIMIT 1;

  IF v_community_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'No community profile found');
  END IF;

  -- Caller-side Nearify authorization, as in the other Nearify read RPCs:
  -- revoked or never linked sees nothing (the normal empty shape).
  SELECT status INTO v_caller_status
  FROM community_experience_authorizations
  WHERE community_id = v_community_id AND experience = 'nearify';
  IF v_caller_status IS NULL OR v_caller_status = 'revoked'
     OR NOT public.nearify_scope_allowed(v_community_id, 'share_presence') THEN
    RETURN jsonb_build_object('success', true, 'community_id', v_community_id, 'events', '[]'::jsonb);
  END IF;

  -- Build event → peers structure
  WITH my_edges AS (
    SELECT
      ie.id          AS edge_id,
      CASE
        WHEN ie.from_user_id = v_community_id THEN ie.to_user_id
        ELSE ie.from_user_id
      END            AS peer_id,
      ie.status,
      ie.confidence,
      ie.created_at  AS interacted_at,
      ie.meta->>'event_id'    AS event_id,
      ie.meta->>'event_name'  AS event_name,
      ie.meta->>'signal_type' AS signal_type,
      (ie.meta->>'occurred_at') AS occurred_at
    FROM interaction_edges ie
    WHERE (ie.from_user_id = v_community_id OR ie.to_user_id = v_community_id)
      AND ie.status NOT IN ('ignored', 'blocked')
  ),
  -- Only peers whose own Nearify authorization is active. A member who
  -- disconnected Nearify disappears from everyone's People you met.
  authorized_edges AS (
    SELECT e.*
    FROM my_edges e
    WHERE EXISTS (
            SELECT 1 FROM community_experience_authorizations a
            WHERE a.community_id = e.peer_id
              AND a.experience = 'nearify'
              AND a.status = 'authorized'
              AND a.discoverable)
  ),
  -- A member hidden from discovery appears only to their accepted
  -- connections: nobody else gets their name, bio, photo, profile id, edge
  -- id or the events they were at. The encounters themselves are kept.
  visible_edges AS (
    SELECT e.*
    FROM authorized_edges e
    WHERE NOT EXISTS (
            SELECT 1 FROM community h
            WHERE h.id = e.peer_id AND h.is_hidden IS TRUE)
       OR EXISTS (
            SELECT 1 FROM connections k
            WHERE k.status = 'accepted'
              AND ((k.from_user_id = v_community_id AND k.to_user_id = e.peer_id)
                OR (k.to_user_id = v_community_id AND k.from_user_id = e.peer_id)))
  ),
  -- One row per (event_group, peer) — keep best edge (QR > BLE, then highest confidence)
  best_edges AS (
    SELECT DISTINCT ON (COALESCE(event_id, 'unknown'), peer_id)
      edge_id, peer_id, status, confidence, interacted_at,
      event_id, event_name, signal_type, occurred_at
    FROM visible_edges
    ORDER BY
      COALESCE(event_id, 'unknown'),
      peer_id,
      CASE WHEN signal_type = 'qr_confirmed' THEN 0 ELSE 1 END,
      confidence DESC NULLS LAST
  ),
  peer_profiles AS (
    SELECT
      e.edge_id,
      e.peer_id,
      e.status,
      e.confidence,
      e.interacted_at,
      e.event_id,
      COALESCE(e.event_name, 'Nearify Event') AS event_name,
      COALESCE(e.signal_type, 'proximity')    AS signal_type,
      COALESCE(e.occurred_at::text, e.interacted_at::text) AS occurred_at,
      c.name        AS full_name,
      regexp_split_to_array(btrim(c.name), '\s+') AS name_parts,
      c.image_url,
      c.bio,
      EXISTS (
        SELECT 1 FROM connections k
        WHERE k.status = 'accepted'
          AND ((k.from_user_id = v_community_id AND k.to_user_id = e.peer_id)
            OR (k.to_user_id = v_community_id AND k.from_user_id = e.peer_id))
      ) AS is_connected
    FROM best_edges e
    LEFT JOIN community c ON c.id = e.peer_id
  ),
  -- Full name, photo URL and bio for accepted connections only; everyone
  -- else is "First L." (as search, Explore and the profile preview show
  -- people the member is not connected to).
  shown_profiles AS (
    SELECT
      p.*,
      CASE
        WHEN p.is_connected THEN p.full_name
        WHEN p.full_name IS NULL OR btrim(p.full_name) = '' THEN NULL
        WHEN array_length(p.name_parts, 1) < 2 THEN p.name_parts[1]
        ELSE p.name_parts[1] || ' ' || left(p.name_parts[array_length(p.name_parts, 1)], 1) || '.'
      END AS peer_name,
      CASE WHEN p.is_connected THEN p.image_url END AS peer_avatar,
      CASE WHEN p.is_connected THEN p.bio END       AS peer_headline
    FROM peer_profiles p
  ),
  grouped AS (
    SELECT
      COALESCE(event_id, 'unknown') AS ev_id,
      event_name,
      MIN(occurred_at) AS earliest_interaction,
      jsonb_agg(
        jsonb_build_object(
          'edge_id',      edge_id,
          'community_id', peer_id,
          'name',         COALESCE(peer_name, 'Unknown'),
          'avatar_url',   peer_avatar,
          'headline',     peer_headline,
          'signal_type',  signal_type,
          'status',       status,
          'confidence',   confidence,
          'occurred_at',  occurred_at
        )
        ORDER BY occurred_at DESC
      ) AS peers
    FROM shown_profiles
    GROUP BY ev_id, event_name
  )
  SELECT jsonb_build_object(
    'success', true,
    'community_id', v_community_id,
    'events', COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'event_id',   ev_id,
          'event_name', event_name,
          'occurred_at', earliest_interaction,
          'peers',      peers
        )
        ORDER BY earliest_interaction DESC
      ),
      '[]'::jsonb
    )
  )
  INTO v_result
  FROM grouped;

  RETURN COALESCE(v_result, jsonb_build_object('success', true, 'events', '[]'::jsonb));
END;
$function$
;

CREATE OR REPLACE FUNCTION public.infer_ble_edges(p_group_id uuid DEFAULT NULL::uuid, p_min_overlap_seconds integer DEFAULT 120, p_lookback_minutes integer DEFAULT 240)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  inserted_count int := 0;
  v_member uuid := public.authz_current_member_id();
  v_lookback int := least(greatest(coalesce(p_lookback_minutes, 240), 1), 1440);
  v_min_overlap int := greatest(coalesce(p_min_overlap_seconds, 120), 30);
begin
  if v_member is null then
    raise exception 'Sign in as a community member to generate suggestions'
      using errcode = '42501';
  end if;

  with recent as (
    select
      ps.user_id,
      ps.context_id as beacon_id,
      min(ps.created_at) as start_ts,
      max(coalesce(ps.last_seen, ps.updated_at, ps.created_at)) as end_ts,
      avg(coalesce(ps.energy, 0)) as avg_energy
    from public.presence_sessions ps
    join public.beacons b on b.id = ps.context_id
    where ps.context_type = 'beacon'
      and ps.created_at >= now() - make_interval(mins => v_lookback)
      and (p_group_id is null or b.group_id = p_group_id)
    group by ps.user_id, ps.context_id
  ),
  pairs as (
    select
      r1.beacon_id,
      least(r1.user_id, r2.user_id) as from_user_id,
      greatest(r1.user_id, r2.user_id) as to_user_id,
      greatest(r1.start_ts, r2.start_ts) as overlap_start,
      least(r1.end_ts, r2.end_ts) as overlap_end,
      greatest(
        0,
        extract(epoch from (least(r1.end_ts, r2.end_ts) - greatest(r1.start_ts, r2.start_ts)))
      )::int as overlap_seconds,
      ((r1.avg_energy + r2.avg_energy) / 2.0) as avg_energy
    from recent r1
    join recent r2
      on r1.beacon_id = r2.beacon_id
     and r1.user_id < r2.user_id
    where v_member in (r1.user_id, r2.user_id)
  ),
  candidates as (
    select * from pairs where overlap_seconds >= v_min_overlap
  ),
  ins as (
    insert into public.interaction_edges (
      from_user_id, to_user_id, status, type,
      beacon_id, overlap_seconds, confidence, meta
    )
    select
      c.from_user_id, c.to_user_id, 'suggested', 'ble_proximity',
      c.beacon_id, c.overlap_seconds,
      least(1.0, 0.45 + (c.overlap_seconds / 900.0) + (c.avg_energy / 10.0))::numeric,
      jsonb_build_object(
        'overlap_start', c.overlap_start,
        'overlap_end', c.overlap_end,
        'avg_energy', c.avg_energy
      )
    from candidates c
    on conflict do nothing
    returning 1
  )
  select count(*) into inserted_count from ins;

  return inserted_count;
end $function$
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

-- Production's EXECUTE grants (nearify_scope_allowed is not member-callable).
DO $$ DECLARE f regprocedure; BEGIN
  FOREACH f IN ARRAY ARRAY['public.authz_current_member_id()','public.nearify_scope_allowed(uuid,text)','public.get_nearify_event_peers()',
    'public.infer_ble_edges(uuid,integer,integer)','public.upsert_presence_ping(text,uuid,numeric,integer)','public.promote_edge_to_connection(uuid)']::regprocedure[] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
    IF f::text <> 'nearify_scope_allowed(uuid,text)' THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f); END IF;
  END LOOP;
END $$;
