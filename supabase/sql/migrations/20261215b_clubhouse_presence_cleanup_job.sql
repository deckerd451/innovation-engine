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
-- Installation follows Supabase's documentation (create extension pg_cron with
-- schema pg_catalog).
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
-- Re-runnable: the job is dropped and scheduled again, active, with this command.

BEGIN;

DO $guard$
BEGIN
  IF to_regprocedure('private.clubhouse_presence_cleanup()') IS NULL THEN
    RAISE EXCEPTION 'Apply 20261215_clubhouse_presence_registry.sql first';
  END IF;
END
$guard$;

-- Install only when missing. On Supabase, creating pg_cron runs the platform's
-- after-create script, which already grants the cron schema to postgres;
-- re-running that script (CREATE EXTENSION IF NOT EXISTS on an installed
-- extension) fails with "dependent privileges exist", so it is skipped.
DO $install$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    CREATE EXTENSION pg_cron WITH SCHEMA pg_catalog;
  END IF;
END
$install$;

-- Recreate the job, so reapplying this file also restores a paused or edited one.
SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'clubhouse-presence-cleanup';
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
