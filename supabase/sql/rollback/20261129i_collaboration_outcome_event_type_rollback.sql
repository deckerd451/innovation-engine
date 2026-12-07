-- Rollback for 20261129i_collaboration_outcome_event_type.sql.
-- Restores the 13-value allow-list live on 2026-11-29 and removes the
-- no-pointer check. collaboration_outcome_recorded rows already recorded are
-- kept (append-only telemetry facts): the allow-list is then restored NOT
-- VALID, so it refuses new ones without rewriting or deleting existing ones.
-- When there are none, it is validated and the catalog is exactly as it was
-- live on 2026-11-29. To also
-- remove them, an operator can run, separately and deliberately:
--   delete from public.product_events where event_type = 'collaboration_outcome_recorded';
--   alter table public.product_events validate constraint product_events_event_type_check;
begin;
alter table public.product_events drop constraint if exists product_events_collaboration_outcome_no_entity;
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
)) not valid;
-- With no such rows, validate it: the catalog is then exactly as before.
do $validate$ begin
  if not exists (select 1 from public.product_events where event_type = 'collaboration_outcome_recorded') then
    alter table public.product_events validate constraint product_events_event_type_check;
  end if;
end $validate$;
commit;
