-- Lantern Hour multiplayer, away hold (20261222_clubhouse_coop_away.sql): READ-ONLY verification.
-- Changes nothing. Every row must say pass = true. Run right after applying 20261222 on top of a verified
-- 20261217. (clubhouse_coop_verify.sql describes 20261217 alone: its function counts are 6 and 13.)
SELECT check_name, pass, detail FROM (VALUES
  (1, 'away_since and away_auth_session columns, and left_reason accepts away',
      (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'private' AND table_name = 'clubhouse_coop_seats' AND column_name IN ('away_since', 'away_auth_session')) = 2
        AND EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'private.clubhouse_coop_seats'::regclass AND k.contype = 'c' AND pg_get_constraintdef(k.oid) LIKE '%''away''%'), ''),
  (2, 'members can call exactly the 7 public functions (clubhouse_coop_away added); visitors none',
      (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname LIKE 'clubhouse_coop%'
         AND has_function_privilege('authenticated', p.oid, 'EXECUTE') AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND p.prosecdef) = 7, ''),
  (3, 'the 14 private helpers exist (clubhouse_coop_away_hold added) and are not callable by members or visitors',
      (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'private' AND p.proname LIKE 'clubhouse_coop%') = 14
        AND NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'private' AND p.proname LIKE 'clubhouse_coop%'
          AND (has_function_privilege('authenticated', p.oid, 'EXECUTE') OR has_function_privilege('anon', p.oid, 'EXECUTE'))), ''),
  (4, 'every multiplayer function pins search_path to empty',
      NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.proname LIKE 'clubhouse_coop%' AND NOT (coalesce(p.proconfig, '{}') @> ARRAY['search_path=""'])), ''),
  (5, 'the hold is 6 min 30 s from going away (90 s lease + 5 min)', private.clubhouse_coop_away_hold() = interval '6 minutes 30 seconds', ''),
  (6, 'multiplayer is still OFF, pilot-only, list empty, no rounds',
      (SELECT NOT enabled AND pilot_only FROM private.clubhouse_coop_switch WHERE id) AND NOT EXISTS (SELECT 1 FROM private.clubhouse_coop_pilot)
        AND NOT EXISTS (SELECT 1 FROM private.clubhouse_coop_rounds), ''),
  (7, 'presence and social untouched; room talk still paused; cleanup job once a minute',
      md5(pg_get_functiondef('public.clubhouse_social_sync(uuid, text, text, bigint)'::regprocedure)) = '0fa128b809045f4e64904eecf143b5da'
        AND md5(pg_get_functiondef('public.clubhouse_presence_sync(uuid, text, text)'::regprocedure)) = '053e704ab8b3ad23bab1f4e073c40cca'
        AND (SELECT NOT enabled FROM private.clubhouse_social_switch WHERE id)
        AND (SELECT count(*) FROM cron.job WHERE jobname = 'clubhouse-coop-cleanup' AND schedule = '* * * * *') = 1, ''),
  (8, 'function fingerprint: must equal 14ef64a0ad924a395743807f19c35d0c (docs/CLUBHOUSE_COOP.md)',
      (SELECT md5(string_agg(p.proname || ':' || md5(p.prosrc), ',' ORDER BY p.proname)) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname IN ('public', 'private') AND p.proname LIKE 'clubhouse_coop%') = '14ef64a0ad924a395743807f19c35d0c',
      (SELECT md5(string_agg(p.proname || ':' || md5(p.prosrc), ',' ORDER BY p.proname)) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname IN ('public', 'private') AND p.proname LIKE 'clubhouse_coop%'))
) AS c(n, check_name, pass, detail)
ORDER BY n;
