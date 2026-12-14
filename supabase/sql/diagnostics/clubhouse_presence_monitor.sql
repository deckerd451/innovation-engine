-- Clubhouse presence: READ-ONLY early-access monitor. Changes nothing, reads
-- no names. Run in the Supabase SQL editor (or via the MCP read-only tool).
-- Compare with the budgets in docs/CLUBHOUSE_PRESENCE.md ("Monitoring").
SELECT metric, value FROM (
  SELECT 1 AS n, 'switch' AS metric,
         (SELECT CASE WHEN enabled THEN 'enabled' ELSE 'PAUSED' END || ' since ' || to_char(changed_at, 'YYYY-MM-DD HH24:MI TZ') FROM private.clubhouse_presence_switch) AS value
  UNION ALL SELECT 2, 'visible tabs now (limit 50)', (SELECT count(*)::text FROM private.clubhouse_presence WHERE expires_at > now())
  UNION ALL SELECT 3, 'visible members now', (SELECT count(DISTINCT community_id)::text FROM private.clubhouse_presence WHERE expires_at > now())
  UNION ALL SELECT 4, 'busiest room now', coalesce((SELECT room || ': ' || count(*) FROM private.clubhouse_presence WHERE expires_at > now() GROUP BY room ORDER BY count(*) DESC LIMIT 1), '-')
  UNION ALL SELECT 5, 'expired rows waiting for cleanup', (SELECT count(*)::text FROM private.clubhouse_presence WHERE expires_at <= now())
  UNION ALL SELECT 6, 'registry size', pg_size_pretty(pg_total_relation_size('private.clubhouse_presence'))
  UNION ALL SELECT 7, 'cleanup job runs, last hour (status: count)',
         CASE WHEN to_regclass('cron.job_run_details') IS NULL THEN 'pg_cron not installed'
              ELSE coalesce((xpath('/row/v/text()', query_to_xml($q$
                SELECT string_agg(status || ': ' || n, ', ') AS v FROM (
                  SELECT d.status, count(*) AS n FROM cron.job_run_details d JOIN cron.job j USING (jobid)
                  WHERE j.jobname = 'clubhouse-presence-cleanup' AND d.start_time > now() - interval '1 hour' GROUP BY d.status) x
                $q$, false, true, '')))[1]::text, 'no runs') END
  UNION ALL SELECT 8, 'sync calls since stats reset (pg_stat_statements)',
         CASE WHEN to_regclass('extensions.pg_stat_statements') IS NULL THEN 'pg_stat_statements not available'
              ELSE coalesce((xpath('/row/v/text()', query_to_xml($q$
                SELECT sum(calls) || ' calls, ' || round(sum(total_exec_time)::numeric / greatest(sum(calls), 1), 2) || ' ms mean, since ' ||
                       coalesce((SELECT to_char(stats_reset, 'YYYY-MM-DD HH24:MI') FROM extensions.pg_stat_statements_info), '?') AS v
                FROM extensions.pg_stat_statements WHERE query ILIKE '%clubhouse_presence_sync%'
                $q$, false, true, '')))[1]::text, '0 calls') END
) m ORDER BY n;
