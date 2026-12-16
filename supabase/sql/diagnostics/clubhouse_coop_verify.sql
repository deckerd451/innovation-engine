-- Lantern Hour multiplayer: READ-ONLY verification. Changes nothing. Every row must say pass = true.
-- Run right after applying 20261217_clubhouse_coop.sql. After a rollback, use clubhouse_coop_verify_rollback.sql.
SELECT check_name, pass, detail FROM (VALUES
  (1, 'the five tables exist with RLS on and no member or visitor access',
      (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'private' AND c.relkind = 'r' AND c.relname LIKE 'clubhouse_coop%' AND c.relrowsecurity
          AND NOT has_table_privilege('authenticated', c.oid, 'SELECT') AND NOT has_table_privilege('anon', c.oid, 'SELECT')) = 5, ''),
  (2, 'multiplayer is OFF and limited to the pilot list; the list is empty',
      (SELECT NOT enabled AND pilot_only FROM private.clubhouse_coop_switch WHERE id) AND NOT EXISTS (SELECT 1 FROM private.clubhouse_coop_pilot),
      (SELECT 'enabled=' || enabled || ' pilot_only=' || pilot_only FROM private.clubhouse_coop_switch WHERE id)),
  (3, 'members can call exactly the 6 public functions; visitors none',
      (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname LIKE 'clubhouse_coop%'
         AND has_function_privilege('authenticated', p.oid, 'EXECUTE') AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND p.prosecdef) = 6, ''),
  (4, 'the 13 private helpers exist and are not callable by members or visitors',
      (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'private' AND p.proname LIKE 'clubhouse_coop%') = 13
        AND NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'private' AND p.proname LIKE 'clubhouse_coop%'
          AND (has_function_privilege('authenticated', p.oid, 'EXECUTE') OR has_function_privilege('anon', p.oid, 'EXECUTE'))), ''),
  (5, 'every multiplayer function pins search_path to empty',
      NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.proname LIKE 'clubhouse_coop%' AND NOT (coalesce(p.proconfig, '{}') @> ARRAY['search_path=""'])), ''),
  (6, 'cleanup job scheduled every minute, once',
      (SELECT count(*) FROM cron.job WHERE jobname = 'clubhouse-coop-cleanup' AND schedule = '* * * * *' AND active) = 1, ''),
  (7, 'nobody is admitted while off', NOT private.clubhouse_coop_admitted('00000000-0000-0000-0000-000000000000'), ''),
  (8, 'presence and social untouched; room talk still paused',
      md5(pg_get_functiondef('public.clubhouse_social_sync(uuid, text, text, bigint)'::regprocedure)) = '0fa128b809045f4e64904eecf143b5da'
        AND md5(pg_get_functiondef('public.clubhouse_presence_sync(uuid, text, text)'::regprocedure)) = '053e704ab8b3ad23bab1f4e073c40cca'
        AND (SELECT NOT enabled FROM private.clubhouse_social_switch WHERE id), ''),
  (9, 'no rounds yet', NOT EXISTS (SELECT 1 FROM private.clubhouse_coop_rounds), ''),
  (10, 'function fingerprint: must equal the value in docs/CLUBHOUSE_COOP.md (catches any change in transport)',
      true, (SELECT md5(string_agg(p.proname || ':' || md5(p.prosrc), ',' ORDER BY p.proname))
             FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname IN ('public', 'private') AND p.proname LIKE 'clubhouse_coop%'))
) AS c(n, check_name, pass, detail)
ORDER BY n;
