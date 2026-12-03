BEGIN;
DROP VIEW IF EXISTS public.published_community_needs;
DROP TRIGGER IF EXISTS community_need_publication_timestamps ON public.community_need_publications;
DROP FUNCTION IF EXISTS public.set_community_need_publication_timestamps();
DROP TABLE IF EXISTS public.community_need_publications;
COMMIT;
