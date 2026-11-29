-- Fixture: get_community_id_from_auth() and the projects/connections rules
-- as live on 2026-11-29 (function body, the eight rules that use it, the
-- account-id rules beside them and the connection trigger, copied from the
-- live catalog). Synthetic accounts only. Throwaway clusters only.
DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE service_role NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, email_confirmed_at timestamptz);
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE OR REPLACE FUNCTION auth.email() RETURNS text LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.email', true), '') $$;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;

CREATE TABLE public.community (
  id uuid PRIMARY KEY, user_id uuid UNIQUE, name text, email text,
  created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.community ENABLE ROW LEVEL SECURITY;
GRANT SELECT (id, user_id, name, created_at), UPDATE ON public.community TO authenticated;
CREATE POLICY community_select ON public.community FOR SELECT TO authenticated USING (true);
CREATE POLICY community_update_self ON public.community FOR UPDATE TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE FUNCTION public.get_community_id_from_auth()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
AS $function$
  SELECT id 
  FROM community 
  WHERE email = auth.email()
  LIMIT 1;
$function$;
GRANT EXECUTE ON FUNCTION public.get_community_id_from_auth() TO anon, authenticated, service_role;
CREATE FUNCTION public.current_community_id() RETURNS uuid LANGUAGE sql STABLE AS $$
  select c.id from public.community c where c.user_id = auth.uid() limit 1 $$;
-- Production definition (the account-id resolver the other rules use).
CREATE FUNCTION public.authz_current_member_id() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp' AS $$
  SELECT c.id FROM community c WHERE c.user_id = auth.uid() LIMIT 1
$$;

CREATE TABLE public.projects (id uuid PRIMARY KEY, title text, status text DEFAULT 'open', creator_id uuid REFERENCES public.community(id));
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.projects TO authenticated;
CREATE POLICY "Creators can delete their projects" ON public.projects FOR DELETE TO public USING (creator_id = get_community_id_from_auth());
CREATE POLICY "Creators can update their projects" ON public.projects FOR UPDATE TO public USING (creator_id = get_community_id_from_auth());
CREATE POLICY "Users can create projects" ON public.projects FOR INSERT TO public WITH CHECK (creator_id = get_community_id_from_auth());
CREATE POLICY projects_delete_creator_only ON public.projects FOR DELETE TO authenticated USING (creator_id = current_community_id());
CREATE POLICY projects_insert_creator_only ON public.projects FOR INSERT TO authenticated WITH CHECK (creator_id = current_community_id());
CREATE POLICY projects_select_authenticated ON public.projects FOR SELECT TO authenticated USING (true);
CREATE POLICY projects_update_creator_only ON public.projects FOR UPDATE TO authenticated USING (creator_id = current_community_id()) WITH CHECK (creator_id = current_community_id());

CREATE TABLE public.connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), from_user_id uuid, to_user_id uuid,
  created_at timestamptz DEFAULT now(), status text DEFAULT 'pending', type text,
  context_type text, context_reason text, context_prompt text, context_outcome text,
  context_status text, context_schedule text, context_completed_at timestamptz, context_completed_by uuid);
ALTER TABLE public.connections ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.connections TO authenticated;
CREATE POLICY "Connections: receiver can update" ON public.connections FOR UPDATE TO authenticated USING (to_user_id = get_community_id_from_auth()) WITH CHECK (to_user_id = get_community_id_from_auth());
CREATE POLICY "Connections: sender can cancel pending" ON public.connections FOR UPDATE TO authenticated USING (from_user_id = get_community_id_from_auth()) WITH CHECK (from_user_id = get_community_id_from_auth());
CREATE POLICY "Users can cancel sent connection requests" ON public.connections FOR UPDATE TO public USING ((from_user_id = get_community_id_from_auth()) AND (status = 'pending'::text)) WITH CHECK ((from_user_id = get_community_id_from_auth()) AND (status = ANY (ARRAY['pending'::text, 'canceled'::text])));
CREATE POLICY "Users can cancel sent requests" ON public.connections FOR UPDATE TO public USING ((from_user_id = get_community_id_from_auth()) AND (status = 'pending'::text)) WITH CHECK ((from_user_id = get_community_id_from_auth()) AND (status = 'canceled'::text));
CREATE POLICY "Users can create connection requests" ON public.connections FOR INSERT TO public WITH CHECK (from_user_id = get_community_id_from_auth());
CREATE POLICY "Users can create connections" ON public.connections FOR INSERT TO authenticated WITH CHECK (from_user_id IN (SELECT community.id FROM community WHERE community.user_id = auth.uid()));
CREATE POLICY "Users can delete their connections" ON public.connections FOR DELETE TO authenticated USING ((from_user_id IN (SELECT community.id FROM community WHERE community.user_id = auth.uid())) OR (to_user_id IN (SELECT community.id FROM community WHERE community.user_id = auth.uid())));
CREATE POLICY "Users can update their connections" ON public.connections FOR UPDATE TO authenticated USING ((from_user_id IN (SELECT community.id FROM community WHERE community.user_id = auth.uid())) OR (to_user_id IN (SELECT community.id FROM community WHERE community.user_id = auth.uid())));
CREATE POLICY "Users can view their connections" ON public.connections FOR SELECT TO authenticated USING ((from_user_id IN (SELECT community.id FROM community WHERE community.user_id = auth.uid())) OR (to_user_id IN (SELECT community.id FROM community WHERE community.user_id = auth.uid())));
CREATE FUNCTION public.enforce_connection_authorization() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public', 'pg_temp' AS $function$
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM community c WHERE c.id = NEW.from_user_id AND c.user_id = auth.uid()) THEN
      RAISE EXCEPTION 'Connection requests can only be sent as yourself' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF NOT (EXISTS (SELECT 1 FROM community c WHERE c.id = OLD.from_user_id AND c.user_id = auth.uid())
       OR EXISTS (SELECT 1 FROM community c WHERE c.id = OLD.to_user_id AND c.user_id = auth.uid())) THEN
    RAISE EXCEPTION 'Only the two members on a connection can change it' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END; $function$;
