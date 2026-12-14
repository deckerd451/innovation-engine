-- Manual, separately authorized last step AFTER reapplying and checking 1C.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
SET LOCAL search_path = pg_catalog;
LOCK TABLE public.bbs_messages IN ACCESS EXCLUSIVE MODE;

DO $guard$
DECLARE
  target constant regclass := 'public.bbs_messages'::regclass;
BEGIN
  IF to_regclass('public.event_attendees') IS NOT NULL
     OR NOT EXISTS (SELECT FROM pg_class WHERE oid = target AND relrowsecurity
       AND relkind = 'r' AND relowner = current_user::regrole AND NOT relhassubclass)
     OR (SELECT count(*) FROM pg_policy WHERE polrelid = target) <> 3
     OR EXISTS (SELECT FROM pg_policy WHERE polrelid = target AND (
       NOT polpermissive OR polroles <> ARRAY['authenticated'::regrole::oid]
       OR (polname, polcmd::text) NOT IN (
         ('bbs_messages_member_read','r'),
         ('bbs_messages_active_member_insert','a'),
         ('bbs_messages_admin_delete','d')
       )))
     OR NOT EXISTS (
       SELECT FROM pg_policies WHERE schemaname = 'public' AND tablename = 'bbs_messages'
         AND policyname = 'bbs_messages_member_read'
         AND regexp_replace(qual, '[[:space:]]+', ' ', 'g') =
           '((channel_id IS NULL) AND (( SELECT private.current_active_community_id() AS current_active_community_id) IS NOT NULL))'
     )
     OR NOT EXISTS (
       SELECT FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
       WHERE t.tgrelid = target AND t.tgname = 'bbs_emergency_stop'
         AND t.tgenabled = 'A' AND t.tgtype = 62 AND NOT t.tgisinternal
         AND p.oid = 'private.bbs_emergency_stop()'::regprocedure
         AND p.proowner = current_user::regrole AND NOT p.prosecdef
         AND p.prosrc = $body$BEGIN RAISE EXCEPTION 'BBS writes paused' USING ERRCODE = 'P5501'; END$body$
     ) THEN
    RAISE EXCEPTION 'Refusing BBS resume without reviewed member reads and pause';
  END IF;

  -- Repeat 1C write and ACL checks under the same lock as reopening.
  -- Reject drift under familiar policy names as well as additional policies.
  IF NOT EXISTS (
    SELECT FROM pg_policies WHERE schemaname='public' AND tablename='bbs_messages'
      AND policyname='bbs_messages_admin_delete'
      AND regexp_replace(qual, '[[:space:]]+', ' ', 'g') = '( SELECT private.is_admin() AS is_admin)'
  ) OR NOT EXISTS (
    SELECT FROM pg_policies WHERE schemaname='public' AND tablename='bbs_messages'
      AND policyname='bbs_messages_active_member_insert'
      AND regexp_replace(with_check, '[[:space:]]+', ' ', 'g') =
        '((user_id = ( SELECT auth.uid() AS uid)) AND (username = ( SELECT private.current_active_community_name() AS current_active_community_name)) AND (( SELECT private.current_active_community_id() AS current_active_community_id) IS NOT NULL) AND ((length(TRIM(BOTH FROM text)) >= 1) AND (length(TRIM(BOTH FROM text)) <= 500)))'
  ) THEN
    RAISE EXCEPTION 'Unexpected BBS write predicates';
  END IF;

  -- Effective privileges include inherited and column-level grants.
  IF EXISTS (SELECT FROM pg_roles WHERE rolname IN ('anon','authenticated')
             AND (rolsuper OR rolbypassrls OR pg_has_role(oid, (SELECT relowner FROM pg_class WHERE oid=target), 'USAGE')))
     OR NOT has_table_privilege('authenticated',target,'SELECT')
     OR NOT has_table_privilege('authenticated',target,'DELETE')
     OR has_table_privilege('anon',target,'DELETE,TRUNCATE,TRIGGER,REFERENCES')
     OR has_table_privilege('authenticated',target,'TRUNCATE,TRIGGER,REFERENCES')
     OR has_any_column_privilege('anon',target,'INSERT,UPDATE,REFERENCES')
     OR has_any_column_privilege('authenticated',target,'UPDATE,REFERENCES')
     OR (SELECT array_agg(attname::text ORDER BY attname) FROM pg_attribute
         WHERE attrelid = target AND attnum > 0 AND NOT attisdropped
           AND has_column_privilege('authenticated',target,attnum,'INSERT'))
         IS DISTINCT FROM ARRAY['text','user_id','username'] THEN
    RAISE EXCEPTION 'Unexpected BBS grants';
  END IF;

  IF EXISTS (SELECT FROM public.bbs_messages WHERE channel_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Review existing channel history before narrowing access';
  END IF;
END
$guard$;
DROP TRIGGER bbs_emergency_stop ON public.bbs_messages;
DROP FUNCTION private.bbs_emergency_stop();
COMMIT;
