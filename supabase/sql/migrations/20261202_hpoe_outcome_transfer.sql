BEGIN;

ALTER TABLE public.hpoe_reusable_outcome ADD CONSTRAINT hpoe_outcome_proposal_scope
  UNIQUE (collaboration_id, proposal_id);

CREATE TABLE public.hpoe_outcome_transfer (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_collaboration uuid NOT NULL,
  source_proposal uuid NOT NULL,
  target_collaboration uuid NOT NULL REFERENCES public.hpoe_collaboration(id) ON DELETE CASCADE,
  proposer uuid NOT NULL REFERENCES public.hpoe_opt_in(user_id) ON DELETE CASCADE,
  source_confirmed boolean NOT NULL DEFAULT false,
  target_initiator_reuse boolean NOT NULL DEFAULT false,
  target_invitee_reuse boolean NOT NULL DEFAULT false,
  expires_at timestamptz NOT NULL DEFAULT (statement_timestamp() + interval '30 days'),
  FOREIGN KEY (source_collaboration, source_proposal)
    REFERENCES public.hpoe_reusable_outcome(collaboration_id, proposal_id) ON DELETE CASCADE,
  UNIQUE (source_collaboration, target_collaboration),
  CHECK (source_collaboration <> target_collaboration)
);
CREATE INDEX hpoe_outcome_transfer_target ON public.hpoe_outcome_transfer(target_collaboration);

ALTER TABLE public.hpoe_outcome_transfer ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hpoe_outcome_transfer FROM PUBLIC, anon, authenticated;

-- Private policy predicate. The owner calls it only from the guarded RPCs.
CREATE FUNCTION public.hpoe_outcome_transfer_eligible(
  p_source public.hpoe_collaboration, p_target public.hpoe_collaboration
)
RETURNS boolean LANGUAGE sql STABLE SET search_path = ''
AS $$
  SELECT (p_source).initiator_confirmed AND (p_source).invitee_confirmed
    AND (p_target).phase IN ('accepted', 'started')
    AND (p_source).created_at < (p_target).created_at
    AND NOT EXISTS (
      SELECT FROM unnest(ARRAY[(p_source).initiator, (p_source).invitee,
        (p_target).initiator, (p_target).invitee]) AS participant(id)
      WHERE NOT EXISTS (SELECT FROM public.hpoe_audience WHERE user_id = participant.id)
    );
$$;
REVOKE ALL ON FUNCTION public.hpoe_outcome_transfer_eligible(public.hpoe_collaboration, public.hpoe_collaboration)
  FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.hpoe_outcome_transfer_targets(p_source uuid)
