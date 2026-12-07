-- ============================================================
-- Innovation Engine: record that a collaboration outcome was recorded
-- Project: mqbsjlgnsirqsmfnreqd
--
-- assets/js/collaboration-concierge.js logs collaboration_outcome_recorded
-- after a member records how a collaboration went (connections.
-- context_outcome). The value was never in the product_events allow-list,
-- so every such event was refused and silently dropped. This file:
--   1. adds collaboration_outcome_recorded as the 14th allowed event type;
--   2. requires that event to carry no entity pointer. product_events'
--      insert rule checks only that the row is the member's own
--      (user_id = auth.uid()); entity_id has no foreign key, so a member
--      could store any id there, including another member's connection.
--      The event therefore records only that an outcome was recorded.
-- What is stored: event_type, the signed-in user's id, community id and
-- session id (as for every event). Never the outcome value or its text, and
-- no connection, person or other entity.
-- No table, column, rule, grant or function changes.
--
-- Preconditions (else nothing changes): the right project; the allow-list is
-- exactly the 13 values live on 2026-11-29 (or the 14 of a re-run); no
-- other check constraints; no existing collaboration_outcome_recorded row
-- with a pointer.
--
-- Order with the client change (same PR): either order is safe. Until both
-- are live the event is refused and dropped, as it is today.
-- Apply by hand in the SQL Editor (see scripts/check-migrations.js).
-- Idempotent. Rollback:
--   supabase/sql/rollback/20261129i_collaboration_outcome_event_type_rollback.sql
-- Test: scripts/tests/collaboration-outcome-event-db.sql (in run-db-tests.sh)
-- ============================================================

begin;

do $guard$
declare
  v_13 constant text := 'capability_goal_entered,capability_outcome_recorded,capability_saved,capability_selected,capability_tasks_imported,capability_viewed,connection_accepted,connection_requested,message_sent,opportunity_viewed,person_viewed,reflection_viewed,session_started';
  v_types text;
  v_checks text;
begin
  if to_regclass('public.community') is null or to_regclass('public.event_attendees') is not null then
    raise exception 'WRONG PROJECT: this file is for BUILDSPACE (mqbsjlgnsirqsmfnreqd). Nothing was changed.';
  end if;
  if to_regclass('public.product_events') is null then
    raise exception 'public.product_events not found. Nothing was changed.';
  end if;
  select string_agg(conname, ',' order by conname) into v_checks
    from pg_constraint where conrelid = 'public.product_events'::regclass and contype = 'c';
  if v_checks not in ('product_events_event_type_check',
                      'product_events_collaboration_outcome_no_entity,product_events_event_type_check') then
    raise exception 'public.product_events check constraints differ from the reviewed ones (%). Nothing was changed.', v_checks;
  end if;
  select string_agg(m[1], ',' order by m[1]) into v_types
    from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') m
   where c.conrelid = 'public.product_events'::regclass and c.conname = 'product_events_event_type_check';
  if v_types not in (v_13, 'capability_goal_entered,capability_outcome_recorded,capability_saved,capability_selected,capability_tasks_imported,capability_viewed,collaboration_outcome_recorded,connection_accepted,connection_requested,message_sent,opportunity_viewed,person_viewed,reflection_viewed,session_started') then
    raise exception 'product_events_event_type_check differs from the reviewed allow-list (%). Nothing was changed.', v_types;
  end if;
  if exists (select 1 from public.product_events where event_type = 'collaboration_outcome_recorded'
               and (entity_type is not null or entity_id is not null)) then
    raise exception 'collaboration_outcome_recorded rows with a pointer exist. Nothing was changed.';
  end if;
end $guard$;

alter table public.product_events drop constraint if exists product_events_event_type_check;
alter table public.product_events add constraint product_events_event_type_check check (event_type in (
  'session_started',
  'person_viewed',
  'connection_requested',
  'connection_accepted',
  'opportunity_viewed',
  'message_sent',
  'reflection_viewed',
  'capability_goal_entered',
  'capability_viewed',
  'capability_selected',
  'capability_saved',
  'capability_tasks_imported',
  'capability_outcome_recorded',
  'collaboration_outcome_recorded'
));
alter table public.product_events drop constraint if exists product_events_collaboration_outcome_no_entity;
alter table public.product_events add constraint product_events_collaboration_outcome_no_entity check (
  event_type <> 'collaboration_outcome_recorded' or (entity_type is null and entity_id is null)
);

commit;
