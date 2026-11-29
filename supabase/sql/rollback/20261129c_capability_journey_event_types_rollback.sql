-- Rollback for 20261129c_capability_journey_event_types.sql.
-- Restores the original seven-value allow-list. Capability Journey rows
-- already recorded are kept (they are append-only telemetry facts); the
-- constraint is restored NOT VALID so it refuses new capability_* rows
-- without rewriting or deleting existing ones. To also remove them, an
-- operator can run, separately and deliberately:
--   delete from public.product_events where event_type like 'capability\_%';
--   alter table public.product_events validate constraint product_events_event_type_check;
begin;
alter table public.product_events drop constraint if exists product_events_event_type_check;
alter table public.product_events add constraint product_events_event_type_check check (event_type in (
  'session_started',
  'person_viewed',
  'connection_requested',
  'connection_accepted',
  'opportunity_viewed',
  'message_sent',
  'reflection_viewed'
)) not valid;
commit;
