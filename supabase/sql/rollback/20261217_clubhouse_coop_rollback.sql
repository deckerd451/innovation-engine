-- Rollback for 20261217_clubhouse_coop.sql (DRAFT; never applied to a project).
-- Removes only the Lantern Hour multiplayer objects. Presence and social are untouched.
-- Deletes any rounds in progress (ephemeral by design; nothing else is lost).
BEGIN;
SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'clubhouse-coop-cleanup';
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
DROP FUNCTION IF EXISTS private.clubhouse_coop_append(uuid, smallint, text, jsonb, uuid);
DROP FUNCTION IF EXISTS private.clubhouse_coop_caller(uuid, text);
DROP FUNCTION IF EXISTS private.clubhouse_coop_valid(text, jsonb);
DROP TABLE IF EXISTS private.clubhouse_coop_actions;
DROP TABLE IF EXISTS private.clubhouse_coop_seats;
DROP TABLE IF EXISTS private.clubhouse_coop_rounds;
DROP TABLE IF EXISTS private.clubhouse_coop_switch;
COMMIT;
