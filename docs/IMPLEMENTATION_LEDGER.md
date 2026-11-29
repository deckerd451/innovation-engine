# Implementation ledger

Concise record of what has been verified and changed since the 2026-11-29 reconciliation report, so later work does not repeat it. "Live" means the production Supabase project `mqbsjlgnsirqsmfnreqd`, inspected read-only. Nothing below has been applied, merged or deployed unless it says so.

Main at the start: `888d762`.

## Pull requests

| PR | Change | Database change | Status |
| --- | --- | --- | --- |
| #424 | S1: `get_unread_notification_count(uuid)` made server-side only | Migration `20261129b` + rollback | Open; not applied |
| #425 | Capability Journey steps stored through `telemetry.js`; `capability_saved` allowed | Migration `20261129c` (adds 6 `product_events` types) + rollback | Open; not applied |
| #426 | I1: `award_xp` made server-side only; XP/level recorded as untrusted display data; `test-xp-not-evidence.js` | Migration `20261129d` + rollback | Open; not applied |
| #427 | Evidence adapter (`intelligence/evidence-adapter.js`) + Capability Memory in the Daily Brief | None | Open |
| #428 | Member's own needs and offers in the brief (stacked on #427) | None | Open |
| #429 | Completed project tasks; prompt to record finished attempts (stacked on #428) | None | Open |
| #430 | Member's own HPOE collaborations, pair-private (stacked on #429) | None | Open |
| #431 | Nearify presence read only while authorization is active (stacked on #430) | None | Open |

Stacked PRs (#428–#431) run full CI once retargeted to `main`; merge in order.

## Verified facts (live, 2026-11-29)

- **Notification bell** reads `notifications`/`messages` directly; it calls neither `get_unread_notification_count` nor `get_unread_count`.
- **XP**: members can set their own `community.xp`/`level` directly (column grants + `community_update_self`); `daily-engagement.js` relies on this. XP is display-only and read by no evidence or recommendation code.
- **`product_events`** allow-list had 7 types; `collaboration_outcome_recorded` (logged by `collaboration-concierge.js`) is not among them and is silently dropped. Not fixed.
- **Capability Memory**: package evidence is derived by the database (`tested` = 1+ finished attempt, `proven` = 2+ verified successes); only a *different* package author can verify. Members see only their own attempts and attempts on packages they authored. There is no verification screen for authors.
- **Community intents**: no member SELECT grant; only `get_my_community_intents()` (own rows). Authors choose "only me" or "authorized community experiences". Other members' intents are not used by the brief.
- **Project tasks**: team-only RLS; any non-pending team member can mark a task done; `completed_at` is set by the database; who marked it is not recorded.
- **HPOE**: all reads go through `hpoe_status`, `hpoe_my_collaborations` and `hpoe_my_reusable_outcomes`, which enforce audience, opt-in, accepted connection and hidden/disabled members. Client flags on: `HPOECollaborationPilot`, `HPOEReusableOutcomes`; off: `HPOEOutcomeTransfer`, `HPOESharedDiscovery`.
- **Nearify**: `nearify_event_presence` RLS returns own rows only; `get_nearify_event_recommendations` is not executable by members (F1); `interaction_edges` policies compare the wrong id (F2).
- **`activity_log`** is not trusted (see `docs/XP_UNTRUSTED_DISPLAY_DATA.md`); the brief still uses its hit counts for momentum in older sections. Under separate investigation.

## Evidence model in code

`assets/js/intelligence/evidence-adapter.js` (from #427) is the single place that assigns evidence levels: `declared` < `observed_participation` < `attempted` < `completed` < `verified_contribution` < `demonstrated`; `ai_hypothesis` is reserved for model output and never assigned to a source record. Every record carries source, permission basis, visibility and expiry.

## Owner decisions open

1. F1: restore the recommendations grant for members?
2. F2: should members see their own encounter edges?
3. `get_nearify_event_peers()` has no Nearify authorization/revocation check.
4. Should the Daily Brief count as an "authorized community experience" (for others' intents or Nearify-scoped data)?
5. `activity_log` insert rules (investigation).
6. Retire `opportunity_engagement`; apply or drop the reflection-watermark migration; record hand-edited live functions; leaked-password protection.

## Not inspected

The `nearify-ios` repository, the Nearify project database, browser behaviour while signed in, and logs older than 24 hours.
