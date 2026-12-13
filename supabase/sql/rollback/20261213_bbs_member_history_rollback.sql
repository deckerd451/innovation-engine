-- STOP READS. Deliberately do not restore access for profileless/disabled users.
-- Pause writers first. See docs/bbs-member-history-release.md.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
SET LOCAL search_path = pg_catalog;
LOCK TABLE public.bbs_messages IN ACCESS EXCLUSIVE MODE;
DO $guard$
DECLARE
  target constant regclass := 'public.bbs_messages'::regclass;
BEGIN
  IF NOT EXISTS (SELECT FROM pg_class WHERE oid = target AND relrowsecurity)
     OR (SELECT count(*) FROM pg_policy WHERE polrelid = target AND polpermissive AND polcmd IN ('r','*')) <> 1
     OR NOT EXISTS (
       SELECT FROM pg_policies WHERE schemaname = 'public' AND tablename = 'bbs_messages'
       AND policyname = 'bbs_messages_member_read' AND cmd = 'SELECT'
       AND roles = ARRAY['authenticated']::name[] AND permissive = 'PERMISSIVE'
       AND regexp_replace(qual, '[[:space:]]+', ' ', 'g') IN ('false',
         '((channel_id IS NULL) AND (( SELECT private.current_active_community_id() AS current_active_community_id) IS NOT NULL))')
     ) THEN
    RAISE EXCEPTION 'Cannot safely close BBS reads with unexpected policy state';
  END IF;
END
$guard$;
ALTER POLICY bbs_messages_member_read ON public.bbs_messages USING (false);
COMMIT;
