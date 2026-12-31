-- Lantern Hour multiplayer: READ-ONLY check after the rollback. Changes nothing. Every row must say pass = true.
SELECT check_name, pass FROM (VALUES
  (1, 'no multiplayer objects or job remain',
      NOT EXISTS (SELECT 1 FROM pg_class WHERE relname LIKE 'clubhouse_coop%') AND NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname LIKE 'clubhouse_coop%')
        AND NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'clubhouse-coop-cleanup')),
  (2, 'presence and social intact; room talk still paused',
      to_regprocedure('public.clubhouse_social_sync(uuid, text, text, bigint)') IS NOT NULL AND to_regprocedure('public.clubhouse_presence_sync(uuid, text, text)') IS NOT NULL
        AND (SELECT NOT enabled FROM private.clubhouse_social_switch WHERE id))
) AS c(n, check_name, pass)
ORDER BY n;
