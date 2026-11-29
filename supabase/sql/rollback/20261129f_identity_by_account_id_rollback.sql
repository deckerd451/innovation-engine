-- Rollback for 20261129f_identity_by_account_id.sql.
-- Restores public.get_community_id_from_auth() exactly as it was live on
-- 2026-11-29 (email match, no search_path), byte for byte: its source text,
-- including two trailing spaces, has md5 c9224e101505069895184961149dc8b1.
-- Grants are unchanged by either file. Note: this re-opens the issue the migration closed.
begin;
create or replace function public.get_community_id_from_auth()
 returns uuid
 language sql
 stable security definer
as $function$
  SELECT id 
  FROM community 
  WHERE email = auth.email()
  LIMIT 1;
$function$;
commit;
