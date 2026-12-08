-- CharlestonHacks hackathon projects in Discover, claimed and published by
-- their teams (plan: "CharlestonHacks projects in Discover", 2026-12-07).
--
-- A project is shown only after a team member claims it with a claim code
-- the owner sends, and chooses to publish it. Each person chooses separately
-- whether their name is shown and whether people can message them, and can
-- withdraw at once (their claim row is deleted, nothing is kept).
--
--   - hackathon_projects: the 15 gallery-visible projects from
--     data/external-knowledge.json (title, summary and tech only, as authorized
--     on 2026-12-03), seeded unpublished. No names, emails or schools.
--   - hackathon_project_claims: who claimed what, and their own choices.
--   - hackathon_project_claim_codes: a SHA-256 hash of each code, never the
--     code; 90-day expiry; revocable.
--   - hackathon_claim_attempts: claim attempts per member, for the 10-per-hour
--     limit.
--
-- No table is readable or writable by anon or authenticated directly: every
-- read and change goes through the SECURITY DEFINER functions below, which
-- check the caller first. Admin functions check private.is_admin().
-- Rollback: supabase/sql/rollback/20261208_hackathon_projects_rollback.sql.

BEGIN;

DO $$
BEGIN
  IF to_regprocedure('private.is_admin()') IS NULL THEN
    RAISE EXCEPTION 'private.is_admin() not found. Nothing was changed.';
  END IF;
  IF to_regprocedure('extensions.digest(text, text)') IS NULL
     OR to_regprocedure('extensions.gen_random_bytes(integer)') IS NULL THEN
    RAISE EXCEPTION 'pgcrypto (schema extensions) not found. Nothing was changed.';
  END IF;
  IF to_regclass('public.hackathon_projects') IS NOT NULL THEN
    RAISE EXCEPTION 'public.hackathon_projects already exists. Nothing was changed.';
  END IF;
END $$;

CREATE TABLE public.hackathon_projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_url text NOT NULL UNIQUE
    CHECK (source_url ~ '^https://([a-z0-9-]+\.)?devpost\.com/[^[:space:]]+$'),
  hackathon text NOT NULL CHECK (char_length(btrim(hackathon)) BETWEEN 1 AND 120),
  submitted_at timestamptz,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 120),
  summary text NOT NULL CHECK (char_length(summary) <= 600),
  built_with text[] NOT NULL DEFAULT '{}'::text[] CHECK (cardinality(built_with) <= 20),
  -- The team's own summary, when a claimer rewrites it.
  team_summary text CHECK (team_summary IS NULL OR char_length(btrim(team_summary)) BETWEEN 20 AND 600),
  status text NOT NULL DEFAULT 'unknown'
    CHECK (status IN ('unknown', 'active', 'open_to_help', 'done')),
  -- Shares the platform's name: found as context, never recommended.
  context_only boolean NOT NULL DEFAULT false,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.hackathon_project_claims (
  project_id uuid NOT NULL REFERENCES public.hackathon_projects(id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.community(id) ON DELETE CASCADE,
  show_name boolean NOT NULL DEFAULT false,
  allow_messages boolean NOT NULL DEFAULT false,
  claimed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, member_id)
);
CREATE INDEX hackathon_project_claims_member_idx ON public.hackathon_project_claims (member_id);

