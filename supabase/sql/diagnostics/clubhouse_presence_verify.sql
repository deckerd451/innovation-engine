-- Clubhouse presence: READ-ONLY verification after applying the migrations.
-- Changes nothing. Every row must say pass = true. Row 9 needs 20261215b.
SELECT check_name, pass, detail FROM (VALUES
  (1, 'registry table exists and is UNLOGGED with RLS',
      coalesce((SELECT relpersistence = 'u' AND relrowsecurity FROM pg_class WHERE oid = to_regclass('private.clubhouse_presence')), false), ''),
  (2, 'operator switch exists, one row',
      coalesce((SELECT count(*) = 1 FROM private.clubhouse_presence_switch), false),
      coalesce((SELECT CASE WHEN enabled THEN 'enabled' ELSE 'PAUSED' END || ' since ' || changed_at FROM private.clubhouse_presence_switch), '')),
  (3, 'five functions, all with an empty search_path',
      (SELECT count(*) FROM pg_proc WHERE proname LIKE 'clubhouse_presence%' AND proconfig = ARRAY['search_path=""']) = 5, ''),
  (4, 'signed-in members can call only sync and leave',
      (SELECT bool_and(has_function_privilege('authenticated', oid, 'EXECUTE') = (proname IN ('clubhouse_presence_sync', 'clubhouse_presence_leave')))
       FROM pg_proc WHERE proname LIKE 'clubhouse_presence%'), ''),
  (5, 'visitors (anon) can call none of them',
      (SELECT NOT bool_or(has_function_privilege('anon', oid, 'EXECUTE')) FROM pg_proc WHERE proname LIKE 'clubhouse_presence%'), ''),
  (6, 'no client access to either table',
      NOT has_table_privilege('anon', 'private.clubhouse_presence', 'SELECT,INSERT,UPDATE,DELETE')
      AND NOT has_table_privilege('authenticated', 'private.clubhouse_presence', 'SELECT,INSERT,UPDATE,DELETE')
      AND NOT has_table_privilege('authenticated', 'private.clubhouse_presence_switch', 'SELECT,INSERT,UPDATE,DELETE'), ''),
  (7, 'in no publication (no Realtime)',
      NOT EXISTS (SELECT 1 FROM pg_publication_rel WHERE prrelid IN (to_regclass('private.clubhouse_presence'), to_regclass('private.clubhouse_presence_switch'))), ''),
  (8, 'identity helper unchanged',
      md5(pg_get_functiondef('private.current_active_community_id()'::regprocedure)) = 'aba6fb8c4befb1e5c36b772f3e210cbd', ''),
  (9, 'cleanup job scheduled and active (20261215b)',
      to_regclass('cron.job') IS NOT NULL
      AND coalesce((xpath('/row/n/text()', query_to_xml($q$SELECT count(*) AS n FROM cron.job WHERE jobname = 'clubhouse-presence-cleanup' AND active AND schedule = '* * * * *'$q$, false, true, '')))[1]::text, '0') = '1',
      CASE WHEN to_regclass('cron.job') IS NULL THEN 'pg_cron not installed' ELSE '' END)
) AS c(n, check_name, pass, detail)
ORDER BY n;
