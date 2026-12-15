-- THROWAWAY LOCAL SUPABASE STACK ONLY. Never run against a project.
-- Loaded after ../clubhouse-workshop/stack-fixtures.sql. Innovation Engine's
-- public.connections, verbatim from production's catalog (read-only
-- extraction, 15 Dec 2026): columns, defaults, constraints, row-level
-- security, every policy, grants, triggers and trigger functions.
-- Schema only: no rows, no member data.

CREATE TABLE public.connections (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  from_user_id uuid NOT NULL,
  to_user_id uuid NOT NULL,
  created_at timestamp with time zone DEFAULT timezone('utc'::text, now()),
  status text DEFAULT 'pending'::text,
  type text DEFAULT 'generic'::text,
  context_type text,
  context_reason text,
  context_prompt text,
  context_outcome text,
  context_status text,
  context_schedule text,
  context_completed_at timestamp with time zone,
  context_completed_by uuid,
  request_note text
);

ALTER TABLE public.connections ADD CONSTRAINT connections_pkey PRIMARY KEY (id);

ALTER TABLE public.connections ADD CONSTRAINT unique_connection_from_to UNIQUE (from_user_id, to_user_id);

ALTER TABLE public.connections ADD CONSTRAINT connections_context_status_check CHECK (((context_status IS NULL) OR (context_status = ANY (ARRAY['pending'::text, 'accepted'::text, 'declined'::text, 'completed'::text]))));

ALTER TABLE public.connections ADD CONSTRAINT connections_context_type_check CHECK (((context_type IS NULL) OR (context_type = 'collaboration_concierge'::text)));

ALTER TABLE public.connections ADD CONSTRAINT connections_different_users CHECK ((from_user_id <> to_user_id));

ALTER TABLE public.connections ADD CONSTRAINT connections_from_to_valid CHECK (((from_user_id IS NOT NULL) AND (to_user_id IS NOT NULL) AND (from_user_id <> to_user_id)));

ALTER TABLE public.connections ADD CONSTRAINT connections_no_self_connection CHECK ((from_user_id <> to_user_id));

ALTER TABLE public.connections ADD CONSTRAINT connections_request_note_check CHECK (((request_note IS NULL) OR ((char_length(btrim(request_note)) >= 1) AND (char_length(btrim(request_note)) <= 280))));

ALTER TABLE public.connections ADD CONSTRAINT connections_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'accepted'::text, 'rejected'::text, 'canceled'::text])));

ALTER TABLE public.connections ADD CONSTRAINT connections_type_check CHECK ((type = ANY (ARRAY['generic'::text, 'friend'::text, 'mentor'::text, 'collaborator'::text, 'follower'::text, 'ble_proximity'::text])));

ALTER TABLE public.connections ADD CONSTRAINT connections_context_completed_by_fkey FOREIGN KEY (context_completed_by) REFERENCES community(id) ON DELETE SET NULL;

ALTER TABLE public.connections ADD CONSTRAINT connections_from_user_id_fkey FOREIGN KEY (from_user_id) REFERENCES community(id) ON DELETE CASCADE;

ALTER TABLE public.connections ADD CONSTRAINT connections_to_user_id_fkey FOREIGN KEY (to_user_id) REFERENCES community(id) ON DELETE CASCADE;

CREATE UNIQUE INDEX connections_unique_active_pair ON public.connections USING btree (LEAST(from_user_id, to_user_id), GREATEST(from_user_id, to_user_id)) WHERE (status = ANY (ARRAY['pending'::text, 'accepted'::text]));

