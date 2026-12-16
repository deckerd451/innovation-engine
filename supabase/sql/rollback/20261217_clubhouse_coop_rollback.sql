-- Rollback for 20261217_clubhouse_coop.sql (Lantern Hour multiplayer).
-- Removes only the multiplayer objects. Presence, social, the BBS and gameplay are untouched; browsers
-- step back to clubhouse_social_sync by themselves (the page falls back when the function is missing).
-- Deletes any rounds, seats, actions and the pilot list (ephemeral by design; nothing else is lost).
-- Run as postgres in the SQL editor for project mqbsjlgnsirqsmfnreqd, after separate approval.
-- Then run diagnostics/clubhouse_coop_verify_rollback.sql: every row must say pass = true.
BEGIN;
SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'clubhouse-coop-cleanup';
-- Also the away hold (20261222), so a full removal works whether or not that rollback ran first.
DROP FUNCTION IF EXISTS public.clubhouse_coop_away(uuid, uuid);
DROP FUNCTION IF EXISTS private.clubhouse_coop_away_hold();
DROP FUNCTION IF EXISTS public.clubhouse_coop_sync(uuid, text, text, bigint, uuid, integer, integer);
DROP FUNCTION IF EXISTS public.clubhouse_coop_invite(uuid, text, smallint);
DROP FUNCTION IF EXISTS public.clubhouse_coop_accept(uuid, uuid, smallint);
DROP FUNCTION IF EXISTS public.clubhouse_coop_start(uuid, uuid);
DROP FUNCTION IF EXISTS public.clubhouse_coop_act(uuid, uuid, uuid, text, jsonb, integer);
DROP FUNCTION IF EXISTS public.clubhouse_coop_leave(uuid, uuid);
DROP FUNCTION IF EXISTS public.clubhouse_coop_leave(uuid);
DROP FUNCTION IF EXISTS private.clubhouse_coop_cleanup();
DROP FUNCTION IF EXISTS private.clubhouse_coop_view(uuid, uuid, uuid, integer, integer);
DROP FUNCTION IF EXISTS private.clubhouse_coop_release_done(uuid);
DROP FUNCTION IF EXISTS private.clubhouse_coop_my_seat(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS private.clubhouse_coop_settle(uuid);
DROP FUNCTION IF EXISTS private.clubhouse_coop_seat_problem(uuid, smallint);
DROP FUNCTION IF EXISTS private.clubhouse_coop_reconcile(uuid);
DROP FUNCTION IF EXISTS private.clubhouse_coop_vacate(uuid, smallint, text);
DROP FUNCTION IF EXISTS private.clubhouse_coop_forget(uuid, smallint);
DROP FUNCTION IF EXISTS private.clubhouse_coop_append(uuid, smallint, text, jsonb, uuid);
DROP FUNCTION IF EXISTS private.clubhouse_coop_caller(uuid, text);
DROP FUNCTION IF EXISTS private.clubhouse_coop_admitted(uuid);
DROP FUNCTION IF EXISTS private.clubhouse_coop_valid(text, jsonb);
DROP TABLE IF EXISTS private.clubhouse_coop_actions;
DROP TABLE IF EXISTS private.clubhouse_coop_seats;
DROP TABLE IF EXISTS private.clubhouse_coop_rounds;
DROP TABLE IF EXISTS private.clubhouse_coop_pilot;
DROP TABLE IF EXISTS private.clubhouse_coop_switch;
DO $verify$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname LIKE 'clubhouse_coop%')
     OR EXISTS (SELECT 1 FROM pg_class WHERE relname LIKE 'clubhouse_coop%')
     OR EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'clubhouse-coop-cleanup') THEN
    RAISE EXCEPTION 'Rollback incomplete: multiplayer objects remain';
  END IF;
  IF to_regprocedure('public.clubhouse_social_sync(uuid, text, text, bigint)') IS NULL
     OR to_regprocedure('public.clubhouse_presence_sync(uuid, text, text)') IS NULL THEN
    RAISE EXCEPTION 'Presence or social is missing: do not commit; investigate';
  END IF;
END
$verify$;
COMMIT;
