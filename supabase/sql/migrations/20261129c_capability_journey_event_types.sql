-- ============================================================
-- Innovation Engine: record Capability Journey steps in product_events
-- Project: mqbsjlgnsirqsmfnreqd
--
-- assets/js/capability-journey.js has always emitted goal -> capability ->
-- outcome steps, but only to window.trackEvent, which no loaded page
-- defines, so nothing was stored. The client now forwards each step through
-- the existing first-party telemetry (assets/js/telemetry.js ->
-- product_events). This file only adds six values to the existing
-- event_type allow-list; no table, column, policy or function changes.
--
-- What is stored per step: event_type, the signed-in user's id, community id
-- and session id (exactly as for existing events). No goal text, names,
-- notes, outcome detail, entity or surface. Signed-out visitors are never
-- recorded (telemetry.js and the existing "insert own events" policy).
--
-- Apply before deploying the client change; until then the client's inserts
-- are refused by the constraint and silently dropped (telemetry never
-- throws), so the order is safe either way.
-- Idempotent. Rollback:
--   supabase/sql/rollback/20261129c_capability_journey_event_types_rollback.sql
-- Test: scripts/tests/capability-journey-events-db.sql (in run-db-tests.sh)
-- ============================================================

begin;

do $guard$ begin
  if to_regclass('public.community') is null or to_regclass('public.event_attendees') is not null then
    raise exception 'WRONG PROJECT: this file is for BUILDSPACE (mqbsjlgnsirqsmfnreqd). Nothing was changed.';
  end if;
  if to_regclass('public.product_events') is null then
    raise exception 'public.product_events not found. Nothing was changed.';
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
  'capability_outcome_recorded'
));

commit;
