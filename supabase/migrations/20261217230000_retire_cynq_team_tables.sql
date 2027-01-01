-- Proposal only: retire the legacy CYNQ team scaffolding.
-- This migration intentionally fails closed until product-owner approval is
-- recorded by changing the explicit flag below in a separately reviewed commit.
--
-- It preserves all six cynq_cards records and all other card fields/behavior.
-- It removes only the empty team tables and the unused team_id relationship.

DO $migration$
DECLARE
  v_feature_retired_confirmed boolean := false;
  v_team_count bigint;
  v_member_count bigint;
  v_cards_with_team bigint;
  v_unexpected_incoming_fks bigint;
BEGIN
  IF NOT v_feature_retired_confirmed THEN
    RAISE EXCEPTION
      'CYNQ team retirement is not approved. Confirm the feature is retired across legacy/admin workflows and external callers before enabling this migration.';
  END IF;

  IF to_regclass('public.cynq_teams') IS NULL
     OR to_regclass('public.cynq_team_members') IS NULL
     OR to_regclass('public.cynq_cards') IS NULL THEN
    RAISE EXCEPTION 'Expected CYNQ tables are missing; stop and reconcile the live schema before proceeding.';
  END IF;

  SELECT count(*) INTO v_team_count FROM public.cynq_teams;
  SELECT count(*) INTO v_member_count FROM public.cynq_team_members;
  SELECT count(*) INTO v_cards_with_team
    FROM public.cynq_cards WHERE team_id IS NOT NULL;

  IF v_team_count <> 0 OR v_member_count <> 0 OR v_cards_with_team <> 0 THEN
    RAISE EXCEPTION
      'CYNQ retirement precondition failed: teams %, team members %, cards with team_id %.',
      v_team_count, v_member_count, v_cards_with_team;
  END IF;

  -- The only expected incoming references to cynq_teams are the two known
  -- internal relationships. Any new dependency blocks the migration.
  SELECT count(*) INTO v_unexpected_incoming_fks
  FROM pg_constraint c
  WHERE c.contype = 'f'
    AND c.confrelid = 'public.cynq_teams'::regclass
    AND NOT (
      (c.conrelid = 'public.cynq_team_members'::regclass
       AND c.conname = 'cynq_team_members_team_id_fkey')
      OR
      (c.conrelid = 'public.cynq_cards'::regclass
       AND c.conname = 'cynq_cards_team_id_fkey')
    );

  IF v_unexpected_incoming_fks <> 0 THEN
    RAISE EXCEPTION
      'Unexpected foreign-key dependencies reference cynq_teams; inspect before retirement.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE schemaname = 'public'
      AND tablename IN ('cynq_teams', 'cynq_team_members')
  ) THEN
    RAISE EXCEPTION
      'A CYNQ team table is in a Realtime publication; inspect consumers before retirement.';
  END IF;
END
$migration$;

-- Remove only the known card-to-team relationship. The cards themselves and
-- their other fields, constraints, policies, indexes, and trigger are kept.
ALTER TABLE public.cynq_cards
  DROP CONSTRAINT cynq_cards_team_id_fkey RESTRICT;

-- Drop the child table before its parent. RESTRICT prevents cascading through
-- any unanticipated dependencies.
DROP TABLE public.cynq_team_members RESTRICT;
DROP TABLE public.cynq_teams RESTRICT;

-- The team feature is retired, so its now-orphaned nullable column is removed.
-- Its team_id index is a dependent index and is removed with the column.
ALTER TABLE public.cynq_cards
  DROP COLUMN team_id RESTRICT;

-- Manual schema restoration outline (not automatic rollback):
-- Recreate public.cynq_teams and public.cynq_team_members with their inspected
-- columns, primary/unique keys, foreign keys to auth.users, and original RLS
-- policies; then add public.cynq_cards.team_id uuid, recreate its FK to
-- cynq_teams(id) ON DELETE SET NULL, and recreate idx_cynq_cards_team_id.
-- Restore table grants to anon, authenticated, and service_role.
-- All three tables had RLS enabled. Original policies:
--   cynq_teams: INSERT "Users can create teams" (auth.uid() = owner_id);
--     SELECT "Users can view teams they're members of" via cynq_team_members.
--   cynq_team_members: SELECT "Users can view team members of their teams"
--     via a self-join on team_id and auth.uid().
-- Recreating schema cannot restore any data added after this audit.
