// Privacy-safe instrumentation for the goal -> capability -> outcome loop.
// Deliberately records no goals, names, notes, costs, or member content.
(function () {
  'use strict';
  if (window.CapabilityJourney) return;

  // Journey step -> product_events.event_type (fixed taxonomy enforced by
  // product_events_event_type_check; see
  // supabase/sql/migrations/20261129c_capability_journey_event_types.sql).
  const EVENT_TYPES = Object.freeze({
    goal_entered: 'capability_goal_entered',
    capability_viewed: 'capability_viewed',
    capability_selected: 'capability_selected',
    capability_saved: 'capability_saved',
    tasks_imported: 'capability_tasks_imported',
    outcome_recorded: 'capability_outcome_recorded',
  });
  const ALLOWED = new Set(Object.keys(EVENT_TYPES));

  function emit(name, metadata = {}) {
    if (!ALLOWED.has(name)) return false;
    const detail = { name, ...metadata, recordedAt: Date.now() };
    // The DOM event is useful for deterministic tests and in-page listeners.
    window.dispatchEvent(new CustomEvent('innovation-engine:capability-journey', { detail }));
    // Persist through the existing first-party telemetry (product_events).
    // Only the event type is stored: no metadata, entity or member content.
    // Telemetry.logEvent is a no-op when nobody is signed in and never throws.
    // Views can rerender, so they are recorded once per surface per page load.
    try {
      const options = name === 'capability_viewed'
        ? { dedupeKey: `surface:${typeof metadata.surface === 'string' ? metadata.surface : 'unknown'}` }
        : {};
      window.Telemetry?.logEvent?.(EVENT_TYPES[name], options);
    } catch (_) { /* telemetry must not block work */ }
    return true;
  }

  window.CapabilityJourney = Object.freeze({ emit, allowed: ALLOWED, eventTypes: EVENT_TYPES });
})();