CREATE TABLE public.hackathon_project_claim_codes (
  project_id uuid PRIMARY KEY REFERENCES public.hackathon_projects(id) ON DELETE CASCADE,
  code_hash bytea NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_by uuid REFERENCES public.community(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.hackathon_claim_attempts (
  member_id uuid NOT NULL REFERENCES public.community(id) ON DELETE CASCADE,
  attempted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hackathon_claim_attempts_member_idx ON public.hackathon_claim_attempts (member_id, attempted_at);

ALTER TABLE public.hackathon_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hackathon_project_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hackathon_project_claim_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hackathon_claim_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hackathon_projects, public.hackathon_project_claims,
  public.hackathon_project_claim_codes, public.hackathon_claim_attempts FROM PUBLIC, anon, authenticated;

-- The signed-in member: by account id only, never by email; disabled
-- members count as no one.
CREATE FUNCTION private.hackathon_member()
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT c.id FROM public.community c
   WHERE c.user_id = (SELECT auth.uid()) AND COALESCE(c.is_disabled, false) = false
   ORDER BY c.created_at NULLS LAST, c.id
   LIMIT 1;
$$;
REVOKE ALL ON FUNCTION private.hackathon_member() FROM PUBLIC, anon, authenticated;

-- Codes are compared in one form: upper case, letters and digits only.
CREATE FUNCTION private.hackathon_code_hash(p_code text)
RETURNS bytea
LANGUAGE sql IMMUTABLE
SET search_path = ''
AS $$
  SELECT extensions.digest(upper(regexp_replace(COALESCE(p_code, ''), '[^A-Za-z0-9]', '', 'g')), 'sha256');
$$;
REVOKE ALL ON FUNCTION private.hackathon_code_hash(text) FROM PUBLIC, anon, authenticated;

-- Changes to a project's claims or publication take its row lock first, so
-- a publish and the last withdrawal cannot pass each other.
CREATE FUNCTION private.hackathon_lock_project(p_project uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  PERFORM 1 FROM public.hackathon_projects p WHERE p.id = p_project FOR UPDATE;
END;
$$;
REVOKE ALL ON FUNCTION private.hackathon_lock_project(uuid) FROM PUBLIC, anon, authenticated;

-- A project with no claimers cannot stay published.
CREATE FUNCTION private.hackathon_unpublish_if_unclaimed(p_project uuid)
RETURNS void
LANGUAGE sql
SET search_path = ''
AS $$
  UPDATE public.hackathon_projects p SET published_at = NULL, updated_at = now()
   WHERE p.id = p_project AND p.published_at IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.hackathon_project_claims k WHERE k.project_id = p_project);
$$;
REVOKE ALL ON FUNCTION private.hackathon_unpublish_if_unclaimed(uuid) FROM PUBLIC, anon, authenticated;

-- Claim a project with the code from its claim link. Outcomes: 'claimed'
-- (also when already claimed), 'invalid' (unknown, expired or revoked: never
-- says which), 'rate_limited' (10 attempts an hour), 'not_signed_in'.
CREATE FUNCTION public.claim_hackathon_project(p_code text)
RETURNS TABLE (project_id uuid, outcome text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_member uuid := private.hackathon_member();
  v_project uuid;
BEGIN
  IF v_member IS NULL THEN
    RETURN QUERY SELECT NULL::uuid, 'not_signed_in'::text; RETURN;
  END IF;
  -- One claim at a time per member, so parallel requests cannot pass the
  -- limit together.
  PERFORM pg_advisory_xact_lock(hashtextextended('hackathon-claim:' || v_member::text, 0));
  DELETE FROM public.hackathon_claim_attempts a
   WHERE a.member_id = v_member AND a.attempted_at < now() - interval '1 hour';
  IF (SELECT count(*) FROM public.hackathon_claim_attempts a WHERE a.member_id = v_member) >= 10 THEN
    RETURN QUERY SELECT NULL::uuid, 'rate_limited'::text; RETURN;
  END IF;
  INSERT INTO public.hackathon_claim_attempts (member_id) VALUES (v_member);
  SELECT c.project_id INTO v_project FROM public.hackathon_project_claim_codes c
   WHERE c.code_hash = private.hackathon_code_hash(p_code)
     AND c.revoked_at IS NULL AND c.expires_at > now();
  IF v_project IS NULL THEN
    RETURN QUERY SELECT NULL::uuid, 'invalid'::text; RETURN;
  END IF;
  INSERT INTO public.hackathon_project_claims (project_id, member_id)
  VALUES (v_project, v_member) ON CONFLICT DO NOTHING;
  RETURN QUERY SELECT v_project, 'claimed'::text;
END;
$$;

-- The caller's claimed projects, their own choices, and their teammates who
-- also claimed (names only, so a team can see who else has; hidden and
-- disabled members are never named).
CREATE FUNCTION public.my_hackathon_projects()
RETURNS TABLE (id uuid, source_url text, hackathon text, submitted_at timestamptz, title text,
  summary text, team_summary text, built_with text[], status text, published boolean,
  show_name boolean, allow_messages boolean, claimed_at timestamptz, teammates jsonb)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p.id, p.source_url, p.hackathon, p.submitted_at, p.title, p.summary, p.team_summary,
         p.built_with, p.status, p.published_at IS NOT NULL, k.show_name, k.allow_messages, k.claimed_at,
         COALESCE((SELECT jsonb_agg(jsonb_build_object('name', COALESCE(c.name, 'A member')) ORDER BY o.claimed_at)
                     FROM public.hackathon_project_claims o JOIN public.community c ON c.id = o.member_id
                    WHERE o.project_id = p.id AND o.member_id <> k.member_id
                      AND COALESCE(c.is_disabled, false) = false AND COALESCE(c.is_hidden, false) = false), '[]'::jsonb)
    FROM public.hackathon_project_claims k
    JOIN public.hackathon_projects p ON p.id = k.project_id
   WHERE k.member_id = private.hackathon_member()
   ORDER BY k.claimed_at DESC;
$$;

-- A claimer's choices. NULL leaves a choice as it is. p_publish, p_status
-- and p_team_summary are the project's (any claimer); p_show_name and
-- p_allow_messages are the caller's own. p_clear_summary goes back to
-- Devpost's text.
CREATE FUNCTION public.set_hackathon_project_choices(
  p_project uuid,
  p_publish boolean DEFAULT NULL,
  p_status text DEFAULT NULL,
  p_team_summary text DEFAULT NULL,
  p_clear_summary boolean DEFAULT false,
  p_show_name boolean DEFAULT NULL,
  p_allow_messages boolean DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_member uuid := private.hackathon_member();
BEGIN
  PERFORM private.hackathon_lock_project(p_project);
  IF v_member IS NULL OR NOT EXISTS (
       SELECT 1 FROM public.hackathon_project_claims k WHERE k.project_id = p_project AND k.member_id = v_member) THEN
    RAISE EXCEPTION 'Only a member who claimed this project can change it.' USING ERRCODE = '42501';
  END IF;
  IF p_status IS NOT NULL AND p_status NOT IN ('unknown', 'active', 'open_to_help', 'done') THEN
    RAISE EXCEPTION 'Unknown status.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.hackathon_projects p SET
    published_at = CASE WHEN p_publish IS NULL THEN p.published_at
                        WHEN p_publish THEN COALESCE(p.published_at, now()) ELSE NULL END,
    status = COALESCE(p_status, p.status),
    team_summary = CASE WHEN p_clear_summary THEN NULL
                        WHEN p_team_summary IS NOT NULL THEN btrim(p_team_summary) ELSE p.team_summary END,
    updated_at = now()
   WHERE p.id = p_project;
  UPDATE public.hackathon_project_claims k SET
    show_name = COALESCE(p_show_name, k.show_name),
    allow_messages = COALESCE(p_allow_messages, k.allow_messages)
   WHERE k.project_id = p_project AND k.member_id = v_member;
END;
$$;

-- Withdraw the caller's own claim: the row is deleted. The last claimer
-- leaving unpublishes the project.
CREATE FUNCTION public.withdraw_hackathon_project_claim(p_project uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.hackathon_lock_project(p_project);
  DELETE FROM public.hackathon_project_claims k
   WHERE k.project_id = p_project AND k.member_id = private.hackathon_member();
  PERFORM private.hackathon_unpublish_if_unclaimed(p_project);
END;
$$;

-- What Discover reads: published projects only, names only of claimers who
-- chose to show them, and whether anyone allows messages (never who).
CREATE FUNCTION public.published_hackathon_projects()
RETURNS TABLE (id uuid, source_url text, hackathon text, submitted_at timestamptz, title text,
  summary text, built_with text[], status text, context_only boolean, team jsonb, can_message boolean)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p.id, p.source_url, p.hackathon, p.submitted_at, p.title,
         COALESCE(p.team_summary, p.summary), p.built_with, p.status, p.context_only,
         COALESCE((SELECT jsonb_agg(jsonb_build_object('name', c.name) ORDER BY k.claimed_at)
                     FROM public.hackathon_project_claims k JOIN public.community c ON c.id = k.member_id
                    WHERE k.project_id = p.id AND k.show_name AND c.name IS NOT NULL
                      AND COALESCE(c.is_disabled, false) = false AND COALESCE(c.is_hidden, false) = false), '[]'::jsonb),
         EXISTS (SELECT 1 FROM public.hackathon_project_claims k JOIN public.community c ON c.id = k.member_id
                  WHERE k.project_id = p.id AND k.allow_messages AND COALESCE(c.is_disabled, false) = false)
    FROM public.hackathon_projects p
   WHERE p.published_at IS NOT NULL AND private.hackathon_member() IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.hackathon_project_claims k WHERE k.project_id = p.id)
   ORDER BY p.submitted_at DESC NULLS LAST, p.title;
$$;

-- "Ask the team": the claimers of a published project who allow messages,
-- for a signed-in member who chose to contact them. They opted in to this.
CREATE FUNCTION public.hackathon_team_contacts(p_project uuid)
RETURNS TABLE (member_id uuid, name text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT c.id, c.name
    FROM public.hackathon_project_claims k
    JOIN public.hackathon_projects p ON p.id = k.project_id
    JOIN public.community c ON c.id = k.member_id
   WHERE k.project_id = p_project AND p.published_at IS NOT NULL AND k.allow_messages
     AND COALESCE(c.is_disabled, false) = false
     AND private.hackathon_member() IS NOT NULL AND k.member_id <> private.hackathon_member()
   ORDER BY k.claimed_at;
$$;

-- Admin: a new claim code for a project (replaces any earlier one). The code
-- is returned once and stored only as a hash.
CREATE FUNCTION public.admin_create_hackathon_claim_code(p_project uuid, p_days integer DEFAULT 90)
RETURNS TABLE (code text, expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_bytes bytea;
  v_code text := '';
  v_expires timestamptz;
BEGIN
  IF NOT private.is_admin() THEN
    RAISE EXCEPTION 'Admins only.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.hackathon_projects p WHERE p.id = p_project) THEN
    RAISE EXCEPTION 'Unknown project.' USING ERRCODE = '22023';
  END IF;
  IF p_days IS NULL OR p_days NOT BETWEEN 1 AND 365 THEN
    RAISE EXCEPTION 'A code lasts 1 to 365 days.' USING ERRCODE = '22023';
  END IF;
  v_bytes := extensions.gen_random_bytes(12);
  FOR i IN 0..11 LOOP
    v_code := v_code || substr(v_alphabet, 1 + (get_byte(v_bytes, i) % char_length(v_alphabet)), 1);
  END LOOP;
  v_expires := now() + make_interval(days => p_days);
  INSERT INTO public.hackathon_project_claim_codes (project_id, code_hash, expires_at, revoked_at, created_by, created_at)
  VALUES (p_project, private.hackathon_code_hash(v_code), v_expires, NULL, private.hackathon_member(), now())
  ON CONFLICT ON CONSTRAINT hackathon_project_claim_codes_pkey DO UPDATE
    SET code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at, revoked_at = NULL,
        created_by = EXCLUDED.created_by, created_at = EXCLUDED.created_at;
  RETURN QUERY SELECT substr(v_code, 1, 4) || '-' || substr(v_code, 5, 4) || '-' || substr(v_code, 9, 4), v_expires;
END;
$$;

CREATE FUNCTION public.admin_revoke_hackathon_claim_code(p_project uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.is_admin() THEN
    RAISE EXCEPTION 'Admins only.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.hackathon_project_claim_codes c SET revoked_at = now()
   WHERE c.project_id = p_project AND c.revoked_at IS NULL;
END;
$$;

-- Admin: every project, its code's state and its claimers with their choices.
CREATE FUNCTION public.admin_hackathon_projects()
RETURNS TABLE (id uuid, title text, hackathon text, source_url text, published boolean, status text,
  context_only boolean, code_state text, code_expires_at timestamptz, claimers jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.is_admin() THEN
    RAISE EXCEPTION 'Admins only.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT p.id, p.title, p.hackathon, p.source_url, p.published_at IS NOT NULL, p.status, p.context_only,
         CASE WHEN c.project_id IS NULL THEN 'none' WHEN c.revoked_at IS NOT NULL THEN 'revoked'
              WHEN c.expires_at <= now() THEN 'expired' ELSE 'active' END,
         c.expires_at,
         COALESCE((SELECT jsonb_agg(jsonb_build_object('member_id', m.id, 'name', m.name, 'show_name', k.show_name,
                                                       'allow_messages', k.allow_messages, 'claimed_at', k.claimed_at)
                                    ORDER BY k.claimed_at)
                     FROM public.hackathon_project_claims k JOIN public.community m ON m.id = k.member_id
                    WHERE k.project_id = p.id), '[]'::jsonb)
    FROM public.hackathon_projects p
    LEFT JOIN public.hackathon_project_claim_codes c ON c.project_id = p.id
   ORDER BY p.hackathon, p.title;
END;
$$;

-- Admin: unpublish (never publish: only a team member can).
CREATE FUNCTION public.admin_unpublish_hackathon_project(p_project uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.is_admin() THEN
    RAISE EXCEPTION 'Admins only.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.hackathon_projects p SET published_at = NULL, updated_at = now()
   WHERE p.id = p_project AND p.published_at IS NOT NULL;
END;
$$;

-- Admin: remove a wrong claim.
CREATE FUNCTION public.admin_remove_hackathon_claim(p_project uuid, p_member uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.is_admin() THEN
    RAISE EXCEPTION 'Admins only.' USING ERRCODE = '42501';
  END IF;
  PERFORM private.hackathon_lock_project(p_project);
  DELETE FROM public.hackathon_project_claims k WHERE k.project_id = p_project AND k.member_id = p_member;
  PERFORM private.hackathon_unpublish_if_unclaimed(p_project);
END;
$$;

REVOKE ALL ON FUNCTION
  public.claim_hackathon_project(text),
  public.my_hackathon_projects(),
  public.set_hackathon_project_choices(uuid, boolean, text, text, boolean, boolean, boolean),
  public.withdraw_hackathon_project_claim(uuid),
  public.published_hackathon_projects(),
  public.hackathon_team_contacts(uuid),
  public.admin_create_hackathon_claim_code(uuid, integer),
  public.admin_revoke_hackathon_claim_code(uuid),
  public.admin_hackathon_projects(),
  public.admin_unpublish_hackathon_project(uuid),
  public.admin_remove_hackathon_claim(uuid, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  public.claim_hackathon_project(text),
  public.my_hackathon_projects(),
  public.set_hackathon_project_choices(uuid, boolean, text, text, boolean, boolean, boolean),
  public.withdraw_hackathon_project_claim(uuid),
  public.published_hackathon_projects(),
  public.hackathon_team_contacts(uuid),
  public.admin_create_hackathon_claim_code(uuid, integer),
  public.admin_revoke_hackathon_claim_code(uuid),
  public.admin_hackathon_projects(),
  public.admin_unpublish_hackathon_project(uuid),
  public.admin_remove_hackathon_claim(uuid, uuid)
  TO authenticated;

-- The 15 gallery-visible projects authorized on 2026-12-03, unpublished.
INSERT INTO public.hackathon_projects (source_url, hackathon, submitted_at, title, summary, built_with, context_only)
VALUES
  ('https://innovation-engine.devpost.com/submissions/681322-sc-innovation-hub', 'Innovation Engine hackathon 2025 (CharlestonHacks)', '2025-06-01T22:53:43.000Z'::timestamptz, 'SC Innovation Hub', 'We built SC Innovation Hub as a digital platform that unites South Carolina’s tech, AI, cyber, and innovation communities in one centralized, searchable, and scalable hub. The goal is to connect people to opportunities, highlight companies doing incredible work in the community.', ARRAY['react', 'next.js', 'tailwind', 'css', 'api', 'routes', 'node.js', 'zod', 'postgresql', 'prisma', 'orm', 'nextauth']::text[], false),
  ('https://innovation-engine.devpost.com/submissions/691078-innovation-engine', 'Innovation Engine hackathon 2025 (CharlestonHacks)', '2025-06-05T20:32:11.000Z'::timestamptz, 'Innovation Engine', 'Connects startups with stakeholders and resources using AI-powered matching to help them grow. There are two separate onboarding paths / login journeys, as a startup and as a stakeholder. On the startup portion of the app, there is an AI powered bot that can serve as a virtual concierge to answer questions and steer…', ARRAY['typescript', 'node.js', 'botpress', 'clerk', 'vercel']::text[], true),
  ('https://innovation-engine.devpost.com/submissions/719893-build-carolina-graduate-showcase', 'Innovation Engine hackathon 2025 (CharlestonHacks)', '2025-06-23T21:59:23.000Z'::timestamptz, 'Build Carolina Graduate Showcase', 'GradShowcase is a platform designed to bridge the gap between recent graduates and potential employers. The problem we aimed to solve is the difficulty new grads often face when trying to display their work in a professional, searchable way. Our solution is an interactive showcase platform that allows graduates to…', ARRAY['html', 'css', 'tailwind', 'typescript', 'javascript', 'firebase', 'node.js', 'github', 'figma']::text[], false),
  ('https://innovation-engine.devpost.com/submissions/720674-volunteerfinder-charleston-parks-conservancy', 'Innovation Engine hackathon 2025 (CharlestonHacks)', '2025-06-24T13:10:20.000Z'::timestamptz, 'VolunteerFinder (Charleston Parks Conservancy)', 'VolunteerFinder allows administrators from the Charleston Parks Conservancy to easily identify and contact local organizations that can provide resources in the form of project volunteers. It automates data collection (free text → keyword → Google Places scrape → website identification → website scraping → volunteer…', ARRAY['railway', 'replit', 'claude', 'python', 'javascript', 'html', 'css', 'openai', 'sqlite', 'chromadb']::text[], false),
  ('https://innovation-engine.devpost.com/submissions/726550-social-connection-web-app', 'Innovation Engine hackathon 2025 (CharlestonHacks)', '2025-06-27T23:30:38.000Z'::timestamptz, 'Social Connection web app', '"Imagine if your neighborhood was as connected as your online world. Our project, [App Name], is a hyper-local social media platform designed to bring communities closer together. Whether you''re looking to find a jogging buddy, or discover events around the corner — our app makes it easy to connect with people nearby…', ARRAY['python', 'react', 'hibernate', 'h2']::text[], false),
  ('https://harborhack-2026.devpost.com/submissions/1258634-milly-bays', 'HarborHack 2026 (CharlestonHacks)', '2026-10-23T23:17:00.000Z'::timestamptz, 'Milly Bays', 'When someone uploads an image to our site, an agent calculates a price for the item and then generates a Billy Mays style advertisement for the item.', ARRAY['python']::text[], false),
  ('https://harborhack-2026.devpost.com/submissions/1258635-disastermaps', 'HarborHack 2026 (CharlestonHacks)', '2026-10-23T23:17:12.000Z'::timestamptz, 'DisasterMaps', 'DisasterMaps is an AI-powered disaster response platform that connects communities, emergency responders, and relief organizations through a single real-time coordination network. Using agentic AI, DisasterMaps identifies hazards, tracks shelter needs, inventories donated supplies through image recognition, and…', ARRAY['flask', 'gemini', 'claude', 'codex', 'psycopg', 'server-sent-events', 'gunicorn', 'gevent', 'docker', 'digitalocean', 'cloudflare', 'github']::text[], false),
  ('https://harborhack-2026.devpost.com/submissions/1258636-kinetech-ai', 'HarborHack 2026 (CharlestonHacks)', '2026-10-23T23:17:38.000Z'::timestamptz, 'Kinetech AI', 'Throwing-arm overuse is one of the most common problems in youth and amateur baseball. The tools that actually measure pitching mechanics are motion-capture labs that cost hundreds of thousands of dollars, or phone apps that print a single black-box "score" with no evidence behind it. Most coaches, parents and…', ARRAY['nextjs', 'typescript', 'postgresql', 'mediapipe', 'opencv', 'ffmpeg', 'vercel', 'fly.io', 'mux', 'elevenlabs', 'openai', 'three.js']::text[], false),
  ('https://harborhack-2026.devpost.com/submissions/1258668-hydra', 'HarborHack 2026 (CharlestonHacks)', '2026-10-24T00:36:47.000Z'::timestamptz, 'Hydra', 'Hydra is a macOS app that puts those sessions on a Kanban board. Each card is a live Claude Code session in its own git worktree. You work one card at a time in the cockpit. Its headline shows the goal, the progress, and Claude''s last message. When you answer or approve, Hydra moves you to the next session that needs…', ARRAY['electron', 'node.js', 'claude']::text[], false),
  ('https://harborhack-2026.devpost.com/submissions/1259959-positive-pairry', 'HarborHack 2026 (CharlestonHacks)', '2026-10-24T14:46:33.000Z'::timestamptz, 'Positive pAIrry', 'Desktop app that takes in incoming audio, detects negative or toxic words and phrases, and automatically formulates a response on your behalf.', ARRAY['grok', 'deepspace', 'elevenlabs', 'electron', 'auth0', 'amazon-web-services', 'figma', 'gemini', 'bedrock', 'toxic-bert']::text[], false),
  ('https://harborhack-2026.devpost.com/submissions/1263820-unclaimed-ai', 'HarborHack 2026 (CharlestonHacks)', '2026-10-25T16:04:30.000Z'::timestamptz, 'Unclaimed.ai', 'Enter your name and Found Money searches all 50 state unclaimed property sites at once. It then highlights every name variation that could be yours (nicknames, middle initials, last-name-first, maiden names) and scores each match HIGH, MEDIUM or LOW based on name and location. Every result links straight to the…', ARRAY['replit', 'elevenlabs', 'claudecode', 'cursor', 'playwright']::text[], false),
  ('https://harborhack-2026.devpost.com/submissions/1263865-kite', 'HarborHack 2026 (CharlestonHacks)', '2026-10-25T16:17:17.000Z'::timestamptz, 'Kite', 'Kite is one AI companion that follows a kid from 1st to 12th grade. One brain serves four screens: Kite OS, a full-screen shell for the school Chromebook. Kite is one app next to Classroom, Quizzes, Calendar, Story time, and My creations, and Ask Kite sits in the dock on every screen. Hold the diamond and talk. A…', ARRAY['python', 'azure', 'elevenlabs', 'claude', 'typescript', 'docker', 'microsoft-decision-1']::text[], false),
  ('https://harborhack-2026.devpost.com/submissions/1263971-second-seating', 'HarborHack 2026 (CharlestonHacks)', '2026-10-25T16:55:40.000Z'::timestamptz, 'Second Seating', 'Second Seating is a free, phone-first web app for three people: - Donors post tonight''s surplus in two screens, tapping dishes from their own menu. The app suggests a category and allergens; the donor confirms each one. They can follow the offer to the door. - Pantries see what they still need this week, with the…', ARRAY['next.js', 'react', 'typescript', 'supabase', 'postgresql', 'vercel', 'google-maps', 'tailwindcss', 'zod', 'vitest', 'python']::text[], false),
  ('https://harborhack-2026.devpost.com/submissions/1264235-sloppy-or-not-gituationship', 'HarborHack 2026 (CharlestonHacks)', '2026-10-25T19:02:46.000Z'::timestamptz, 'Sloppy Or Not & Gituationship', 'Sloppy or Not proves whether a product is good. A builder pastes a live link, automated checks test speed, accessibility, and mobile, and Dot, our agent, reviews the project against four researched criteria: Theory of Change, Harm Awareness, Necessity & Novelty, and Merit. The builder answers nine questions about…', ARRAY['cloudflare-workers', 'cloudflare-kv', 'cloudflare-pages', 'claude-api', 'claude-code', 'google-pagespeed-insights-api', 'figma', 'html', 'css', 'javascript']::text[], false),
  ('https://harborhack-2026.devpost.com/submissions/1264257-habor', 'HarborHack 2026 (CharlestonHacks)', '2026-10-25T19:19:18.000Z'::timestamptz, 'HABOR', 'HARBOR is an AI-powered emergency response platform that combines live incident mapping, artificial intelligence, and LoRa mesh networking. Users can report emergencies through a web interface or send messages using Meshtastic-compatible LoRa devices. These messages can be processed by FORGE , my custom-built AI agent…', ARRAY['python', 'fastapi', 'react', 'javascript', 'html', 'css', 'forge', 'ai', 'chatgpt', 'ollama', 'hermes', 'agent']::text[], false)
ON CONFLICT (source_url) DO NOTHING;

COMMIT;
