-- Rollback for 20261215b_clubhouse_presence_cleanup_job.sql. Removes the job
-- and its run history. Leaves pg_cron installed: dropping the extension would
-- delete every other scheduled job too, so that is a separate owner decision
-- (DROP EXTENSION pg_cron) once no other job uses it.
BEGIN;
DO $rollback$
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    DELETE FROM cron.job_run_details AS d USING cron.job AS j
    WHERE j.jobname = 'clubhouse-presence-cleanup' AND d.jobid = j.jobid;
    PERFORM cron.unschedule(j.jobid) FROM cron.job AS j WHERE j.jobname = 'clubhouse-presence-cleanup';
  END IF;
END
$rollback$;
COMMIT;
