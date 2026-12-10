-- Nearify event outcomes: what each event's meetings led to within 30 days.
-- Admin/SQL-editor report only; no grants, no client-facing RPC, no UI.
-- Read-only and aggregate-only: event name and date, then counts. Never
-- names, emails, profile ids or event ids.
--
-- Per event (an event is a Nearify event id seen in RSVPs or encounters):
--   said_going            distinct members whose RSVP ('joined') is still
--                         held. An RSVP is a commitment, not attendance: the
--                         data keeps no record of who actually checked in
--                         (is_live is only the current state). Disconnecting
--                         Nearify deletes a member's rows, so this only falls.
--   members_who_met       distinct members in at least one encounter there
--                         (QR or Nearify evidence: in-person, both shown)
--   people_met            distinct pairs with an encounter at the event
--   already_connected     of those pairs, connected or asked before meeting
--   new_requests          pairs with a connection request made 0-30 days
--                         after meeting (no earlier request either way)
--   new_connections       of those, now accepted
--   collaborations_invited
--                         pairs with an HPOE collaboration invitation sent
--                         0-30 days after meeting
--   collaborations_confirmed
--                         of those, both confirmed the joint action within
--                         the 30 days (hpoe_collaboration.jointly_confirmed_at,
--                         from 20261205 on)
--   collaborations_confirmed_time_unknown
--                         of those, both confirmed, but the row has no
--                         confirmation time, so it cannot be placed in the
--                         window; never counted as within it
--   collaborations_both_say_meeting_led
--                         of the collaborations invited 0-30 days after
--                         meeting, those where both people answered yes to
--                         "Did meeting at <event> lead to this?" (20261210c),
--                         about this event (each answer stores its event).
--                         The only count here that speaks to cause, and it is
--                         the pair's own report.
--   window_complete       true once 30 days have passed since the event
--
-- What it is not: a request or a collaboration after meeting is a sequence,
-- not proof the meeting caused it; that needs both people to say so
-- (collaborations_both_say_meeting_led). Needs 20261210c applied. Counts
-- of people_met depend on both members' Nearify choices at the time.
-- Events where fewer than MIN_COHORT members met anyone show no counts.
WITH params AS (
  SELECT 5 AS min_cohort, interval '30 days' AS follow_window
), presence AS (
  SELECT nearify_event_id AS event_id,
         max(event_name) AS event_name,
         min(coalesce(event_starts_at, created_at)) AS event_at,
         count(DISTINCT community_id) FILTER (WHERE status = 'joined') AS said_going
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
    c.collaboration_invited, c.collaboration_confirmed, c.collaboration_confirmed_time_unknown, c.both_say_meeting_led
  FROM met m
  -- HPOE identifies members by account id. jointly_confirmed_at is read
  -- through to_jsonb so the report runs before and after 20261205.
  CROSS JOIN LATERAL (
    SELECT bool_or(true) IS TRUE AS collaboration_invited,
           bool_or(x.confirmed_at IS NOT NULL AND x.confirmed_at >= m.met_at AND x.confirmed_at < m.met_at + p.follow_window) IS TRUE AS collaboration_confirmed,
           bool_or(x.both_confirmed AND x.confirmed_at IS NULL) IS TRUE AS collaboration_confirmed_time_unknown,
           bool_or((SELECT count(*) FROM public.hpoe_meeting_origin o WHERE o.collaboration_id = h.id AND o.led_to AND o.event_id = m.event_id) = 2) IS TRUE AS both_say_meeting_led
    FROM params p, public.community ca, public.community cb,
         public.hpoe_collaboration h,
         LATERAL (SELECT (to_jsonb(h)->>'jointly_confirmed_at')::timestamptz AS confirmed_at,
                         (h.phase = 'started' AND h.initiator_confirmed AND h.invitee_confirmed) AS both_confirmed) x
    WHERE ca.id = m.a AND cb.id = m.b
      AND ((h.initiator = ca.user_id AND h.invitee = cb.user_id) OR (h.initiator = cb.user_id AND h.invitee = ca.user_id))
      AND h.created_at >= m.met_at AND h.created_at < m.met_at + p.follow_window
  ) c
), events AS (
  SELECT coalesce(p.event_id, m.event_id) AS event_id,
         coalesce(p.event_name, max(m.event_name), 'Unnamed event') AS event_name,
         coalesce(p.event_at, min(m.met_at)) AS event_at,
         coalesce(p.said_going, 0) AS said_going
  FROM presence p
  FULL JOIN met m ON m.event_id = p.event_id
  GROUP BY coalesce(p.event_id, m.event_id), p.event_name, p.event_at, p.said_going
), per_event AS (
  SELECT e.event_name, e.event_at, e.said_going,
    (SELECT count(*) FROM (SELECT a FROM met WHERE met.event_id = e.event_id UNION SELECT b FROM met WHERE met.event_id = e.event_id) who) AS members_who_met,
    count(o.*) AS people_met,
    count(*) FILTER (WHERE o.already_connected) AS already_connected,
    count(*) FILTER (WHERE o.new_request AND NOT o.already_connected) AS new_requests,
    count(*) FILTER (WHERE o.new_connection AND NOT o.already_connected) AS new_connections,
    count(*) FILTER (WHERE o.collaboration_invited) AS collaborations_invited,
    count(*) FILTER (WHERE o.collaboration_confirmed) AS collaborations_confirmed,
    count(*) FILTER (WHERE o.collaboration_confirmed_time_unknown) AS collaborations_confirmed_time_unknown,
    count(*) FILTER (WHERE o.both_say_meeting_led) AS collaborations_both_say_meeting_led
  FROM events e
  LEFT JOIN pair_outcomes o ON o.event_id = e.event_id
  GROUP BY e.event_id, e.event_name, e.event_at, e.said_going
)
SELECT jsonb_build_object(
  'measured_at', now(),
  'measurement_kind', 'event_follow_through',
  'follow_window_days', 30,
  'min_cohort', (SELECT min_cohort FROM params),
  'events', coalesce((
    SELECT jsonb_agg(
      CASE WHEN pe.members_who_met >= (SELECT min_cohort FROM params) THEN
        jsonb_build_object(
          'event', pe.event_name,
          'date', to_char(pe.event_at, 'YYYY-MM-DD'),
          'window_complete', pe.event_at + (SELECT follow_window FROM params) <= now(),
          'said_going', pe.said_going,
          'members_who_met', pe.members_who_met,
          'people_met', pe.people_met,
          'already_connected', pe.already_connected,
          'new_requests', pe.new_requests,
          'new_connections', pe.new_connections,
          'collaborations_invited', pe.collaborations_invited,
          'collaborations_confirmed', pe.collaborations_confirmed,
          'collaborations_confirmed_time_unknown', pe.collaborations_confirmed_time_unknown,
          'collaborations_both_say_meeting_led', pe.collaborations_both_say_meeting_led)
      ELSE
        jsonb_build_object(
          'event', pe.event_name,
          'date', to_char(pe.event_at, 'YYYY-MM-DD'),
          'suppressed', 'fewer than ' || (SELECT min_cohort FROM params) || ' members met anyone')
      END
      ORDER BY pe.event_at DESC NULLS LAST)
    FROM per_event pe), '[]'::jsonb)
) AS nearify_event_outcomes;