RETURNS TABLE (target_id uuid, recipe text, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT target.id, target.recipe, target.created_at
  FROM public.hpoe_collaboration AS source
  JOIN public.hpoe_collaboration AS target ON auth.uid() IN (target.initiator, target.invitee)
  WHERE source.id = p_source AND auth.uid() IN (source.initiator, source.invitee)
    AND EXISTS (SELECT FROM public.hpoe_reusable_outcome o WHERE o.collaboration_id = source.id AND o.confirmed)
    AND public.hpoe_outcome_transfer_eligible(source, target)
    AND NOT EXISTS (SELECT FROM public.hpoe_outcome_transfer t
      WHERE t.source_collaboration = source.id AND t.target_collaboration = target.id
        AND t.expires_at > statement_timestamp())
  ORDER BY target.created_at DESC, target.id
  LIMIT 20;
$$;

CREATE FUNCTION public.hpoe_propose_outcome_transfer(p_source uuid, p_proposal uuid, p_target uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  actor uuid := auth.uid();
  source public.hpoe_collaboration;
  target public.hpoe_collaboration;
  transfer_id uuid;
BEGIN
  PERFORM 1 FROM public.hpoe_collaboration
  WHERE id IN (p_source, p_target) AND actor IN (initiator, invitee)
  ORDER BY id FOR UPDATE;
  SELECT * INTO source FROM public.hpoe_collaboration
  WHERE id = p_source AND actor IN (initiator, invitee);
  SELECT * INTO target FROM public.hpoe_collaboration
  WHERE id = p_target AND actor IN (initiator, invitee);

  IF source.id IS NULL OR target.id IS NULL
    OR NOT public.hpoe_outcome_transfer_eligible(source, target)
    OR NOT EXISTS (SELECT FROM public.hpoe_reusable_outcome
      WHERE collaboration_id = source.id AND proposal_id = p_proposal AND confirmed) THEN
    RAISE EXCEPTION 'Outcome transfer unavailable' USING ERRCODE = '42501';
  END IF;

  -- Expired consent never carries forward. A fresh proposal has a fresh ID.
  DELETE FROM public.hpoe_outcome_transfer
  WHERE source_collaboration = source.id AND target_collaboration = target.id
    AND expires_at <= statement_timestamp();
  INSERT INTO public.hpoe_outcome_transfer(source_collaboration, source_proposal, target_collaboration, proposer)
  VALUES (source.id, p_proposal, target.id, actor)
  RETURNING id INTO transfer_id;
  RETURN transfer_id;
END;
$$;

CREATE FUNCTION public.hpoe_change_outcome_transfer(p_transfer uuid, p_action text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  actor uuid := auth.uid();
  transfer public.hpoe_outcome_transfer;
  source public.hpoe_collaboration;
  target public.hpoe_collaboration;
BEGIN
  SELECT t.* INTO transfer FROM public.hpoe_outcome_transfer AS t
  JOIN public.hpoe_collaboration AS s ON s.id = t.source_collaboration
  JOIN public.hpoe_collaboration AS d ON d.id = t.target_collaboration
  WHERE t.id = p_transfer
    AND (actor IN (s.initiator, s.invitee) OR (t.source_confirmed AND actor IN (d.initiator, d.invitee)));
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Outcome transfer unavailable' USING ERRCODE = '42501';
  END IF;

  PERFORM 1 FROM public.hpoe_collaboration
  WHERE id IN (transfer.source_collaboration, transfer.target_collaboration)
  ORDER BY id FOR UPDATE;
  SELECT * INTO transfer FROM public.hpoe_outcome_transfer WHERE id = p_transfer FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Outcome transfer unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO source FROM public.hpoe_collaboration WHERE id = transfer.source_collaboration;
  SELECT * INTO target FROM public.hpoe_collaboration WHERE id = transfer.target_collaboration;

  IF p_action = 'withdraw' THEN
    DELETE FROM public.hpoe_outcome_transfer WHERE id = p_transfer;
    RETURN;
  END IF;
  IF transfer.expires_at <= statement_timestamp()
    OR NOT public.hpoe_outcome_transfer_eligible(source, target) THEN
    RAISE EXCEPTION 'Outcome transfer unavailable' USING ERRCODE = '42501';
  END IF;

  IF p_action = 'confirm' AND actor IN (source.initiator, source.invitee) AND actor <> transfer.proposer THEN
    UPDATE public.hpoe_outcome_transfer SET source_confirmed = true WHERE id = p_transfer;
  ELSIF p_action = 'report_reuse' AND transfer.source_confirmed AND actor IN (target.initiator, target.invitee)
    AND target.initiator_confirmed AND target.invitee_confirmed THEN
    UPDATE public.hpoe_outcome_transfer SET
      target_initiator_reuse = target_initiator_reuse OR actor = target.initiator,
      target_invitee_reuse = target_invitee_reuse OR actor = target.invitee
    WHERE id = p_transfer;
  ELSE
    RAISE EXCEPTION 'Outcome transfer unavailable' USING ERRCODE = '42501';
  END IF;
END;
$$;

CREATE FUNCTION public.hpoe_my_outcome_transfers(p_collaboration uuid)
RETURNS TABLE (transfer_id uuid, direction text, target_scope uuid, target_recipe text, target_created_at timestamptz,
  outcome_kind text, description text, own_proposal boolean, source_confirmed boolean,
  own_reuse boolean, joint_reuse boolean, expires_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT t.id, CASE WHEN s.id = p_collaboration THEN 'outgoing' ELSE 'incoming' END,
    d.id, d.recipe, d.created_at, o.kind, o.description, t.proposer = auth.uid(), t.source_confirmed,
    CASE WHEN d.initiator = auth.uid() THEN t.target_initiator_reuse
         WHEN d.invitee = auth.uid() THEN t.target_invitee_reuse ELSE false END,
    t.target_initiator_reuse AND t.target_invitee_reuse, t.expires_at
  FROM public.hpoe_outcome_transfer AS t
  JOIN public.hpoe_reusable_outcome AS o
    ON o.collaboration_id = t.source_collaboration AND o.proposal_id = t.source_proposal
  JOIN public.hpoe_collaboration AS s ON s.id = t.source_collaboration
  JOIN public.hpoe_collaboration AS d ON d.id = t.target_collaboration
  WHERE (s.id = p_collaboration AND auth.uid() IN (s.initiator, s.invitee))
    OR (d.id = p_collaboration AND auth.uid() IN (d.initiator, d.invitee)
      AND t.source_confirmed AND o.confirmed AND t.expires_at > statement_timestamp()
      AND public.hpoe_outcome_transfer_eligible(s, d))
  ORDER BY t.expires_at DESC, t.id
  LIMIT 50;
$$;

REVOKE ALL ON FUNCTION public.hpoe_propose_outcome_transfer(uuid, uuid, uuid),
  public.hpoe_change_outcome_transfer(uuid, text), public.hpoe_my_outcome_transfers(uuid),
  public.hpoe_outcome_transfer_targets(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hpoe_propose_outcome_transfer(uuid, uuid, uuid),
  public.hpoe_change_outcome_transfer(uuid, text), public.hpoe_my_outcome_transfers(uuid),
  public.hpoe_outcome_transfer_targets(uuid)
  TO authenticated;

COMMIT;