ALTER TABLE public.connections ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.enforce_connection_authorization()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_is_from boolean;
  v_is_to boolean;
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM community c WHERE c.id = NEW.from_user_id AND c.user_id = auth.uid()) THEN
      RAISE EXCEPTION 'Connection requests can only be sent as yourself' USING ERRCODE = '42501';
    END IF;
    IF NEW.status IS DISTINCT FROM 'pending' THEN
      RAISE EXCEPTION 'New connection requests must be pending' USING ERRCODE = '42501';
    END IF;
    IF NEW.context_status IS NOT NULL AND NEW.context_status <> 'pending' THEN
      RAISE EXCEPTION 'New collaboration invitations must be pending' USING ERRCODE = '42501';
    END IF;
    IF NEW.context_completed_at IS NOT NULL OR NEW.context_completed_by IS NOT NULL THEN
      RAISE EXCEPTION 'New collaboration invitations cannot be completed' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  v_is_from := EXISTS (SELECT 1 FROM community c WHERE c.id = OLD.from_user_id AND c.user_id = auth.uid());
  v_is_to := EXISTS (SELECT 1 FROM community c WHERE c.id = OLD.to_user_id AND c.user_id = auth.uid());
  IF NOT (v_is_from OR v_is_to) THEN
    RAISE EXCEPTION 'Only the two members on a connection can change it' USING ERRCODE = '42501';
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
    OR NEW.from_user_id IS DISTINCT FROM OLD.from_user_id
    OR NEW.to_user_id IS DISTINCT FROM OLD.to_user_id
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
    OR NEW.type IS DISTINCT FROM OLD.type
    OR NEW.context_type IS DISTINCT FROM OLD.context_type
    OR NEW.context_reason IS DISTINCT FROM OLD.context_reason
    OR NEW.context_prompt IS DISTINCT FROM OLD.context_prompt
    OR NEW.request_note IS DISTINCT FROM OLD.request_note THEN
    RAISE EXCEPTION 'Connection identity and invitation text cannot be changed' USING ERRCODE = '42501';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NOT (
      (OLD.status = 'pending' AND NEW.status IN ('accepted', 'rejected') AND v_is_to)
      OR (OLD.status = 'pending' AND NEW.status = 'canceled' AND v_is_from)
    ) THEN
      RAISE EXCEPTION 'Connection status cannot change from % to % for this member', OLD.status, NEW.status USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Collaboration Concierge context
  IF NEW.context_status IS DISTINCT FROM OLD.context_status THEN
    IF NOT (
      OLD.context_type IS NOT NULL AND (
        (OLD.context_status = 'pending' AND NEW.context_status = 'accepted' AND v_is_to AND NEW.status = 'accepted')
        OR (OLD.context_status = 'pending' AND NEW.context_status = 'declined' AND v_is_to)
        OR (OLD.context_status = 'accepted' AND NEW.context_status = 'completed' AND NEW.status = 'accepted')
      )
    ) THEN
      RAISE EXCEPTION 'Collaboration status cannot change from % to % for this member', OLD.context_status, NEW.context_status USING ERRCODE = '42501';
    END IF;
  END IF;

  IF NEW.context_completed_at IS DISTINCT FROM OLD.context_completed_at
    OR NEW.context_completed_by IS DISTINCT FROM OLD.context_completed_by THEN
    IF NOT (
      OLD.context_status = 'accepted' AND NEW.context_status = 'completed'
      AND EXISTS (SELECT 1 FROM community c WHERE c.id = NEW.context_completed_by AND c.user_id = auth.uid())
    ) THEN
      RAISE EXCEPTION 'Collaboration completion can only be recorded by the member completing it' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF NEW.context_schedule IS DISTINCT FROM OLD.context_schedule AND OLD.context_type IS NULL THEN
    RAISE EXCEPTION 'Only collaboration invitations have a schedule' USING ERRCODE = '42501';
  END IF;

  IF NEW.context_outcome IS DISTINCT FROM OLD.context_outcome
    AND (OLD.context_type IS NULL OR NEW.context_status IS DISTINCT FROM 'completed') THEN
    RAISE EXCEPTION 'A collaboration outcome can only be recorded once it is complete' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.notify_connection_accepted()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  accepter_name TEXT;
BEGIN
  IF NEW.status = 'accepted' AND (OLD IS NULL OR OLD.status != 'accepted') THEN
    SELECT name INTO accepter_name
    FROM community
    WHERE id = NEW.to_user_id;

    PERFORM create_notification(
      NEW.from_user_id,
      'connection_accepted',
      COALESCE(accepter_name, 'Someone') || ' accepted your connection request',
      'You are now connected!',
      '/index.html?user=' || NEW.to_user_id::text,
      jsonb_build_object('connection_id', NEW.id, 'user_id', NEW.to_user_id)
    );
  END IF;

  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.notify_connection_request()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  sender_name TEXT;
BEGIN
  IF NEW.status = 'pending' AND (OLD IS NULL OR OLD.status != 'pending') THEN
    SELECT name INTO sender_name
    FROM community
    WHERE id = NEW.from_user_id;

    PERFORM create_notification(
      NEW.to_user_id,
      'connection_request',
      COALESCE(sender_name, 'Someone') || ' sent you a connection request',
      'Review and respond to this connection request',
      '/index.html?user=' || NEW.from_user_id::text,
      jsonb_build_object('connection_id', NEW.id, 'sender_id', NEW.from_user_id)
    );
  END IF;

  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.update_connection_count()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  user1_id UUID;
  user2_id UUID;
