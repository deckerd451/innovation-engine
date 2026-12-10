-- Rollback for 20261210b_hpoe_open_audience.sql: back to an operator-only
-- audience. Removes the trigger, its function, every row the open release
-- added, and the added_by column. Operator rows (the pilot) stay.
-- Removed members keep their stored collaborations and can still withdraw;
-- they can no longer start or advance one (HPOE's audience rule). Idempotent.

BEGIN;

DROP TRIGGER IF EXISTS hpoe_audience_open_release ON public.community;
DROP FUNCTION IF EXISTS public.hpoe_audience_add_member();
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
             AND table_name = 'hpoe_audience' AND column_name = 'added_by') THEN
    DELETE FROM public.hpoe_audience WHERE added_by = 'open_release';
    ALTER TABLE public.hpoe_audience DROP COLUMN added_by;
  END IF;
END $$;

COMMIT;
