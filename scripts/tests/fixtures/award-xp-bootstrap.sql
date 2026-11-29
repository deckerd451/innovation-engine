-- Fixture: award_xp and the community XP columns as live on 2026-11-29
-- (function body, execute privilege, column grants and the self-update policy
-- copied from the live catalog). Synthetic test member only. Throwaway
-- clusters only.
DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE service_role NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
CREATE TABLE public.community (
  id uuid PRIMARY KEY, user_id uuid UNIQUE, xp integer NOT NULL DEFAULT 0,
  level integer NOT NULL DEFAULT 1, updated_at timestamptz);
CREATE TABLE public.activity_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), auth_user_id uuid, community_user_id uuid,
  action_type text, details jsonb, created_at timestamptz DEFAULT now());
ALTER TABLE public.community ENABLE ROW LEVEL SECURITY;
GRANT SELECT, UPDATE ON public.community TO authenticated;
CREATE POLICY community_select ON public.community FOR SELECT TO authenticated USING (true);
CREATE POLICY community_update_self ON public.community FOR UPDATE TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE FUNCTION public.award_xp(amount integer, action_type text, details jsonb DEFAULT NULL::jsonb)
 RETURNS TABLE(new_xp integer, new_level integer, did_level_up boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
  current_xp INTEGER;
  current_level INTEGER;
  new_xp_value INTEGER;
  new_level_value INTEGER;
  community_id_val UUID;
  did_level_up_val BOOLEAN := FALSE;
BEGIN
  SELECT id, xp, level INTO community_id_val, current_xp, current_level
  FROM public.community
  WHERE user_id = auth.uid()
  LIMIT 1;

  IF community_id_val IS NULL THEN
    RAISE EXCEPTION 'User profile not found';
  END IF;

  new_xp_value := current_xp + amount;

  CASE
    WHEN new_xp_value >= 50000 THEN new_level_value := 10;
    WHEN new_xp_value >= 25000 THEN new_level_value := 9;
    WHEN new_xp_value >= 10000 THEN new_level_value := 8;
    WHEN new_xp_value >= 5000 THEN new_level_value := 7;
    WHEN new_xp_value >= 2000 THEN new_level_value := 6;
    WHEN new_xp_value >= 1000 THEN new_level_value := 5;
    WHEN new_xp_value >= 500 THEN new_level_value := 4;
    WHEN new_xp_value >= 250 THEN new_level_value := 3;
    WHEN new_xp_value >= 100 THEN new_level_value := 2;
    ELSE new_level_value := 1;
  END CASE;

  IF new_level_value > current_level THEN
    did_level_up_val := TRUE;
  END IF;

  UPDATE public.community
  SET xp = new_xp_value, level = new_level_value, updated_at = NOW()
  WHERE id = community_id_val;

  INSERT INTO public.activity_log (auth_user_id, community_user_id, action_type, details)
  VALUES (auth.uid(), community_id_val, action_type, details);

  RETURN QUERY SELECT new_xp_value, new_level_value, did_level_up_val;
END;
$function$;
REVOKE ALL ON FUNCTION public.award_xp(integer, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.award_xp(integer, text, jsonb) TO authenticated, service_role;

INSERT INTO public.community (id, user_id) VALUES
  ('cccccccc-0000-4000-8000-00000000000a', 'aaaaaaaa-0000-4000-8000-00000000000a');
