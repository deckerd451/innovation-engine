BEGIN;

-- Additive, dormant foundation. No enrollment, assignment or export RPC.
CREATE TABLE public.hpoe_learning_consent (
  user_id uuid PRIMARY KEY REFERENCES public.hpoe_opt_in(user_id) ON DELETE CASCADE,
  scope text NOT NULL CHECK (scope = 'aggregate-evaluation'),
  consent_version text NOT NULL CHECK (consent_version ~ '^[a-z0-9][a-z0-9.-]{0,63}$'),
  granted_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  expires_at timestamptz NOT NULL,
  CHECK (expires_at > granted_at AND expires_at <= granted_at + interval '365 days')
);
ALTER TABLE public.hpoe_learning_consent ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hpoe_learning_consent FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.hpoe_learning_consent TO authenticated;
CREATE POLICY hpoe_learning_own_read ON public.hpoe_learning_consent
  FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY hpoe_learning_own_withdraw ON public.hpoe_learning_consent
  FOR DELETE TO authenticated USING (user_id = auth.uid());

ALTER TABLE public.hpoe_collaboration
  ADD COLUMN strategy_version text,
  ADD COLUMN planner_version text,
  ADD COLUMN accepted_at timestamptz,
  ADD COLUMN started_at timestamptz,
  ADD COLUMN jointly_confirmed_at timestamptz;
ALTER TABLE public.hpoe_reusable_outcome
  ADD COLUMN confirmed_at timestamptz,
  ADD COLUMN initiator_reuse_at timestamptz,
  ADD COLUMN invitee_reuse_at timestamptz;
ALTER TABLE public.hpoe_outcome_transfer
  ADD COLUMN target_initiator_reuse_at timestamptz,
  ADD COLUMN target_invitee_reuse_at timestamptz;

CREATE FUNCTION public.hpoe_stamp_collaboration_transitions()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW.accepted_at := COALESCE(OLD.accepted_at, CASE WHEN OLD.phase = 'invited' AND NEW.phase = 'accepted'
    THEN statement_timestamp() END);
  NEW.started_at := COALESCE(OLD.started_at, CASE WHEN OLD.phase = 'accepted' AND NEW.phase = 'started'
    THEN statement_timestamp() END);
  NEW.jointly_confirmed_at := COALESCE(OLD.jointly_confirmed_at,
    CASE WHEN NOT (OLD.initiator_confirmed AND OLD.invitee_confirmed) AND NEW.initiator_confirmed AND NEW.invitee_confirmed
      THEN statement_timestamp() END);
  RETURN NEW;
END;
$$;

CREATE FUNCTION public.hpoe_stamp_outcome_transitions()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW.confirmed_at := COALESCE(OLD.confirmed_at, CASE WHEN NOT OLD.confirmed AND NEW.confirmed THEN statement_timestamp() END);
  NEW.initiator_reuse_at := COALESCE(OLD.initiator_reuse_at,
    CASE WHEN NOT OLD.initiator_reported_reuse AND NEW.initiator_reported_reuse THEN statement_timestamp() END);
  NEW.invitee_reuse_at := COALESCE(OLD.invitee_reuse_at,
    CASE WHEN NOT OLD.invitee_reported_reuse AND NEW.invitee_reported_reuse THEN statement_timestamp() END);
  RETURN NEW;
END;
$$;

CREATE FUNCTION public.hpoe_stamp_transfer_transitions()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW.target_initiator_reuse_at := COALESCE(OLD.target_initiator_reuse_at,
    CASE WHEN NOT OLD.target_initiator_reuse AND NEW.target_initiator_reuse THEN statement_timestamp() END);
  NEW.target_invitee_reuse_at := COALESCE(OLD.target_invitee_reuse_at,
    CASE WHEN NOT OLD.target_invitee_reuse AND NEW.target_invitee_reuse THEN statement_timestamp() END);
  RETURN NEW;
END;
$$;

CREATE TRIGGER hpoe_stamp_collaboration_transitions BEFORE UPDATE ON public.hpoe_collaboration
  FOR EACH ROW EXECUTE FUNCTION public.hpoe_stamp_collaboration_transitions();
CREATE TRIGGER hpoe_stamp_outcome_transitions BEFORE UPDATE ON public.hpoe_reusable_outcome
  FOR EACH ROW EXECUTE FUNCTION public.hpoe_stamp_outcome_transitions();
CREATE TRIGGER hpoe_stamp_transfer_transitions BEFORE UPDATE ON public.hpoe_outcome_transfer
  FOR EACH ROW EXECUTE FUNCTION public.hpoe_stamp_transfer_transitions();
REVOKE ALL ON FUNCTION public.hpoe_stamp_collaboration_transitions(), public.hpoe_stamp_outcome_transitions(),
  public.hpoe_stamp_transfer_transitions() FROM PUBLIC, anon, authenticated;
COMMIT;