BEGIN
  user1_id := COALESCE(NEW.from_user_id, OLD.from_user_id);
  user2_id := COALESCE(NEW.to_user_id, OLD.to_user_id);

  IF user1_id IS NOT NULL THEN
    UPDATE public.community
    SET connection_count = (
      SELECT count(DISTINCT peer) FROM (
        SELECT CASE WHEN conn.from_user_id = user1_id THEN conn.to_user_id ELSE conn.from_user_id END AS peer
        FROM public.connections conn
        WHERE (conn.from_user_id = user1_id OR conn.to_user_id = user1_id)
          AND conn.status = 'accepted'
      ) p
    )
    WHERE id = user1_id;
  END IF;

  IF user2_id IS NOT NULL THEN
    UPDATE public.community
    SET connection_count = (
      SELECT count(DISTINCT peer) FROM (
        SELECT CASE WHEN conn.from_user_id = user2_id THEN conn.to_user_id ELSE conn.from_user_id END AS peer
        FROM public.connections conn
        WHERE (conn.from_user_id = user2_id OR conn.to_user_id = user2_id)
          AND conn.status = 'accepted'
      ) p
    )
    WHERE id = user2_id;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$function$
;

CREATE POLICY "Connections: receiver can update" ON public.connections AS PERMISSIVE FOR UPDATE TO authenticated USING ((to_user_id = get_community_id_from_auth())) WITH CHECK ((to_user_id = get_community_id_from_auth()));

CREATE POLICY "Connections: sender can cancel pending" ON public.connections AS PERMISSIVE FOR UPDATE TO authenticated USING ((from_user_id = get_community_id_from_auth())) WITH CHECK ((from_user_id = get_community_id_from_auth()));

CREATE POLICY "Users can cancel sent connection requests" ON public.connections AS PERMISSIVE FOR UPDATE TO public USING (((from_user_id = get_community_id_from_auth()) AND (status = 'pending'::text))) WITH CHECK (((from_user_id = get_community_id_from_auth()) AND (status = ANY (ARRAY['pending'::text, 'canceled'::text]))));

CREATE POLICY "Users can cancel sent requests" ON public.connections AS PERMISSIVE FOR UPDATE TO public USING (((from_user_id = get_community_id_from_auth()) AND (status = 'pending'::text))) WITH CHECK (((from_user_id = get_community_id_from_auth()) AND (status = 'canceled'::text)));

CREATE POLICY "Users can create connection requests" ON public.connections AS PERMISSIVE FOR INSERT TO public WITH CHECK ((from_user_id = get_community_id_from_auth()));

CREATE POLICY "Users can create connections" ON public.connections AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((from_user_id IN ( SELECT community.id
   FROM community
  WHERE (community.user_id = auth.uid()))));

CREATE POLICY "Users can delete their connections" ON public.connections AS PERMISSIVE FOR DELETE TO authenticated USING (((from_user_id IN ( SELECT community.id
   FROM community
  WHERE (community.user_id = auth.uid()))) OR (to_user_id IN ( SELECT community.id
   FROM community
  WHERE (community.user_id = auth.uid())))));

CREATE POLICY "Users can update their connections" ON public.connections AS PERMISSIVE FOR UPDATE TO authenticated USING (((from_user_id IN ( SELECT community.id
   FROM community
  WHERE (community.user_id = auth.uid()))) OR (to_user_id IN ( SELECT community.id
   FROM community
  WHERE (community.user_id = auth.uid())))));

CREATE POLICY "Users can view their connections" ON public.connections AS PERMISSIVE FOR SELECT TO authenticated USING (((from_user_id IN ( SELECT community.id
   FROM community
  WHERE (community.user_id = auth.uid()))) OR (to_user_id IN ( SELECT community.id
   FROM community
  WHERE (community.user_id = auth.uid())))));

CREATE TRIGGER enforce_connection_authorization BEFORE INSERT OR UPDATE ON public.connections FOR EACH ROW EXECUTE FUNCTION enforce_connection_authorization();

CREATE TRIGGER trigger_notify_connection_accepted AFTER UPDATE ON public.connections FOR EACH ROW EXECUTE FUNCTION notify_connection_accepted();

CREATE TRIGGER trigger_notify_connection_request AFTER INSERT OR UPDATE ON public.connections FOR EACH ROW EXECUTE FUNCTION notify_connection_request();

CREATE TRIGGER trigger_update_connection_count AFTER INSERT OR DELETE OR UPDATE ON public.connections FOR EACH ROW EXECUTE FUNCTION update_connection_count();

REVOKE ALL ON FUNCTION enforce_connection_authorization() FROM PUBLIC;

REVOKE ALL ON FUNCTION notify_connection_accepted() FROM PUBLIC;

REVOKE ALL ON FUNCTION notify_connection_request() FROM PUBLIC;

REVOKE ALL ON FUNCTION update_connection_count() FROM PUBLIC;

-- Exact table and column privileges for anon/authenticated, from production's ACLs
-- (read-only extraction, 15 Dec 2026). A local stack grants everything on new tables
-- by default, so revoke first: the tests then see production's privileges, not broader ones.
REVOKE ALL ON public.connections FROM anon, authenticated;
GRANT MAINTAIN, SELECT ON public.connections TO anon;
GRANT DELETE, INSERT, MAINTAIN, SELECT, UPDATE ON public.connections TO authenticated;
