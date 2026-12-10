-- "Did meeting at <event> lead to this collaboration?" (2026-12-10).
--
-- The honest link between ambient networking and an outcome is both people
-- saying so. After both members of an HPOE collaboration confirm their first
-- action, each is asked once, privately, if they met at a Nearify event
-- before the collaboration began. An answer is the member's own report about
-- their own collaboration; it is never shown to the other person and never
-- used to rank anyone.
--
-- When the question is asked (all must hold, checked on the server):
--   - the caller is a participant, both are in the HPOE audience, the
--     collaboration is started and both confirmed the first action;
--   - the two members have an encounter (interaction_edges) recorded before
--     the collaboration was created, at an identified event, not blocked;
--   - both members have Nearify authorized and share their Nearify activity
--     (the same choice People you met uses for the member's own encounters).
--
-- New: table hpoe_meeting_origin (one answer per member per collaboration,
-- cascades with the collaboration; no direct access), hpoe_meeting_origin()
-- (the caller's open questions and own answers) and
-- hpoe_answer_meeting_origin() (record or change the caller's answer).
-- Nothing existing is changed.
--
-- Rollback: supabase/sql/rollback/20261210c_hpoe_meeting_origin_rollback.sql
-- (drops the functions and the table, with its answers).

BEGIN;

DO $guard$
BEGIN
  IF to_regclass('public.hpoe_collaboration') IS NULL OR to_regclass('public.hpoe_audience') IS NULL
     OR to_regclass('public.interaction_edges') IS NULL OR to_regclass('public.community_experience_authorizations') IS NULL THEN
    RAISE EXCEPTION 'HPOE or Nearify tables are missing; not applying';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
                 AND table_name = 'community_experience_authorizations' AND column_name = 'share_presence') THEN
    RAISE EXCEPTION 'Nearify permissions (20261207d) are not applied; not applying';
  END IF;
END $guard$;

CREATE TABLE IF NOT EXISTS public.hpoe_meeting_origin (
  collaboration_id uuid NOT NULL REFERENCES public.hpoe_collaboration(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  led_to boolean NOT NULL,
  answered_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (collaboration_id, user_id)
);
ALTER TABLE public.hpoe_meeting_origin ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hpoe_meeting_origin FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.hpoe_meeting_origin(p_actor uuid)
RETURNS TABLE (collaboration_id uuid, event_name text, own_answer boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT c.id,
         coalesce(nullif(btrim(met.event_name), ''), 'a Nearify event'),
         answer.led_to
  FROM public.hpoe_collaboration AS c
  JOIN public.community AS ci ON ci.user_id = c.initiator
  JOIN public.community AS cv ON cv.user_id = c.invitee
  CROSS JOIN LATERAL (
    SELECT e.meta->>'event_name' AS event_name
    FROM public.interaction_edges AS e
    WHERE least(e.from_user_id, e.to_user_id) = least(ci.id, cv.id)
      AND greatest(e.from_user_id, e.to_user_id) = greatest(ci.id, cv.id)
      AND e.meta->>'event_id' IS NOT NULL
      AND e.status <> 'blocked'
      AND e.created_at < c.created_at
    ORDER BY e.created_at DESC
    LIMIT 1
  ) AS met
  LEFT JOIN public.hpoe_meeting_origin AS answer
    ON answer.collaboration_id = c.id AND answer.user_id = p_actor
  WHERE p_actor = auth.uid()
    AND p_actor IN (c.initiator, c.invitee)
    AND c.phase = 'started' AND c.initiator_confirmed AND c.invitee_confirmed
    AND EXISTS (SELECT FROM public.hpoe_audience WHERE user_id = c.initiator)
    AND EXISTS (SELECT FROM public.hpoe_audience WHERE user_id = c.invitee)
    AND (SELECT count(*) FROM public.community_experience_authorizations AS a
         WHERE a.community_id IN (ci.id, cv.id) AND a.experience = 'nearify'
           AND a.status = 'authorized' AND a.share_presence) = 2
  ORDER BY c.created_at DESC
  LIMIT 50;
$$;

CREATE OR REPLACE FUNCTION public.hpoe_answer_meeting_origin(p_actor uuid, p_id uuid, p_led_to boolean)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF p_actor IS NULL OR p_actor IS DISTINCT FROM auth.uid() OR p_led_to IS NULL THEN
    RETURN false;
  END IF;
  -- Only a question the caller is being asked: same rules as the list.
  IF NOT EXISTS (SELECT FROM public.hpoe_meeting_origin(p_actor) AS q WHERE q.collaboration_id = p_id) THEN
    RETURN false;
  END IF;
  INSERT INTO public.hpoe_meeting_origin (collaboration_id, user_id, led_to)
  VALUES (p_id, p_actor, p_led_to)
  ON CONFLICT (collaboration_id, user_id) DO UPDATE SET led_to = EXCLUDED.led_to, answered_at = now();
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.hpoe_meeting_origin(uuid), public.hpoe_answer_meeting_origin(uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hpoe_meeting_origin(uuid), public.hpoe_answer_meeting_origin(uuid, uuid, boolean) TO authenticated;

COMMIT;
