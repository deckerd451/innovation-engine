BEGIN;

-- Operational input only. Nothing in this table enrolls a member in research.
CREATE TABLE public.hpoe_discovery_input (
  collaboration_id uuid PRIMARY KEY REFERENCES public.hpoe_collaboration(id) ON DELETE CASCADE,
  author uuid NOT NULL REFERENCES public.hpoe_opt_in(user_id) ON DELETE CASCADE,
  revision uuid NOT NULL DEFAULT gen_random_uuid(),
  input jsonb NOT NULL CHECK (jsonb_typeof(input) = 'object' AND octet_length(input::text) <= 16000),
  published_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  approved_at timestamptz,
  expires_at timestamptz NOT NULL,
  CHECK (expires_at > published_at AND expires_at <= published_at + interval '30 days')
);

ALTER TABLE public.hpoe_discovery_input ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hpoe_discovery_input FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.hpoe_valid_discovery_terms(p_value jsonb, p_limit integer)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
BEGIN
  IF jsonb_typeof(p_value) IS DISTINCT FROM 'array' THEN RETURN false; END IF;
  RETURN jsonb_array_length(p_value) <= p_limit AND NOT EXISTS (
    SELECT FROM jsonb_array_elements(p_value) AS element(value)
    WHERE jsonb_typeof(value) <> 'string' OR char_length(btrim(value #>> '{}')) NOT BETWEEN 1 AND 100
  );
END;
$$;

CREATE FUNCTION public.hpoe_valid_discovery_input(p_input jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE step jsonb; limits jsonb;
BEGIN
  IF jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR octet_length(p_input::text) > 16000 THEN RETURN false; END IF;
  IF p_input - ARRAY['aspiration','outputs','capabilities','resources','availableResources','outcomeResources','steps','constraints'] <> '{}'::jsonb
    OR jsonb_typeof(p_input->'aspiration') IS DISTINCT FROM 'string'
    OR char_length(btrim(p_input->>'aspiration')) NOT BETWEEN 1 AND 180
    OR NOT public.hpoe_valid_discovery_terms(p_input->'outputs', 4)
    OR NOT public.hpoe_valid_discovery_terms(p_input->'capabilities', 12)
    OR NOT public.hpoe_valid_discovery_terms(p_input->'resources', 12)
    OR NOT public.hpoe_valid_discovery_terms(p_input->'availableResources', 12)
    OR jsonb_typeof(p_input->'steps') IS DISTINCT FROM 'array' THEN RETURN false; END IF;
  IF jsonb_array_length(p_input->'steps') > 24 OR jsonb_array_length(p_input->'outputs') = 0 THEN RETURN false; END IF;

  IF p_input ? 'outcomeResources' THEN
    IF jsonb_typeof(p_input->'outcomeResources') IS DISTINCT FROM 'array' THEN RETURN false; END IF;
    IF jsonb_array_length(p_input->'outcomeResources') > 12 THEN RETURN false; END IF;
    FOR step IN SELECT value FROM jsonb_array_elements(p_input->'outcomeResources') LOOP
      IF jsonb_typeof(step) IS DISTINCT FROM 'object'
        OR step - ARRAY['kind','transferId'] <> '{}'::jsonb
        OR jsonb_typeof(step->'kind') IS DISTINCT FROM 'string'
        OR char_length(btrim(step->>'kind')) NOT BETWEEN 1 AND 100
        OR jsonb_typeof(step->'transferId') IS DISTINCT FROM 'string'
        OR EXISTS (SELECT FROM jsonb_array_elements_text(p_input->'availableResources') AS declared(kind)
          WHERE lower(btrim(declared.kind)) = lower(btrim(step->>'kind')))
        OR step->>'transferId' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN RETURN false; END IF;
    END LOOP;
  END IF;

  limits := p_input->'constraints';
  IF jsonb_typeof(limits) IS DISTINCT FROM 'object'
    OR limits - ARRAY['maxMinutes','maxCost','maxParticipants'] <> '{}'::jsonb THEN RETURN false; END IF;
  IF EXISTS (SELECT FROM jsonb_each(limits) AS item(key, value)
    WHERE CASE WHEN jsonb_typeof(value) <> 'number' THEN true
      WHEN key = 'maxParticipants' THEN (value::text)::numeric NOT IN (1,2,3,4)
      ELSE (value::text)::numeric NOT BETWEEN 0 AND 1000000 END) THEN RETURN false; END IF;

  FOR step IN SELECT value FROM jsonb_array_elements(p_input->'steps') LOOP
    IF jsonb_typeof(step) IS DISTINCT FROM 'object'
      OR step - ARRAY['action','produces','requires','capabilities','minutes','cost'] <> '{}'::jsonb
      OR jsonb_typeof(step->'action') IS DISTINCT FROM 'string'
      OR char_length(btrim(step->>'action')) NOT BETWEEN 1 AND 180
      OR jsonb_typeof(step->'produces') IS DISTINCT FROM 'string'
      OR char_length(btrim(step->>'produces')) NOT BETWEEN 1 AND 100
      OR NOT public.hpoe_valid_discovery_terms(step->'requires', 12)
      OR NOT public.hpoe_valid_discovery_terms(step->'capabilities', 12) THEN RETURN false; END IF;
    IF jsonb_array_length(step->'capabilities') = 0 OR EXISTS (
      SELECT FROM jsonb_each(step) AS item(key, value)
      WHERE key IN ('minutes','cost') AND CASE WHEN jsonb_typeof(value) <> 'number'
        THEN true ELSE (value::text)::numeric NOT BETWEEN 0 AND 1000000 END
    ) THEN RETURN false; END IF;
  END LOOP;
  RETURN true;
END;
$$;

CREATE FUNCTION public.hpoe_change_discovery_input(
  p_collaboration uuid, p_action text, p_input jsonb DEFAULT NULL,
  p_revision uuid DEFAULT NULL, p_expires timestamptz DEFAULT NULL
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := auth.uid(); pair public.hpoe_collaboration; changed uuid;
BEGIN
  SELECT * INTO pair FROM public.hpoe_collaboration
  WHERE id = p_collaboration AND actor IN (initiator, invitee)
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Discovery input unavailable' USING ERRCODE = '42501'; END IF;

  IF p_action = 'withdraw' THEN
    DELETE FROM public.hpoe_discovery_input WHERE collaboration_id = p_collaboration AND revision = p_revision
    RETURNING revision INTO changed;
  ELSIF pair.phase NOT IN ('accepted', 'started')
    OR NOT EXISTS (SELECT FROM public.hpoe_audience WHERE user_id = pair.initiator)
    OR NOT EXISTS (SELECT FROM public.hpoe_audience WHERE user_id = pair.invitee) THEN
    RAISE EXCEPTION 'Discovery input unavailable' USING ERRCODE = '42501';
  ELSIF p_action = 'publish' AND public.hpoe_valid_discovery_input(p_input) THEN
    IF EXISTS (
      SELECT FROM jsonb_array_elements(COALESCE(p_input->'outcomeResources','[]'::jsonb)) AS item(value)
      WHERE NOT EXISTS (SELECT FROM public.hpoe_my_outcome_transfers(p_collaboration) t
        WHERE t.transfer_id = (item.value->>'transferId')::uuid
          AND t.direction = 'incoming' AND t.source_confirmed)
    ) THEN RAISE EXCEPTION 'Discovery input references unavailable evidence' USING ERRCODE = '42501'; END IF;
    IF p_revision IS NULL THEN
      INSERT INTO public.hpoe_discovery_input AS existing (collaboration_id, author, input, expires_at)
      VALUES (p_collaboration, actor, p_input, p_expires)
      ON CONFLICT (collaboration_id) DO UPDATE SET author = EXCLUDED.author, input = EXCLUDED.input,
        revision = EXCLUDED.revision, published_at = EXCLUDED.published_at, expires_at = EXCLUDED.expires_at,
        approved_at = NULL WHERE existing.expires_at <= statement_timestamp()
      RETURNING revision INTO changed;
    ELSE
      UPDATE public.hpoe_discovery_input SET input = p_input, revision = gen_random_uuid(),
        published_at = statement_timestamp(), expires_at = p_expires, approved_at = NULL
      WHERE collaboration_id = p_collaboration AND revision = p_revision AND author = actor
        AND expires_at > statement_timestamp()
      RETURNING revision INTO changed;
    END IF;
  ELSIF p_action = 'approve' THEN
    UPDATE public.hpoe_discovery_input SET approved_at = statement_timestamp()
    WHERE collaboration_id = p_collaboration AND revision = p_revision AND author <> actor
      AND expires_at > statement_timestamp() AND approved_at IS NULL
    RETURNING revision INTO changed;
  END IF;

  IF changed IS NULL THEN RAISE EXCEPTION 'Discovery input unavailable or changed' USING ERRCODE = '42501'; END IF;
  RETURN changed;
END;
$$;

CREATE FUNCTION public.hpoe_get_discovery_input(p_collaboration uuid)
RETURNS TABLE (scope_id uuid, revision uuid, input jsonb, own_input boolean, approved_at timestamptz, expires_at timestamptz, scoped_outcomes jsonb, participant_capabilities jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT c.id, d.revision, d.input - 'outcomeResources', d.author = auth.uid(), d.approved_at, d.expires_at,
    COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'kind', item.value->>'kind', 'transferId', t.transfer_id, 'outcomeKind', t.outcome_kind, 'expiresAt', t.expires_at))
      FROM jsonb_array_elements(COALESCE(d.input->'outcomeResources','[]'::jsonb)) item(value)
      JOIN public.hpoe_my_outcome_transfers(p_collaboration) t
        ON t.transfer_id = (item.value->>'transferId')::uuid
        AND t.direction = 'incoming' AND t.source_confirmed), '[]'::jsonb),
    COALESCE((SELECT jsonb_agg(jsonb_build_object('own', member.user_id = auth.uid(), 'skills', to_jsonb(member.skills)))
      FROM public.community member
      WHERE member.user_id IN (c.initiator, c.invitee)
        AND member.is_hidden IS NOT TRUE AND member.is_disabled IS NOT TRUE
        AND (member.user_id = auth.uid() OR EXISTS (
          SELECT FROM public.community viewer JOIN public.connections edge ON edge.status = 'accepted'
            AND ((edge.from_user_id = viewer.id AND edge.to_user_id = member.id)
              OR (edge.to_user_id = viewer.id AND edge.from_user_id = member.id))
          WHERE viewer.user_id = auth.uid() AND viewer.is_hidden IS NOT TRUE AND viewer.is_disabled IS NOT TRUE
        ))), '[]'::jsonb)
  FROM public.hpoe_discovery_input d
  JOIN public.hpoe_collaboration c ON c.id = d.collaboration_id
  WHERE c.id = p_collaboration AND c.phase IN ('accepted', 'started')
    AND auth.uid() IN (c.initiator, c.invitee) AND d.expires_at > statement_timestamp()
    AND EXISTS (SELECT FROM public.hpoe_audience WHERE user_id = c.initiator)
    AND EXISTS (SELECT FROM public.hpoe_audience WHERE user_id = c.invitee)
  UNION ALL
  -- Preserve targeted withdrawal without exposing expired or revoked content.
  SELECT c.id, d.revision, NULL::jsonb, false, NULL::timestamptz, NULL::timestamptz,
    '[]'::jsonb, '[]'::jsonb
  FROM public.hpoe_discovery_input d
  JOIN public.hpoe_collaboration c ON c.id = d.collaboration_id
  WHERE c.id = p_collaboration AND auth.uid() IN (c.initiator, c.invitee)
    AND (c.phase NOT IN ('accepted', 'started') OR d.expires_at <= statement_timestamp()
      OR NOT EXISTS (SELECT FROM public.hpoe_audience WHERE user_id = c.initiator)
      OR NOT EXISTS (SELECT FROM public.hpoe_audience WHERE user_id = c.invitee));
$$;

REVOKE ALL ON FUNCTION public.hpoe_valid_discovery_terms(jsonb,integer), public.hpoe_valid_discovery_input(jsonb),
  public.hpoe_change_discovery_input(uuid,text,jsonb,uuid,timestamptz), public.hpoe_get_discovery_input(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hpoe_change_discovery_input(uuid,text,jsonb,uuid,timestamptz),
  public.hpoe_get_discovery_input(uuid) TO authenticated;

COMMIT;
