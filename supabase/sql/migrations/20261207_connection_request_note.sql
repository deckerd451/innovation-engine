-- An optional note on a connection request (hybrid decision, 2026-12-03:
-- a first message still waits for an accepted connection; the note travels
-- with the request so the recipient knows why someone wants to connect).
--
-- * connections.request_note: up to 280 characters, written by the sender
--   when the request is created and never changed afterwards (the existing
--   trigger, extended below, rejects any later change by either member).
-- * Who can read it is unchanged from the rest of the row: only the two
--   members on the connection ("Users can view their connections").
--   No function returns connection rows to anyone else; the community
--   pulse and admin analytics only count them.
-- * Notifications do not include it.
--
-- Guarded: the trigger function is replaced only if its live body is the
-- reviewed one (20261013_notification_connection_authz.sql).
-- Rollback: supabase/sql/rollback/20261207_connection_request_note_rollback.sql

DO $guard$
BEGIN
  IF md5((SELECT prosrc FROM pg_proc WHERE oid = 'public.enforce_connection_authorization()'::regprocedure))
     NOT IN ('dad977c51940e63b341269a557aee608', 'd19990700eca2632cb0c99d9a6e73aeb') THEN
    RAISE EXCEPTION 'enforce_connection_authorization() differs from the reviewed body; not applying';
  END IF;
END
$guard$;

ALTER TABLE public.connections ADD COLUMN IF NOT EXISTS request_note TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'connections_request_note_check' AND conrelid = 'public.connections'::regclass
  ) THEN
    ALTER TABLE public.connections ADD CONSTRAINT connections_request_note_check
      CHECK (request_note IS NULL OR char_length(btrim(request_note)) BETWEEN 1 AND 280);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.enforce_connection_authorization()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_is_from boolean;
  v_is_to boolean;
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM community c WHERE c.id = NEW.from_user_id AND c.user_id = auth.uid()) THEN
      RAISE EXCEPTION 'Connection requests can only be sent as yourself' USING ERRCODE = '42501';
    END IF;
    IF NEW.status IS DISTINCT FROM 'pending' THEN
      RAISE EXCEPTION 'New connection requests must be pending' USING ERRCODE = '42501';
    END IF;
    IF NEW.context_status IS NOT NULL AND NEW.context_status <> 'pending' THEN
      RAISE EXCEPTION 'New collaboration invitations must be pending' USING ERRCODE = '42501';
    END IF;
    IF NEW.context_completed_at IS NOT NULL OR NEW.context_completed_by IS NOT NULL THEN
      RAISE EXCEPTION 'New collaboration invitations cannot be completed' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  v_is_from := EXISTS (SELECT 1 FROM community c WHERE c.id = OLD.from_user_id AND c.user_id = auth.uid());
  v_is_to := EXISTS (SELECT 1 FROM community c WHERE c.id = OLD.to_user_id AND c.user_id = auth.uid());
  IF NOT (v_is_from OR v_is_to) THEN
    RAISE EXCEPTION 'Only the two members on a connection can change it' USING ERRCODE = '42501';
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
    OR NEW.from_user_id IS DISTINCT FROM OLD.from_user_id
    OR NEW.to_user_id IS DISTINCT FROM OLD.to_user_id
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
    OR NEW.type IS DISTINCT FROM OLD.type
    OR NEW.context_type IS DISTINCT FROM OLD.context_type
    OR NEW.context_reason IS DISTINCT FROM OLD.context_reason
    OR NEW.context_prompt IS DISTINCT FROM OLD.context_prompt
    OR NEW.request_note IS DISTINCT FROM OLD.request_note THEN
    RAISE EXCEPTION 'Connection identity and invitation text cannot be changed' USING ERRCODE = '42501';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NOT (
      (OLD.status = 'pending' AND NEW.status IN ('accepted', 'rejected') AND v_is_to)
      OR (OLD.status = 'pending' AND NEW.status = 'canceled' AND v_is_from)
    ) THEN
      RAISE EXCEPTION 'Connection status cannot change from % to % for this member', OLD.status, NEW.status USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Collaboration Concierge context
  IF NEW.context_status IS DISTINCT FROM OLD.context_status THEN
    IF NOT (
      OLD.context_type IS NOT NULL AND (
        (OLD.context_status = 'pending' AND NEW.context_status = 'accepted' AND v_is_to AND NEW.status = 'accepted')
        OR (OLD.context_status = 'pending' AND NEW.context_status = 'declined' AND v_is_to)
        OR (OLD.context_status = 'accepted' AND NEW.context_status = 'completed' AND NEW.status = 'accepted')
      )
    ) THEN
      RAISE EXCEPTION 'Collaboration status cannot change from % to % for this member', OLD.context_status, NEW.context_status USING ERRCODE = '42501';
    END IF;
  END IF;

  IF NEW.context_completed_at IS DISTINCT FROM OLD.context_completed_at
    OR NEW.context_completed_by IS DISTINCT FROM OLD.context_completed_by THEN
    IF NOT (
      OLD.context_status = 'accepted' AND NEW.context_status = 'completed'
      AND EXISTS (SELECT 1 FROM community c WHERE c.id = NEW.context_completed_by AND c.user_id = auth.uid())
    ) THEN
      RAISE EXCEPTION 'Collaboration completion can only be recorded by the member completing it' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF NEW.context_schedule IS DISTINCT FROM OLD.context_schedule AND OLD.context_type IS NULL THEN
    RAISE EXCEPTION 'Only collaboration invitations have a schedule' USING ERRCODE = '42501';
  END IF;

  IF NEW.context_outcome IS DISTINCT FROM OLD.context_outcome
    AND (OLD.context_type IS NULL OR NEW.context_status IS DISTINCT FROM 'completed') THEN
    RAISE EXCEPTION 'A collaboration outcome can only be recorded once it is complete' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_connection_authorization() FROM PUBLIC, anon, authenticated;
