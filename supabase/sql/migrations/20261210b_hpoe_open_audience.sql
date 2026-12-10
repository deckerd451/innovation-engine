-- HPOE opens beyond the pilot: every member with an account is in the
-- audience, and opts in themselves (2026-12-10, owner decision).
--
-- Before: public.hpoe_audience held only operator-added accounts (3, the
-- pilot). Every HPOE function requires both participants to be in it.
-- After:
--   - Existing rows are kept and marked added_by = 'operator'.
--   - Every account that has a community profile is added, marked
--     added_by = 'open_release'.
--   - A new or newly claimed profile adds its account the same way.
--   - Nothing else changes: members still opt in themselves
--     (public.hpoe_opt_in), can invite only accepted connections who have
--     also opted in, and keep every withdrawal and deletion path.
--
-- Release policy approved by the owner for the wider audience (2026-12-10),
-- the current rules: records are kept until either participant removes the
-- collaboration or leaves HPOE, which deletes them; a decline suppresses
-- repeat suggestions; the owner removes anyone misusing it; Gemini stays at
-- 4 requests per person and 20 per day in total. Research stays off.
--
-- Removing someone: DELETE FROM public.hpoe_audience WHERE user_id = '<uuid>'.
-- It sticks: the trigger adds an account only when a profile first gets it,
-- and re-applying this migration does not backfill again.
--
-- Rollback: supabase/sql/rollback/20261210b_hpoe_open_audience_rollback.sql
-- removes only the rows this release added, the trigger and the column.

BEGIN;

DO $guard$
DECLARE v_cols text;
BEGIN
  IF to_regclass('public.hpoe_audience') IS NULL OR to_regclass('public.community') IS NULL THEN
    RAISE EXCEPTION 'hpoe_audience or community is missing; not applying';
  END IF;
  SELECT string_agg(column_name, ',' ORDER BY ordinal_position) INTO v_cols
    FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'hpoe_audience';
  IF v_cols NOT IN ('user_id', 'user_id,added_by') THEN
    RAISE EXCEPTION 'hpoe_audience is not the reviewed shape (%); not applying', v_cols;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
                 AND table_name = 'community' AND column_name = 'user_id') THEN
    RAISE EXCEPTION 'community.user_id is missing; not applying';
  END IF;
END $guard$;

-- First application only: the backfill below runs once.
CREATE TEMP TABLE hpoe_open_audience_first ON COMMIT DROP AS
SELECT NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
                   AND table_name = 'hpoe_audience' AND column_name = 'added_by') AS first;

ALTER TABLE public.hpoe_audience ADD COLUMN IF NOT EXISTS added_by text NOT NULL DEFAULT 'operator';
DO $$ BEGIN
  ALTER TABLE public.hpoe_audience ADD CONSTRAINT hpoe_audience_added_by_check
    CHECK (added_by IN ('operator', 'open_release'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE OR REPLACE FUNCTION public.hpoe_audience_add_member()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  -- Only when a profile first gets this account (created or claimed), so a
  -- member the owner removed is not added back by an ordinary profile edit.
  IF NEW.user_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR OLD.user_id IS DISTINCT FROM NEW.user_id)
     AND EXISTS (SELECT 1 FROM auth.users u WHERE u.id = NEW.user_id) THEN
    INSERT INTO public.hpoe_audience (user_id, added_by)
    VALUES (NEW.user_id, 'open_release')
    ON CONFLICT (user_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.hpoe_audience_add_member() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS hpoe_audience_open_release ON public.community;
CREATE TRIGGER hpoe_audience_open_release
  AFTER INSERT OR UPDATE OF user_id ON public.community
  FOR EACH ROW EXECUTE FUNCTION public.hpoe_audience_add_member();

INSERT INTO public.hpoe_audience (user_id, added_by)
SELECT DISTINCT c.user_id, 'open_release'
FROM public.community c
JOIN auth.users u ON u.id = c.user_id
WHERE (SELECT first FROM hpoe_open_audience_first)
ON CONFLICT (user_id) DO NOTHING;

COMMIT;
