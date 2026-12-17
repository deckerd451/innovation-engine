-- Retire the empty legacy messages_backup table.
--
-- Safety:
-- - This migration intentionally refuses to proceed if any rows exist.
-- - DROP TABLE uses the default RESTRICT behavior; newly-added dependencies
--   will block the migration rather than be cascaded away.
-- - Re-run the preflight and verify any external retention requirements before
--   applying this migration to production.
--
-- Rollback (manual; run only if the table must be restored):
--
-- CREATE TABLE public.messages_backup (
--   id uuid,
--   conversation_id uuid,
--   sender_id uuid,
--   content text,
--   "read" boolean,
--   created_at timestamp with time zone
-- );
-- ALTER TABLE public.messages_backup ENABLE ROW LEVEL SECURITY;
-- CREATE POLICY "Service role only access to backup"
--   ON public.messages_backup
--   FOR ALL TO service_role
--   USING (true) WITH CHECK (true);
-- GRANT ALL PRIVILEGES ON TABLE public.messages_backup
--   TO anon, authenticated, service_role;
--
-- The table was verified to have no primary key, indexes, constraints,
-- triggers, foreign keys, defaults, or comments at preparation time.

DO $migration$
DECLARE
  backup_rows bigint;
BEGIN
  IF to_regclass('public.messages_backup') IS NULL THEN
    RAISE NOTICE 'public.messages_backup is already absent; nothing to retire.';
    RETURN;
  END IF;

  EXECUTE 'SELECT count(*) FROM public.messages_backup'
    INTO backup_rows;

  IF backup_rows <> 0 THEN
    RAISE EXCEPTION
      'Refusing to drop public.messages_backup: expected 0 rows, found %.',
      backup_rows;
  END IF;
END
$migration$;

DROP TABLE IF EXISTS public.messages_backup;
