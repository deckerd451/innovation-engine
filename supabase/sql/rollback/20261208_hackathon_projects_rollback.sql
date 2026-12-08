-- Rollback of 20261208_hackathon_projects.sql: removes the hackathon project
-- tables (with every claim, code and attempt) and their functions. Nothing
-- else is touched.
BEGIN;
DROP FUNCTION IF EXISTS public.claim_hackathon_project(text);
DROP FUNCTION IF EXISTS public.my_hackathon_projects();
DROP FUNCTION IF EXISTS public.set_hackathon_project_choices(uuid, boolean, text, text, boolean, boolean, boolean);
DROP FUNCTION IF EXISTS public.withdraw_hackathon_project_claim(uuid);
DROP FUNCTION IF EXISTS public.published_hackathon_projects();
DROP FUNCTION IF EXISTS public.hackathon_team_contacts(uuid);
DROP FUNCTION IF EXISTS public.admin_create_hackathon_claim_code(uuid, integer);
DROP FUNCTION IF EXISTS public.admin_revoke_hackathon_claim_code(uuid);
DROP FUNCTION IF EXISTS public.admin_hackathon_projects();
DROP FUNCTION IF EXISTS public.admin_unpublish_hackathon_project(uuid);
DROP FUNCTION IF EXISTS public.admin_remove_hackathon_claim(uuid, uuid);
DROP FUNCTION IF EXISTS private.hackathon_unpublish_if_unclaimed(uuid);
DROP FUNCTION IF EXISTS private.hackathon_lock_project(uuid);
DROP FUNCTION IF EXISTS private.hackathon_code_hash(text);
DROP FUNCTION IF EXISTS private.hackathon_member();
DROP TABLE IF EXISTS public.hackathon_claim_attempts;
DROP TABLE IF EXISTS public.hackathon_project_claim_codes;
DROP TABLE IF EXISTS public.hackathon_project_claims;
DROP TABLE IF EXISTS public.hackathon_projects;
COMMIT;
