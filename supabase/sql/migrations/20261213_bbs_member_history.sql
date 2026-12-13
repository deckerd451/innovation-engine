-- Phase 1C candidate for Innovation Engine only. Narrow general reads and inserts. No data or ACL writes.
-- See docs/bbs-member-history-release.md for mandatory checks and release order.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
SET LOCAL search_path = pg_catalog;
LOCK TABLE public.bbs_messages IN ACCESS EXCLUSIVE MODE;

DO $guard$
DECLARE
  target constant regclass := 'public.bbs_messages'::regclass;
  helper constant regprocedure := 'private.current_active_community_id()'::regprocedure;
  existing text;
BEGIN
  IF to_regclass('public.event_attendees') IS NOT NULL
     OR to_regclass('public.community') IS NULL
     OR NOT EXISTS (SELECT FROM pg_class WHERE oid = target AND relkind = 'r' AND relrowsecurity)
     OR NOT EXISTS (SELECT FROM pg_attribute WHERE attrelid = target AND attname = 'channel_id'
                    AND atttypid = 'uuid'::regtype AND NOT attisdropped)
     OR NOT EXISTS (SELECT FROM pg_proc WHERE oid = helper AND prorettype = 'uuid'::regtype
                    AND prosecdef AND provolatile = 's')
     OR NOT has_schema_privilege('authenticated','private','USAGE')
     OR NOT has_function_privilege('authenticated',helper,'EXECUTE') THEN
    RAISE EXCEPTION 'BBS schema, RLS or active-profile helper differs from reviewed baseline';
  END IF;

  IF EXISTS (SELECT FROM unnest(ARRAY['id','name','profile_completed','onboarding_completed',
                                    'is_disabled','user_id','user_role']) AS cols(col)
             WHERE NOT has_column_privilege('authenticated','public.community',col,'SELECT')) THEN
    RAISE EXCEPTION 'Missing community eligibility column access';
  END IF;

  -- PostgreSQL ORs permissive policies. Never silently drop competing rules.
  IF (SELECT count(*) FROM pg_policy WHERE polrelid = target AND polpermissive) <> 3
     OR EXISTS (SELECT FROM pg_policy WHERE polrelid = target AND polpermissive AND (
       polroles <> ARRAY['authenticated'::regrole::oid]
       OR (polname, polcmd::text) NOT IN (
         ('bbs_messages_member_read','r'),
         ('bbs_messages_active_member_insert','a'),
         ('bbs_messages_admin_delete','d')
       ))) THEN
    RAISE EXCEPTION 'Unexpected BBS policy set';
  END IF;

  SELECT regexp_replace(qual, '[[:space:]]+', ' ', 'g') INTO existing
  FROM pg_policies WHERE schemaname = 'public' AND tablename = 'bbs_messages'
    AND policyname = 'bbs_messages_member_read';
  -- Accept the November baseline, this revision, or the closed rollback state.
  IF existing IS NULL OR existing NOT IN ('true','false',
    '((channel_id IS NULL) AND (( SELECT private.current_active_community_id() AS current_active_community_id) IS NOT NULL))') THEN
    RAISE EXCEPTION 'Unexpected BBS read predicate: %', existing;
  END IF;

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
  -- Only the reviewed pair may restrict the existing permissive policies.
  -- The character set mirrors JavaScript trim(), independent of database locale.
  IF EXISTS (SELECT FROM pg_policy WHERE polrelid = target AND NOT polpermissive)
     THEN
    IF (SELECT count(*) FROM pg_policy WHERE polrelid = target AND NOT polpermissive) <> 2
       OR (SELECT count(*) FROM pg_policies
           WHERE schemaname = 'public' AND tablename = 'bbs_messages'
           AND permissive = 'RESTRICTIVE' AND roles = ARRAY['authenticated']::name[]
           AND (policyname, cmd) IN (('bbs_complete_read','SELECT'),('bbs_complete_insert','INSERT'))
           AND regexp_replace(coalesce(qual, with_check), '[[:space:]]+', ' ', 'g') =
             $expr$(EXISTS ( SELECT 1 FROM public.community c WHERE ((c.id = ( SELECT private.current_active_community_id() AS current_active_community_id)) AND (c.onboarding_completed IS TRUE) AND (c.profile_completed IS TRUE) AND (c.name ~ '[^\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]'::text))))$expr$) <> 2 THEN
      RAISE EXCEPTION 'Unexpected BBS completion policies';
    END IF;
  END IF;
END
$guard$;

ALTER POLICY bbs_messages_member_read ON public.bbs_messages
  USING (channel_id IS NULL AND (SELECT private.current_active_community_id()) IS NOT NULL);
-- Existing private active-ID helper retains the disablement and account checks.
-- Use the caller's existing community access. No new grants or definer.
DO $install$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_policy WHERE polrelid = 'public.bbs_messages'::regclass
                 AND NOT polpermissive) THEN
    CREATE POLICY bbs_complete_read ON public.bbs_messages AS RESTRICTIVE FOR SELECT TO authenticated
      USING (EXISTS (SELECT 1 FROM public.community AS c
        WHERE c.id = (SELECT private.current_active_community_id())
          AND c.onboarding_completed IS TRUE AND c.profile_completed IS TRUE
          AND c.name ~ '[^\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]'));
    CREATE POLICY bbs_complete_insert ON public.bbs_messages AS RESTRICTIVE FOR INSERT TO authenticated
      WITH CHECK (EXISTS (SELECT 1 FROM public.community AS c
        WHERE c.id = (SELECT private.current_active_community_id())
          AND c.onboarding_completed IS TRUE AND c.profile_completed IS TRUE
          AND c.name ~ '[^\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]'));
  END IF;
END
$install$;
COMMIT;
