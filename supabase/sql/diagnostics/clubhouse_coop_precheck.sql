-- Lantern Hour multiplayer: READ-ONLY pre-check before applying 20261217_clubhouse_coop.sql.
-- Changes nothing. Every row must say pass = true. Run in the Supabase SQL editor for project
-- mqbsjlgnsirqsmfnreqd, as postgres. Rows 2-6 pin the exact presence and social functions the
-- migration was tested against (innovation-engine CI, clubhouse-coop on a local stack).
SELECT check_name, pass, detail FROM (VALUES
  (1, 'no multiplayer objects exist yet',
      NOT EXISTS (SELECT 1 FROM pg_class WHERE relname LIKE 'clubhouse_coop%') AND NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname LIKE 'clubhouse_coop%')
        AND NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'clubhouse-coop-cleanup'),
      (SELECT count(*) FROM pg_class WHERE relname LIKE 'clubhouse_coop%') || ' relations, ' || (SELECT count(*) FROM pg_proc WHERE proname LIKE 'clubhouse_coop%') || ' functions'),
  (2, 'social sync is the tested one', md5(pg_get_functiondef('public.clubhouse_social_sync(uuid, text, text, bigint)'::regprocedure)) = '0fa128b809045f4e64904eecf143b5da', ''),
  (3, 'presence sync is the tested one', md5(pg_get_functiondef('public.clubhouse_presence_sync(uuid, text, text)'::regprocedure)) = '053e704ab8b3ad23bab1f4e073c40cca', ''),
  (4, 'member check (incl. revoked sessions) is the tested one', md5(pg_get_functiondef('private.clubhouse_presence_member()'::regprocedure)) = 'b028bc3b053a8f9a84f3fbfafc416018', ''),
  (5, 'name check is the tested one', md5(pg_get_functiondef('private.clubhouse_presence_named(text)'::regprocedure)) = '7366153cdfd1cfe87fae67c53f4d4716', ''),
  (6, 'block check is the tested one', md5(pg_get_functiondef('private.clubhouse_social_blocked(uuid, uuid)'::regprocedure)) = '0da08d49377178ecb4d880af3cb74a50', ''),
  (7, 'silences and blocks tables, presence and social switches exist',
      to_regclass('private.clubhouse_social_silences') IS NOT NULL AND to_regclass('private.clubhouse_social_blocks') IS NOT NULL
        AND to_regclass('private.clubhouse_presence') IS NOT NULL AND to_regclass('private.clubhouse_presence_switch') IS NOT NULL
        AND to_regclass('private.clubhouse_social_switch') IS NOT NULL, ''),
  (8, 'room talk is paused (stays paused)', (SELECT NOT enabled FROM private.clubhouse_social_switch WHERE id), ''),
  (9, 'public.community has the columns the checks use',
      (SELECT count(*) FROM pg_attribute WHERE attrelid = 'public.community'::regclass AND NOT attisdropped
        AND attname IN ('id', 'user_id', 'name', 'is_disabled', 'is_hidden', 'onboarding_completed', 'profile_completed')) = 7, ''),
  (10, 'pg_cron installed', EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron'), (SELECT extversion FROM pg_extension WHERE extname = 'pg_cron')),
  (11, 'current user can create in schema private', has_schema_privilege('private', 'CREATE'), current_user::text)
) AS c(n, check_name, pass, detail)
ORDER BY n;
