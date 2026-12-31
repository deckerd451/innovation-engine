-- Clubhouse social: READ-ONLY pre-check before applying 20261216_clubhouse_social.sql.
-- Changes nothing. Every row must say pass = true.
-- Run in the Supabase SQL editor for project mqbsjlgnsirqsmfnreqd, as postgres.
SELECT check_name, pass, detail FROM (VALUES
  (1, 'presence registry is installed',
      to_regprocedure('public.clubhouse_presence_sync(uuid, text, text)') IS NOT NULL
        AND to_regprocedure('private.clubhouse_presence_member()') IS NOT NULL
        AND to_regprocedure('private.clubhouse_presence_named(text)') IS NOT NULL
        AND to_regclass('private.clubhouse_presence') IS NOT NULL
        AND to_regclass('private.clubhouse_presence_switch') IS NOT NULL, ''),
  (2, 'admin helper is the reviewed one (same body as production, 14 Dec 2026)',
      to_regprocedure('private.is_admin()') IS NOT NULL
        AND md5(pg_get_functiondef('private.is_admin()'::regprocedure)) = 'e752e67487f6eeae8b372a39e2f6f0b2',
      md5(pg_get_functiondef('private.is_admin()'::regprocedure))),
  (3, 'no clubhouse social objects exist yet',
      NOT EXISTS (SELECT 1 FROM pg_class WHERE relname LIKE 'clubhouse_social%') AND NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname LIKE 'clubhouse_social%'),
      (SELECT count(*) FROM pg_class WHERE relname LIKE 'clubhouse_social%') || ' relations, ' || (SELECT count(*) FROM pg_proc WHERE proname LIKE 'clubhouse_social%') || ' functions'),
  (4, 'pgcrypto in schema extensions (hmac, gen_random_bytes)',
      to_regprocedure('extensions.hmac(bytea, bytea, text)') IS NOT NULL AND to_regprocedure('extensions.gen_random_bytes(integer)') IS NOT NULL, ''),
  (5, 'pg_cron installed', EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron'), ''),
  (6, 'public.community has user_role and id primary key',
      EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.community'::regclass AND attname = 'user_role' AND NOT attisdropped)
        AND EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.community'::regclass AND contype = 'p'), ''),
  (7, 'current user can create in schema private', has_schema_privilege('private', 'CREATE'), current_user::text)
) AS c(n, check_name, pass, detail)
ORDER BY n;
