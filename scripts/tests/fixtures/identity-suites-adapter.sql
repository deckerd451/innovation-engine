-- Adapter so the existing connection, membership and notification suites can
-- run with 20261129f applied. The authorization baselines model only what
-- those suites needed before; 20261129f's function also reads two things
-- production has and the baselines leave out:
--   - community.created_at (production: timestamptz, never null)
--   - auth.users (id, email, email_confirmed_at)
-- Nothing else is changed. Throwaway clusters only.
ALTER TABLE public.community ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
CREATE TABLE IF NOT EXISTS auth.users (id uuid PRIMARY KEY, email text, email_confirmed_at timestamptz);
