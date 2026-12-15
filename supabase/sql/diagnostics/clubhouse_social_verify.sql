-- Clubhouse social: READ-ONLY verification after applying 20261216_clubhouse_social.sql.
-- Changes nothing (the behaviour checks call IMMUTABLE/STABLE helpers only).
-- Every row must say pass = true.
SELECT check_name, pass, detail FROM (VALUES
  (1, 'all tables exist with RLS on and no member access',
      (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'private' AND c.relkind = 'r' AND c.relname LIKE 'clubhouse_social%' AND c.relrowsecurity
          AND NOT has_table_privilege('authenticated', c.oid, 'SELECT') AND NOT has_table_privilege('anon', c.oid, 'SELECT')) = 8, ''),
  (2, 'messages and retractions are UNLOGGED',
      (SELECT string_agg(relname || ':' || relpersistence::text, ',' ORDER BY relname) FROM pg_class
        WHERE relname IN ('clubhouse_social_messages', 'clubhouse_social_retracted')) = 'clubhouse_social_messages:u,clubhouse_social_retracted:u', ''),
  (3, 'switches start OFF (social and reports)',
      (SELECT NOT enabled AND NOT reports_enabled FROM private.clubhouse_social_switch WHERE id),
      (SELECT 'enabled=' || enabled || ' reports=' || reports_enabled FROM private.clubhouse_social_switch WHERE id)),
  (4, 'members can call exactly the 10 public functions; visitors none',
      (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname LIKE 'clubhouse_social%'
         AND has_function_privilege('authenticated', p.oid, 'EXECUTE') AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND p.prosecdef) = 10, ''),
  (5, 'private helpers are not callable by members',
      NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'private' AND p.proname LIKE 'clubhouse_social%'
         AND (has_function_privilege('authenticated', p.oid, 'EXECUTE') OR has_function_privilege('anon', p.oid, 'EXECUTE'))), ''),
  (6, 'every social function pins search_path to empty',
      NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.proname LIKE 'clubhouse_social%' AND NOT (coalesce(p.proconfig, '{}') @> ARRAY['search_path=""'])), ''),
  (7, 'text cleaning works (escapes survived the transport)',
      private.clubhouse_social_clean('a' || chr(8238) || 'b' || chr(8203) || chr(9671) || 'c' || chr(9679) || chr(10) || ' d') = 'abc d', 
      private.clubhouse_social_clean('a' || chr(8238) || 'b' || chr(8203) || chr(9671) || 'c' || chr(9679) || chr(10) || ' d')),
  (8, 'receipts are 32 hex characters and differ per member',
      private.clubhouse_social_receipt(1, '00000000-0000-0000-0000-000000000001') ~ '^[0-9a-f]{32}$'
        AND private.clubhouse_social_receipt(1, '00000000-0000-0000-0000-000000000001') <> private.clubhouse_social_receipt(1, '00000000-0000-0000-0000-000000000002'), ''),
  (9, 'cleanup job scheduled every minute, once',
      (SELECT count(*) FROM cron.job WHERE jobname = 'clubhouse-social-cleanup' AND schedule = '* * * * *' AND active) = 1, ''),
  (10, 'presence functions untouched',
      to_regprocedure('public.clubhouse_presence_sync(uuid, text, text)') IS NOT NULL
        AND has_function_privilege('authenticated', 'public.clubhouse_presence_sync(uuid, text, text)', 'EXECUTE'), ''),
  (11, 'no moderators yet (designate them with ops/clubhouse_social_moderator_add.sql)',
      true, (SELECT count(*) FROM private.clubhouse_social_moderators)::text || ' moderator(s)'),
  (12, 'function fingerprint: must equal the value in docs/CLUBHOUSE_SOCIAL.md (catches any change in transport)',
      true, (SELECT md5(string_agg(p.proname || ':' || md5(p.prosrc), ',' ORDER BY p.proname))
             FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname IN ('public', 'private') AND p.proname LIKE 'clubhouse_social%'))
) AS c(n, check_name, pass, detail)
ORDER BY n;
