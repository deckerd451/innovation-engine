-- Clubhouse social: READ-ONLY monitor. Counts only, no message text or names.
SELECT 'switch' AS what, (SELECT 'enabled=' || enabled || ' reports=' || reports_enabled || ' since ' || changed_at FROM private.clubhouse_social_switch WHERE id) AS value
UNION ALL SELECT 'messages in transit (≤10 min)', count(*)::text FROM private.clubhouse_social_messages
UNION ALL SELECT 'messages last 10 min by room', coalesce(string_agg(room || ':' || n, ', ' ORDER BY room), '-') FROM (SELECT room, count(*) n FROM private.clubhouse_social_messages GROUP BY room) x
UNION ALL SELECT 'senders last 10 min', count(DISTINCT sender)::text FROM private.clubhouse_social_messages
UNION ALL SELECT 'open reports', count(*)::text FROM private.clubhouse_social_reports WHERE status = 'open'
UNION ALL SELECT 'oldest open report', coalesce(min(created_at)::text, '-') FROM private.clubhouse_social_reports WHERE status = 'open'
UNION ALL SELECT 'active silences', count(*)::text FROM private.clubhouse_social_silences WHERE until > now()
UNION ALL SELECT 'blocks', count(*)::text FROM private.clubhouse_social_blocks
UNION ALL SELECT 'cleanup job (last day)', coalesce(string_agg(status || ':' || n, ', '), 'no runs') FROM (
  SELECT d.status, count(*) n FROM cron.job_run_details d JOIN cron.job j USING (jobid)
  WHERE j.jobname = 'clubhouse-social-cleanup' AND d.end_time > now() - interval '1 day' GROUP BY d.status) y;
