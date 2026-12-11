-- DISPOSABLE LOCAL DATABASE ONLY. Never run this against a Supabase project.
--
-- The production surface that keeps community.connection_count, as read from
-- the production catalog on 2026-12-10 (read-only queries):
--   - public.update_connection_count() is SECURITY INVOKER, owned by
--     postgres, and runs AFTER INSERT OR UPDATE OR DELETE on connections.
--   - community has RLS (not forced); members may update only their own row
--     (user_id = auth.uid()).
-- The function body below is copied byte for byte; the test checks its md5
-- against production's (5fee53a0c412d26cf235d939e62cd60e). Columns and
-- policies not involved are left out.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth, public TO authenticated, anon;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated, anon;

CREATE TABLE public.community (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid UNIQUE,
  name text,
  connection_count integer DEFAULT 0
);
ALTER TABLE public.community ENABLE ROW LEVEL SECURITY;
CREATE POLICY community_select ON public.community FOR SELECT TO authenticated USING (true);
CREATE POLICY community_update_self ON public.community FOR UPDATE TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
GRANT SELECT, UPDATE ON public.community TO authenticated;

CREATE TABLE public.connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  from_user_id uuid REFERENCES public.community(id),
  to_user_id uuid REFERENCES public.community(id),
  status text NOT NULL DEFAULT 'pending'
);
ALTER TABLE public.connections ENABLE ROW LEVEL SECURITY;
CREATE POLICY connections_participants_select ON public.connections FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.community c WHERE c.user_id = auth.uid() AND c.id IN (from_user_id, to_user_id)));
CREATE POLICY connections_sender_insert ON public.connections FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.community c WHERE c.user_id = auth.uid() AND c.id = from_user_id));
CREATE POLICY connections_participants_update ON public.connections FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.community c WHERE c.user_id = auth.uid() AND c.id IN (from_user_id, to_user_id)));
CREATE POLICY connections_participants_delete ON public.connections FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.community c WHERE c.user_id = auth.uid() AND c.id IN (from_user_id, to_user_id)));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.connections TO authenticated;

CREATE OR REPLACE FUNCTION public.update_connection_count()
 RETURNS trigger
 LANGUAGE plpgsql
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
$function$;
DO $$ BEGIN CREATE ROLE service_role NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
-- Production ACL: {postgres=X/postgres,service_role=X/postgres}.
REVOKE ALL ON FUNCTION public.update_connection_count() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_connection_count() TO service_role;
CREATE TRIGGER trigger_update_connection_count AFTER INSERT OR DELETE OR UPDATE ON public.connections
  FOR EACH ROW EXECUTE FUNCTION update_connection_count();

-- Members: A, B, C signed in; D imported and never claimed.
INSERT INTO public.community (id, user_id, name) VALUES
  ('10000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-00000000000a', 'Member A'),
  ('10000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-00000000000b', 'Member B'),
  ('10000000-0000-4000-8000-00000000000c', '00000000-0000-4000-8000-00000000000c', 'Member C'),
  ('10000000-0000-4000-8000-00000000000d', NULL, 'Member D');
-- Drift, as in production: B and C are connected (accepted as B, so C's
-- count was never written), and D's count was left at NULL with nothing.
SET ROLE postgres;
ALTER TABLE public.connections DISABLE TRIGGER trigger_update_connection_count;
INSERT INTO public.connections (from_user_id, to_user_id, status) VALUES
  ('10000000-0000-4000-8000-00000000000c', '10000000-0000-4000-8000-00000000000b', 'accepted');
ALTER TABLE public.connections ENABLE TRIGGER trigger_update_connection_count;
UPDATE public.community SET connection_count = 1 WHERE id = '10000000-0000-4000-8000-00000000000b';
UPDATE public.community SET connection_count = 0 WHERE id = '10000000-0000-4000-8000-00000000000c';
UPDATE public.community SET connection_count = NULL WHERE id = '10000000-0000-4000-8000-00000000000d';
RESET ROLE;
