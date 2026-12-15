-- Rollback for 20261216_clubhouse_social.sql. Removes everything it added,
-- including blocks and any reports (deleting them is consistent with the
-- retention policy). Presence is untouched. Browsers fall back to
-- clubhouse_presence_sync automatically when clubhouse_social_sync is gone.
BEGIN;
SELECT cron.unschedule(j.jobid) FROM cron.job AS j WHERE j.jobname = 'clubhouse-social-cleanup';
DROP FUNCTION IF EXISTS public.clubhouse_social_sync(uuid, text, text, bigint);
DROP FUNCTION IF EXISTS public.clubhouse_social_send(uuid, text, text, text);
DROP FUNCTION IF EXISTS public.clubhouse_social_block(bigint, text, text);
DROP FUNCTION IF EXISTS public.clubhouse_social_blocks();
DROP FUNCTION IF EXISTS public.clubhouse_social_unblock(uuid);
DROP FUNCTION IF EXISTS public.clubhouse_social_report(bigint, text, text, text, boolean);
DROP FUNCTION IF EXISTS public.clubhouse_social_moderation();
DROP FUNCTION IF EXISTS public.clubhouse_social_mod_reports(text);
DROP FUNCTION IF EXISTS public.clubhouse_social_mod_act(uuid, text, text);
DROP FUNCTION IF EXISTS public.clubhouse_social_mod_lift(uuid);
DROP FUNCTION IF EXISTS private.clubhouse_social_moderator();
DROP FUNCTION IF EXISTS private.clubhouse_social_cleanup();
DROP FUNCTION IF EXISTS private.clubhouse_social_caller();
DROP FUNCTION IF EXISTS private.clubhouse_social_find(uuid, text, text);
DROP FUNCTION IF EXISTS private.clubhouse_social_receipt(bigint, uuid);
DROP FUNCTION IF EXISTS private.clubhouse_social_blocked(uuid, uuid);
DROP FUNCTION IF EXISTS private.clubhouse_social_shown(uuid);
DROP FUNCTION IF EXISTS private.clubhouse_social_room(text);
DROP FUNCTION IF EXISTS private.clubhouse_social_clean(text);
DROP TABLE IF EXISTS private.clubhouse_social_messages, private.clubhouse_social_retracted, private.clubhouse_social_blocks,
  private.clubhouse_social_reports, private.clubhouse_social_silences, private.clubhouse_social_moderators,
  private.clubhouse_social_secret, private.clubhouse_social_switch;
COMMIT;
