BEGIN;

CREATE TABLE public.hpoe_reusable_outcome (
  proposal_id uuid NOT NULL DEFAULT gen_random_uuid(),
  collaboration_id uuid PRIMARY KEY REFERENCES public.hpoe_collaboration(id) ON DELETE CASCADE,
  proposer uuid NOT NULL REFERENCES public.hpoe_opt_in(user_id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('asset', 'capability')),
  description text NOT NULL CHECK (char_length(btrim(description)) BETWEEN 1 AND 180),
  confirmed boolean NOT NULL DEFAULT false,
  initiator_reported_reuse boolean NOT NULL DEFAULT false,
  invitee_reported_reuse boolean NOT NULL DEFAULT false
);

ALTER TABLE public.hpoe_reusable_outcome ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hpoe_reusable_outcome FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.hpoe_my_reusable_outcomes(p_collaborations uuid[])
RETURNS TABLE (proposal_id uuid, collaboration_id uuid, kind text, description text, own_proposal boolean, confirmed boolean, own_reuse boolean, joint_reuse boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT o.proposal_id, o.collaboration_id, o.kind, o.description, o.proposer = auth.uid(), o.confirmed,
    CASE WHEN c.initiator = auth.uid() THEN o.initiator_reported_reuse ELSE o.invitee_reported_reuse END,
    o.initiator_reported_reuse AND o.invitee_reported_reuse
  FROM public.hpoe_reusable_outcome AS o
  JOIN public.hpoe_collaboration AS c ON c.id = o.collaboration_id
  WHERE auth.uid() IN (c.initiator, c.invitee)
    AND cardinality(p_collaborations) BETWEEN 1 AND 20
    AND c.id = ANY(p_collaborations)
  ORDER BY c.created_at DESC, c.id
  LIMIT 20;
$$;

CREATE FUNCTION public.hpoe_change_reusable_outcome(
  p_collaboration uuid, p_action text, p_kind text DEFAULT NULL, p_description text DEFAULT NULL, p_proposal uuid DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  actor uuid := auth.uid();
  collaboration public.hpoe_collaboration%ROWTYPE;
BEGIN
  SELECT * INTO collaboration FROM public.hpoe_collaboration
  WHERE id = p_collaboration AND actor IN (initiator, invitee)
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Collaboration unavailable' USING ERRCODE = '42501';
  END IF;

  IF p_action = 'withdraw' THEN
    DELETE FROM public.hpoe_reusable_outcome WHERE collaboration_id = p_collaboration;
    RETURN;
  END IF;

  IF NOT collaboration.initiator_confirmed OR NOT collaboration.invitee_confirmed
    OR NOT EXISTS (SELECT FROM public.hpoe_audience WHERE user_id = collaboration.initiator)
    OR NOT EXISTS (SELECT FROM public.hpoe_audience WHERE user_id = collaboration.invitee) THEN
    RAISE EXCEPTION 'Outcome unavailable' USING ERRCODE = '42501';
  END IF;

  IF p_action = 'propose' THEN
    INSERT INTO public.hpoe_reusable_outcome (collaboration_id, proposer, kind, description)
    VALUES (p_collaboration, actor, p_kind, btrim(p_description));
  ELSIF p_action = 'confirm' THEN
    UPDATE public.hpoe_reusable_outcome
    SET confirmed = true
    WHERE collaboration_id = p_collaboration AND proposer <> actor
      AND proposal_id = p_proposal;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Outcome unavailable or changed' USING ERRCODE = '42501';
    END IF;
  ELSIF p_action = 'report_reuse' THEN
    UPDATE public.hpoe_reusable_outcome
    SET initiator_reported_reuse = initiator_reported_reuse OR actor = collaboration.initiator,
        invitee_reported_reuse = invitee_reported_reuse OR actor = collaboration.invitee
    WHERE collaboration_id = p_collaboration AND proposal_id = p_proposal AND confirmed;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Confirmed outcome unavailable' USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'Unsupported action' USING ERRCODE = '22023';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.hpoe_my_reusable_outcomes(uuid[]), public.hpoe_change_reusable_outcome(uuid, text, text, text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hpoe_my_reusable_outcomes(uuid[]), public.hpoe_change_reusable_outcome(uuid, text, text, text, uuid)
  TO authenticated;

COMMIT;