CREATE TRIGGER enforce_connection_authorization BEFORE INSERT OR UPDATE ON public.connections
  FOR EACH ROW EXECUTE FUNCTION public.enforce_connection_authorization();

-- Accounts. Ana has edited her own profile email to Bob's sign-in email
-- (her row comes first in the table, as a row edited earlier would).
INSERT INTO auth.users VALUES
  ('a0000000-0000-4000-8000-00000000000a', 'ana@example.test', now()),
  ('b0000000-0000-4000-8000-00000000000b', 'bob@example.test', now()),
  ('10000000-0000-4000-8000-0000000000aa', 'lee@example.test', now()),   -- legacy only, confirmed
  ('20000000-0000-4000-8000-0000000000bb', 'una@example.test', NULL),    -- legacy only, unconfirmed
  ('30000000-0000-4000-8000-0000000000cc', 'dup@example.test', now()),   -- own profile and a legacy row
  ('c0000000-0000-4000-8000-00000000000c', 'cy@example.test', now()),    -- third member, for connection rules
  ('40000000-0000-4000-8000-0000000000dd', 'kim@example.test', now()),   -- legacy only; legacy email differs in case/spaces
  ('50000000-0000-4000-8000-0000000000ee', 'twin@example.test', now()),  -- two legacy rows, different ages
  ('60000000-0000-4000-8000-0000000000ff', 'tie@example.test', now()),   -- two legacy rows, same age
  ('70000000-0000-4000-8000-000000000011', 'max@example.test', now());   -- claims Lee's legacy row in a test
INSERT INTO public.community (id, user_id, name, email, created_at) VALUES
  ('a1000000-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-00000000000a', 'Ana', 'bob@example.test', '2026-01-02'),
  ('d1000000-0000-4000-8000-0000000000dd', NULL, 'Dup (legacy)', 'dup@example.test', '2026-01-01'),
  ('b1000000-0000-4000-8000-00000000000b', 'b0000000-0000-4000-8000-00000000000b', 'Bob', 'bob@example.test', '2026-01-03'),
  ('11000000-0000-4000-8000-0000000000aa', NULL, 'Lee (legacy)', 'lee@example.test', '2026-01-04'),
  ('21000000-0000-4000-8000-0000000000bb', NULL, 'Una (legacy)', 'una@example.test', '2026-01-05'),
  ('31000000-0000-4000-8000-0000000000cc', '30000000-0000-4000-8000-0000000000cc', 'Dup', 'dup@example.test', '2026-01-06'),
  ('c1000000-0000-4000-8000-00000000000c', 'c0000000-0000-4000-8000-00000000000c', 'Cy', 'cy@example.test', '2026-01-07'),
  ('41000000-0000-4000-8000-0000000000dd', NULL, 'Kim (legacy)', '  Kim@Example.TEST ', '2026-01-08'),
  ('59000000-0000-4000-8000-0000000000ee', NULL, 'Twin (newer legacy)', 'twin@example.test', '2026-01-10'),
  ('58000000-0000-4000-8000-0000000000ee', NULL, 'Twin (older legacy)', 'TWIN@example.test', '2026-01-09'),
  ('62000000-0000-4000-8000-0000000000ff', NULL, 'Tie (legacy b)', 'tie@example.test', '2026-01-11'),
  ('61000000-0000-4000-8000-0000000000ff', NULL, 'Tie (legacy a)', 'tie@example.test', '2026-01-11');
INSERT INTO public.projects VALUES
  ('a2000000-0000-4000-8000-00000000000a', 'Ana project', 'open', 'a1000000-0000-4000-8000-00000000000a'),
  ('b2000000-0000-4000-8000-00000000000b', 'Bob project', 'open', 'b1000000-0000-4000-8000-00000000000b'),
  ('12000000-0000-4000-8000-0000000000aa', 'Lee legacy project', 'open', '11000000-0000-4000-8000-0000000000aa'),
  ('22000000-0000-4000-8000-0000000000bb', 'Una legacy project', 'open', '21000000-0000-4000-8000-0000000000bb'),
  ('d2000000-0000-4000-8000-0000000000dd', 'Dup legacy project', 'open', 'd1000000-0000-4000-8000-0000000000dd'),
  ('32000000-0000-4000-8000-0000000000cc', 'Dup project', 'open', '31000000-0000-4000-8000-0000000000cc');
INSERT INTO public.connections (id, from_user_id, to_user_id, status) VALUES
  ('ab000000-0000-4000-8000-0000000000ab', 'a1000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000b', 'pending'),
  -- Between Ana and Cy only: Bob is on neither.
  ('ac000000-0000-4000-8000-0000000000ac', 'a1000000-0000-4000-8000-00000000000a', 'c1000000-0000-4000-8000-00000000000c', 'pending'),
  ('ca000000-0000-4000-8000-0000000000ca', 'c1000000-0000-4000-8000-00000000000c', 'a1000000-0000-4000-8000-00000000000a', 'pending');
