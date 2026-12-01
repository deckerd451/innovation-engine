BEGIN;

-- A separate, explicitly published record. Do not expose ideas, projects,
-- member profiles, or capability records through the signed-out login page.
CREATE TABLE public.community_need_publications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_auth_id uuid NOT NULL DEFAULT auth.uid(),
  need_title text NOT NULL CHECK (char_length(btrim(need_title)) BETWEEN 5 AND 120),
  need_summary text NOT NULL CHECK (char_length(btrim(need_summary)) BETWEEN 20 AND 600),
  organization_name text CHECK (organization_name IS NULL OR char_length(btrim(organization_name)) <= 120),
  capabilities text[] NOT NULL DEFAULT '{}'::text[]
    CHECK (cardinality(capabilities) BETWEEN 1 AND 8)
    CHECK (array_position(capabilities, NULL) IS NULL),
  action_label text NOT NULL DEFAULT 'Learn more'
    CHECK (char_length(btrim(action_label)) BETWEEN 2 AND 40),
  action_url text CHECK (action_url IS NULL OR action_url ~ '^https://[^[:space:]]+$'),
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'published', 'withdrawn')),
  published_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '30 days'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > created_at),
  CHECK ((status = 'published') = (published_at IS NOT NULL))
);

ALTER TABLE public.community_need_publications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.community_need_publications FROM PUBLIC, anon, authenticated;

-- Owners manage only their own authored publication. Publishing is an
-- explicit status change; nothing is copied from private application tables.
GRANT SELECT ON public.community_need_publications TO authenticated;
GRANT INSERT (need_title, need_summary, organization_name, capabilities, action_label, action_url, status, expires_at)
  ON public.community_need_publications TO authenticated;
GRANT UPDATE (need_title, need_summary, organization_name, capabilities, action_label, action_url, status, expires_at)
  ON public.community_need_publications TO authenticated;
GRANT DELETE ON public.community_need_publications TO authenticated;

CREATE POLICY community_need_owner_read
  ON public.community_need_publications FOR SELECT TO authenticated
  USING (owner_auth_id = (SELECT auth.uid()));
CREATE POLICY community_need_owner_insert
  ON public.community_need_publications FOR INSERT TO authenticated
  WITH CHECK (owner_auth_id = (SELECT auth.uid()));
CREATE POLICY community_need_owner_update
  ON public.community_need_publications FOR UPDATE TO authenticated
  USING (owner_auth_id = (SELECT auth.uid()))
  WITH CHECK (owner_auth_id = (SELECT auth.uid()));
CREATE POLICY community_need_owner_delete
  ON public.community_need_publications FOR DELETE TO authenticated
  USING (owner_auth_id = (SELECT auth.uid()));

-- Public clients receive only the curated fields, never the owner's auth ID.
GRANT SELECT (id, need_title, need_summary, organization_name, capabilities,
  action_label, action_url, status, published_at, expires_at, created_at, updated_at)
  ON public.community_need_publications TO anon;
CREATE POLICY community_need_public_select
  ON public.community_need_publications FOR SELECT TO anon, authenticated
  USING (status = 'published' AND published_at IS NOT NULL AND expires_at > now());

CREATE FUNCTION public.set_community_need_publication_timestamps()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  IF NEW.status = 'published' THEN
    IF TG_OP = 'INSERT' OR OLD.status <> 'published' THEN
      NEW.published_at := now();
    END IF;
  ELSE
    NEW.published_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.set_community_need_publication_timestamps() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER community_need_publication_timestamps
  BEFORE INSERT OR UPDATE ON public.community_need_publications
  FOR EACH ROW EXECUTE FUNCTION public.set_community_need_publication_timestamps();

CREATE VIEW public.published_community_needs
WITH (security_invoker = true)
AS
SELECT id, need_title, need_summary, organization_name, capabilities,
       action_label, action_url, published_at, expires_at
FROM public.community_need_publications
WHERE status = 'published'
  AND published_at IS NOT NULL
  AND expires_at > now();

GRANT SELECT ON public.published_community_needs TO anon, authenticated;

COMMIT;
