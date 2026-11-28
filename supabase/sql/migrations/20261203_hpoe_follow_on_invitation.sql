BEGIN;

CREATE FUNCTION public.hpoe_invite_follow_on(p_source uuid, p_proposal uuid, p_profile_id uuid, p_recipe text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  actor uuid := auth.uid();
  source public.hpoe_collaboration;
  target_id uuid;
BEGIN
  SELECT * INTO source FROM public.hpoe_collaboration
  WHERE id = p_source AND actor IN (initiator, invitee)
  FOR UPDATE;
  IF NOT FOUND OR NOT source.initiator_confirmed OR NOT source.invitee_confirmed
     OR NOT EXISTS (SELECT FROM public.hpoe_audience WHERE user_id = source.initiator)
     OR NOT EXISTS (SELECT FROM public.hpoe_audience WHERE user_id = source.invitee)
     OR NOT EXISTS (SELECT FROM public.hpoe_reusable_outcome
       WHERE collaboration_id = p_source AND proposal_id = p_proposal AND confirmed)
     OR p_recipe IS NULL OR p_recipe NOT IN ('garden', 'workshop', 'resource-guide')
     OR p_recipe = source.recipe
     OR EXISTS (SELECT FROM public.community p WHERE p.id = p_profile_id
       AND p.user_id IN (source.initiator, source.invitee)) THEN
    RAISE EXCEPTION 'Follow-on collaboration unavailable' USING ERRCODE = '42501';
  END IF;

  -- Reuse the existing authorization, relationship and invitation constraints.
  -- Invitation data contains the selected objective only, never source evidence.
  target_id := public.hpoe_invite(actor, p_profile_id, p_recipe);
  INSERT INTO public.hpoe_outcome_transfer (source_collaboration, source_proposal, target_collaboration, proposer)
  VALUES (p_source, p_proposal, target_id, actor);
  RETURN target_id;
END;
$$;

REVOKE ALL ON FUNCTION public.hpoe_invite_follow_on(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hpoe_invite_follow_on(uuid, uuid, uuid, text) TO authenticated;
COMMIT;
