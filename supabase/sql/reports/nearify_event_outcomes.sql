-- Nearify event outcomes: what each event's meetings led to within 30 days.
-- Admin/SQL-editor report only; no grants, no client-facing RPC, no UI.
-- Read-only and aggregate-only: event name and date, then counts. Never
-- names, emails, profile ids or event ids.
--
-- Per event (an event is a Nearify event id seen in check-ins or encounters):
--   checked_in_members    distinct members with a check-in row still held
--                         (disconnecting Nearify deletes a member's rows, so
--                         this can only fall over time)
--   people_met            distinct pairs with an encounter at the event
--   already_connected     of those pairs, connected or asked before meeting
--   new_requests          pairs with a connection request made 0-30 days
--                         after meeting (no earlier request either way)
--   new_connections       of those, now accepted
--   collaborations_confirmed
--                         pairs who started an HPOE collaboration 0-30 days
--                         after meeting and both confirmed the joint action
--   window_complete       true once 30 days have passed since the event
--
-- What it is not: a request or a collaboration after meeting is a sequence,
-- not proof the meeting caused it; that needs both people to say so. Counts
-- of people_met depend on both members' Nearify choices at the time.
-- Events with fewer than MIN_COHORT checked-in members show no counts.
WITH params AS (
  SELECT 5 AS min_cohort, interval '30 days' AS follow_window
), presence AS (
  SELECT nearify_event_id AS event_id,
         max(event_name) AS event_name,
         min(coalesce(event_starts_at, created_at)) AS event_at,
         count(DISTINCT community_id) AS checked_in_members
  FROM public.nearify_event_presence
  WHERE nearify_event_id IS NOT NULL
  GROUP BY nearify_event_id
), met AS (
  -- One row per pair per event, at their first encounter there.
  SELECT meta->>'event_id' AS event_id,
         least(from_user_id, to_user_id) AS a,
         greatest(from_user_id, to_user_id) AS b,
         min(created_at) AS met_at,
         max(meta->>'event_name') AS event_name
  FROM public.interaction_edges
  WHERE meta->>'event_id' IS NOT NULL AND from_user_id <> to_user_id
  GROUP BY 1, 2, 3
), pair_outcomes AS (
  SELECT m.event_id, m.a, m.b,
    EXISTS (SELECT 1 FROM public.connections k
            WHERE ((k.from_user_id = m.a AND k.to_user_id = m.b) OR (k.from_user_id = m.b AND k.to_user_id = m.a))
              AND k.created_at < m.met_at) AS already_connected,
    EXISTS (SELECT 1 FROM public.connections k, params p
            WHERE ((k.from_user_id = m.a AND k.to_user_id = m.b) OR (k.from_user_id = m.b AND k.to_user_id = m.a))
              AND k.created_at >= m.met_at AND k.created_at < m.met_at + p.follow_window) AS new_request,
    EXISTS (SELECT 1 FROM public.connections k, params p
            WHERE ((k.from_user_id = m.a AND k.to_user_id = m.b) OR (k.from_user_id = m.b AND k.to_user_id = m.a))
              AND k.created_at >= m.met_at AND k.created_at < m.met_at + p.follow_window
              AND k.status = 'accepted') AS new_connection,
    -- HPOE identifies members by account id.
    EXISTS (SELECT 1 FROM public.hpoe_collaboration h, params p,
                   public.community ca, public.community cb
            WHERE ca.id = m.a AND cb.id = m.b
              AND ((h.initiator = ca.user_id AND h.invitee = cb.user_id) OR (h.initiator = cb.user_id AND h.invitee = ca.user_id))
              AND h.created_at >= m.met_at AND h.created_at < m.met_at + p.follow_window
              AND h.phase = 'started' AND h.initiator_confirmed AND h.invitee_confirmed) AS collaboration_confirmed
  FROM met m
), events AS (
  SELECT coalesce(p.event_id, m.event_id) AS event_id,
         coalesce(p.event_name, max(m.event_name), 'Unnamed event') AS event_name,
         coalesce(p.event_at, min(m.met_at)) AS event_at,
         coalesce(p.checked_in_members, 0) AS checked_in_members
  FROM presence p
  FULL JOIN met m ON m.event_id = p.event_id
  GROUP BY coalesce(p.event_id, m.event_id), p.event_name, p.event_at, p.checked_in_members
), per_event AS (
  SELECT e.event_name, e.event_at, e.checked_in_members,
    count(o.*) AS people_met,
    count(*) FILTER (WHERE o.already_connected) AS already_connected,
    count(*) FILTER (WHERE o.new_request AND NOT o.already_connected) AS new_requests,
    count(*) FILTER (WHERE o.new_connection AND NOT o.already_connected) AS new_connections,
    count(*) FILTER (WHERE o.collaboration_confirmed) AS collaborations_confirmed
  FROM events e
  LEFT JOIN pair_outcomes o ON o.event_id = e.event_id
  GROUP BY e.event_id, e.event_name, e.event_at, e.checked_in_members
)
SELECT jsonb_build_object(
  'measured_at', now(),
  'measurement_kind', 'event_follow_through',
  'follow_window_days', 30,
  'min_cohort', (SELECT min_cohort FROM params),
  'events', coalesce((
    SELECT jsonb_agg(
      CASE WHEN pe.checked_in_members >= (SELECT min_cohort FROM params) THEN
        jsonb_build_object(
          'event', pe.event_name,
          'date', to_char(pe.event_at, 'YYYY-MM-DD'),
          'window_complete', pe.event_at + (SELECT follow_window FROM params) <= now(),
          'checked_in_members', pe.checked_in_members,
          'people_met', pe.people_met,
          'already_connected', pe.already_connected,
          'new_requests', pe.new_requests,
          'new_connections', pe.new_connections,
          'collaborations_confirmed', pe.collaborations_confirmed)
      ELSE
        jsonb_build_object(
          'event', pe.event_name,
          'date', to_char(pe.event_at, 'YYYY-MM-DD'),
          'suppressed', 'fewer than ' || (SELECT min_cohort FROM params) || ' checked-in members')
      END
      ORDER BY pe.event_at DESC NULLS LAST)
    FROM per_event pe), '[]'::jsonb)
) AS nearify_event_outcomes;
