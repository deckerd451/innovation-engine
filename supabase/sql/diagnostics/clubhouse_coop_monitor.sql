-- Lantern Hour multiplayer: READ-ONLY monitor for the pilot. Counts only: no names, ids or actions' content.
SELECT 'switch' AS what, (SELECT 'enabled=' || enabled || ' pilot_only=' || pilot_only FROM private.clubhouse_coop_switch WHERE id) AS value
UNION ALL SELECT 'pilot members', (SELECT count(*) FROM private.clubhouse_coop_pilot)::text
UNION ALL SELECT 'rounds by status', COALESCE((SELECT string_agg(status || '=' || n, ' ' ORDER BY status) FROM (SELECT status, count(*) n FROM private.clubhouse_coop_rounds GROUP BY status) x), 'none')
UNION ALL SELECT 'seated now', (SELECT count(*) FROM private.clubhouse_coop_seats WHERE left_at IS NULL)::text
UNION ALL SELECT 'departures by reason', COALESCE((SELECT string_agg(left_reason || '=' || n, ' ' ORDER BY left_reason) FROM (SELECT left_reason, count(*) n FROM private.clubhouse_coop_seats WHERE left_at IS NOT NULL GROUP BY left_reason) x), 'none')
UNION ALL SELECT 'actions (last hour)', (SELECT count(*) FROM private.clubhouse_coop_actions WHERE created_at > now() - interval '1 hour')::text
UNION ALL SELECT 'table bytes', (SELECT sum(pg_total_relation_size(c.oid)) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'private' AND c.relkind = 'r' AND c.relname LIKE 'clubhouse_coop%')::text
UNION ALL SELECT 'cleanup job failures (last day)', (SELECT count(*) FROM cron.job_run_details d JOIN cron.job j ON j.jobid = d.jobid WHERE j.jobname = 'clubhouse-coop-cleanup' AND d.status <> 'succeeded' AND d.start_time > now() - interval '1 day')::text
UNION ALL SELECT 'room talk', (SELECT CASE WHEN enabled THEN 'ON (unexpected)' ELSE 'paused' END FROM private.clubhouse_social_switch WHERE id);
