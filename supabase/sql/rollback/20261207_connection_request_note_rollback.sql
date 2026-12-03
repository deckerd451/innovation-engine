-- Rollback for 20261207_connection_request_note.sql.
-- Restores the reviewed trigger body (20261013) and removes the note column.
-- Dropping the column deletes any notes already written.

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
    OR NEW.context_prompt IS DISTINCT FROM OLD.context_prompt THEN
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

ALTER TABLE public.connections DROP CONSTRAINT IF EXISTS connections_request_note_check;
ALTER TABLE public.connections DROP COLUMN IF EXISTS request_note;
