-- 20261215b_clubhouse_presence_cleanup_job.sql
--
-- Removes expired Clubhouse presence rows every minute. NOT APPLIED. Apply by
-- hand after 20261215_clubhouse_presence_registry.sql, once integration testing
-- passes and the migration is approved.
--
-- Uses pg_cron, which is free and already preloaded on this project
-- (shared_preload_libraries includes pg_cron; the extension is available but
-- not installed, verified read-only 14 Dec 2026). Installing it is the only
-- project-level change here: no other job, setting or extension is touched.
-- The statements follow Supabase's documented installation.
--
-- The job is a backstop, not a correctness requirement: expired rows are
-- never listed, never count toward caps, and every sync removes them. If the
-- job stops, presence keeps working and the table stays bounded by traffic.
-- Each run also trims this job's own run history to one day, so the job adds
-- at most ~1,440 rows to cron.job_run_details.
--
-- Monitoring (read-only):
--   SELECT status, count(*), max(end_time) FROM cron.job_run_details d
--   JOIN cron.job j USING (jobid) WHERE j.jobname = 'clubhouse-presence-cleanup'
--   GROUP BY status;
--
-- Re-runnable: cron.schedule updates the job of the same name in place.

BEGIN;

DO $guard$
BEGIN
  IF to_regprocedure('private.clubhouse_presence_cleanup()') IS NULL THEN
    RAISE EXCEPTION 'Apply 20261215_clubhouse_presence_registry.sql first';
  END IF;
END
$guard$;

CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
GRANT USAGE ON SCHEMA cron TO postgres;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA cron TO postgres;

SELECT cron.schedule(
  'clubhouse-presence-cleanup',
  '* * * * *',
  $job$
    SELECT private.clubhouse_presence_cleanup();
    DELETE FROM cron.job_run_details AS d
    USING cron.job AS j
    WHERE j.jobname = 'clubhouse-presence-cleanup'
      AND d.jobid = j.jobid
      AND d.end_time < now() - interval '1 day';
  $job$
);

COMMIT;
