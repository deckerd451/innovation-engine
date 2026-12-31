-- Clubhouse presence: READ-ONLY pre-check before applying
-- 20261215_clubhouse_presence_registry.sql and 20261215b_clubhouse_presence_cleanup_job.sql.
-- Changes nothing. Every row must say pass = true (pg_cron only matters for 20261215b).
-- Run in the Supabase SQL editor for project mqbsjlgnsirqsmfnreqd, as postgres.
SELECT check_name, pass, detail FROM (VALUES
  (1, 'deployed identity helper is the reviewed one',
      md5(pg_get_functiondef('private.current_active_community_id()'::regprocedure)) = 'aba6fb8c4befb1e5c36b772f3e210cbd',
      md5(pg_get_functiondef('private.current_active_community_id()'::regprocedure))),
  (2, 'no clubhouse presence objects exist yet',
      NOT EXISTS (SELECT 1 FROM pg_class WHERE relname LIKE 'clubhouse_presence%') AND NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname LIKE 'clubhouse_presence%'),
      (SELECT count(*) FROM pg_class WHERE relname LIKE 'clubhouse_presence%') || ' relations, ' || (SELECT count(*) FROM pg_proc WHERE proname LIKE 'clubhouse_presence%') || ' functions'),
  (3, 'schema private exists and current user can create in it',
      to_regnamespace('private') IS NOT NULL AND has_schema_privilege('private', 'CREATE'),
      current_user::text),
  (4, 'public.community has the columns presence reads',
      (SELECT count(*) FROM pg_attribute WHERE attrelid = 'public.community'::regclass AND NOT attisdropped
         AND (attname, format_type(atttypid, atttypmod)) IN (('id', 'uuid'), ('user_id', 'uuid'), ('name', 'text'), ('is_disabled', 'boolean'),
                                                              ('is_hidden', 'boolean'), ('onboarding_completed', 'boolean'), ('profile_completed', 'boolean'))) = 7,
      'id, user_id, name, is_disabled, is_hidden, onboarding_completed, profile_completed'),
  (5, 'public.community.id is a primary key (presence references it)',
      EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.community'::regclass AND contype = 'p'
                AND conkey = ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid = 'public.community'::regclass AND attname = 'id')]::int2[]),
      ''),
  (6, 'auth.sessions has id, user_id, not_after',
      (SELECT count(*) FROM pg_attribute WHERE attrelid = 'auth.sessions'::regclass AND NOT attisdropped AND attname IN ('id', 'user_id', 'not_after')) = 3,
      ''),
  (7, 'auth.jwt() and auth.uid() exist',
      to_regprocedure('auth.jwt()') IS NOT NULL AND to_regprocedure('auth.uid()') IS NOT NULL, ''),
  (8, 'current user can read auth.sessions (the functions run as their owner)',
      has_table_privilege('auth.sessions', 'SELECT'), current_user::text),
  (9, 'PostgreSQL 15 or later', current_setting('server_version_num')::int >= 150000, current_setting('server_version')),
  (10, 'pg_cron available (needed by 20261215b only)',
      EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron'),
      coalesce((SELECT 'installed ' || extversion FROM pg_extension WHERE extname = 'pg_cron'), 'not installed; 20261215b installs it'))
) AS c(n, check_name, pass, detail)
ORDER BY n;
