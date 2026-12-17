-- Retire the empty legacy theme_actions table.
--
-- SAFETY GATE:
-- This migration intentionally aborts by default. Do not change the
-- confirmation flag to true until the product owner has explicitly confirmed
-- that Theme Actions is retired across current and legacy clients/admin tools.
-- The associated theme_circles and theme_participants feature remains active
-- and is not changed by this migration.
--
-- This is a proposal only. No production SQL has been executed.

DO $migration$
DECLARE
  v_feature_retired_confirmed boolean := false;
  v_rows bigint;
BEGIN
  IF to_regclass('public.theme_actions') IS NULL THEN
    RAISE NOTICE 'public.theme_actions is already absent; nothing to do';
    RETURN;
  END IF;

  IF NOT v_feature_retired_confirmed THEN
    RAISE EXCEPTION
      'Blocked: confirm Theme Actions retirement with the product owner, complete the external-caller review, then explicitly set v_feature_retired_confirmed to true.';
  END IF;

  EXECUTE 'SELECT count(*) FROM public.theme_actions' INTO v_rows;
  IF v_rows <> 0 THEN
    RAISE EXCEPTION
      'Blocked: public.theme_actions contains % rows; export and review data before any retirement.',
      v_rows;
  END IF;

  -- Fail closed if any database object has acquired a dependency since audit.
  IF EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE confrelid = 'public.theme_actions'::regclass
      AND contype = 'f'
  ) THEN
    RAISE EXCEPTION
      'Blocked: another table now has a foreign key to public.theme_actions.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_publication_rel
    WHERE prrelid = 'public.theme_actions'::regclass
  ) THEN
    RAISE EXCEPTION
      'Blocked: public.theme_actions is now part of a Realtime publication.';
  END IF;

  -- No CASCADE: any remaining PostgreSQL dependency will block this drop.
  EXECUTE 'DROP TABLE public.theme_actions RESTRICT';
END
$migration$;

-- Inspected rollback definition (manual, only if the table must be restored):
--
-- CREATE TABLE public.theme_actions (
--   id uuid NOT NULL DEFAULT gen_random_uuid(),
--   theme_id uuid NOT NULL,
--   created_by uuid NOT NULL,
--   action_type text NOT NULL,
--   title text NOT NULL,
--   description text,
--   metadata jsonb DEFAULT '{}'::jsonb,
--   created_at timestamptz DEFAULT now(),
--   resolved_at timestamptz,
--   CONSTRAINT theme_actions_pkey PRIMARY KEY (id),
--   CONSTRAINT theme_actions_action_type_check
--     CHECK (action_type = ANY (ARRAY[
--       'propose_project', 'schedule_session',
--       'draft_outline', 'signal_availability'
--     ])),
--   CONSTRAINT theme_actions_created_by_fkey
--     FOREIGN KEY (created_by) REFERENCES public.community(id),
--   CONSTRAINT theme_actions_theme_id_fkey
--     FOREIGN KEY (theme_id) REFERENCES public.theme_circles(id) ON DELETE CASCADE
-- );
-- ALTER TABLE public.theme_actions ENABLE ROW LEVEL SECURITY;
-- CREATE POLICY "Authenticated users can propose actions"
--   ON public.theme_actions FOR INSERT
--   WITH CHECK (auth.uid() IS NOT NULL);
-- CREATE POLICY "Signed-in members can view theme actions"
--   ON public.theme_actions FOR SELECT TO authenticated
--   USING (true);
-- GRANT ALL PRIVILEGES ON TABLE public.theme_actions
--   TO anon, authenticated, service_role;
--
-- Rollback recreates the inspected empty structure and access rules only;
-- it cannot restore rows if any are created and later lost.
