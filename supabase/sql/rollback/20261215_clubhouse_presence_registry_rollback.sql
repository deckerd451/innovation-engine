-- Rollback for 20261215_clubhouse_presence_registry.sql. Removes everything it
-- added. Dropping the table removes all presence state at once; nothing else
-- holds a copy. Also removes the cleanup job if
-- 20261215b_clubhouse_presence_cleanup_job.sql was applied, so no scheduled
-- job is left calling a missing function. Leaves pg_cron itself installed.
BEGIN;
DO $rollback$
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    PERFORM cron.unschedule(j.jobid) FROM cron.job AS j WHERE j.jobname = 'clubhouse-presence-cleanup';
  END IF;
END
$rollback$;
DROP FUNCTION IF EXISTS public.clubhouse_presence_sync(uuid, text, text);
DROP FUNCTION IF EXISTS public.clubhouse_presence_leave(uuid);
DROP FUNCTION IF EXISTS private.clubhouse_presence_cleanup();
DROP FUNCTION IF EXISTS private.clubhouse_presence_member();
DROP FUNCTION IF EXISTS private.clubhouse_presence_named(text);
DROP TABLE IF EXISTS private.clubhouse_presence;
DROP TABLE IF EXISTS private.clubhouse_presence_switch;
COMMIT;
