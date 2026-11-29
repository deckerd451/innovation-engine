# Implementation ledger

Concise record of what has been verified and changed since the 2026-11-29 reconciliation report, so later work does not repeat it. "Live" means the production Supabase project `mqbsjlgnsirqsmfnreqd`, inspected read-only. Nothing below has been applied, merged or deployed unless it says so.

Main at the start: `888d762`.

## Pull requests

| PR | Change | Database change | Status (2026-11-29) |
| --- | --- | --- | --- |
| #424 | S1: `get_unread_notification_count(uuid)` made server-side only | Migration `20261129b` + rollback | Merged (`77926df`); **migration not applied** |
| #425 | Capability Journey steps stored through `telemetry.js`; `capability_saved` allowed | Migration `20261129c` + rollback | Merged (`87a37a6`); **migration not applied** (events are dropped until it is) |
| #426 | I1: `award_xp` made server-side only; XP/level recorded as untrusted display data | Migration `20261129d` + rollback | Merged (`5e5ec91`); **migration not applied** |
| #427–#431 | Daily Brief evidence adapter: Capability Memory, own needs/offers, completed tasks, own HPOE collaborations, Nearify presence gated on authorization | None | Merged in order (`f27d1f7` … `1f72273`); live on the site |
| #433 | `activity_log` write and read rules | Migration `20261129e` + rollback | Merged (`1177a16`); **applied to production** with owner approval |
| #434 | Recommendation logic stops reading `activity_log` | None | Merged (`d1c3dd1`) |
| #435 / #436 | Member identity by account id in eight project/connection rules (two alternative approaches; both use prefix `20261129f`) | Migration + rollback | Open; owner to choose one; not applied |

Every merge to `main` is published to the site by GitHub Pages, so a merge is a deployment. Migrations are never applied by CI; they are applied by hand only with owner approval.

## Verified facts (live, 2026-11-29)

- **Notification bell** reads `notifications`/`messages` directly; it calls neither `get_unread_notification_count` nor `get_unread_count`.
- **XP**: members can set their own `community.xp`/`level` directly (column grants + `community_update_self`); `daily-engagement.js` relies on this. XP is display-only and read by no evidence or recommendation code.
- **`product_events`** allow-list had 7 types; `collaboration_outcome_recorded` (logged by `collaboration-concierge.js`) is not among them and is silently dropped. Not fixed.
- **Capability Memory**: package evidence is derived by the database (`tested` = 1+ finished attempt, `proven` = 2+ verified successes); only a *different* package author can verify. Members see only their own attempts and attempts on packages they authored. There is no verification screen for authors.
- **Community intents**: no member SELECT grant; only `get_my_community_intents()` (own rows). Authors choose "only me" or "authorized community experiences". Other members' intents are not used by the brief.
- **Project tasks**: team-only RLS; any non-pending team member can mark a task done; `completed_at` is set by the database; who marked it is not recorded.
- **HPOE**: all reads go through `hpoe_status`, `hpoe_my_collaborations` and `hpoe_my_reusable_outcomes`, which enforce audience, opt-in, accepted connection and hidden/disabled members. Client flags on: `HPOECollaborationPilot`, `HPOEReusableOutcomes`; off: `HPOEOutcomeTransfer`, `HPOESharedDiscovery`.
- **Nearify**: `nearify_event_presence` RLS returns own rows only; `get_nearify_event_recommendations` is not executable by members (F1); `interaction_edges` policies compare the wrong id (F2).
- **`activity_log`** is a self-authored client log: not evidence, and (with #434) not a recommendation input. Writers: `project-tasks.js` (task events) and `node-panel.js` (project-member additions, creator only). `calculate_streak` does not read it; `get_start_sequence_data` reads it only for the member's own weekly count (display). Since #433, inserts are limited to the member's own rows on projects they work on.

## Evidence model in code

`assets/js/intelligence/evidence-adapter.js` (from #427) is the single place that assigns evidence levels: `declared` < `observed_participation` < `attempted` < `completed` < `verified_contribution` < `demonstrated`; `ai_hypothesis` is reserved for model output and never assigned to a source record. Every record carries source, permission basis, visibility and expiry.

## Daily Brief authorization principle

The brief interprets information a source already makes available to the member; it never widens that availability. It is not a blanket "authorized community experience". Each source keeps its own consent, visibility, authorization, revocation and purpose: own intents only; HPOE through its pair-only functions; Nearify presence only while the member's authorization is active.

## Owner decisions open

1. F1: restore the recommendations grant for members?
2. F2: should members see their own encounter edges?
3. `get_nearify_event_peers()` has no Nearify authorization/revocation check.
4. Should the Daily Brief count as an "authorized community experience" (for others' intents or Nearify-scoped data)?
5. Identity-resolution hardening for some project and connection rules (shared with the owner directly).
6. Encounter edges created from beacon co-presence (`infer_ble_edges`) without the other member's consent; dormant today (no presence sessions or BLE edges).
7. Retire `opportunity_engagement`; apply or drop the reflection-watermark migration; record hand-edited live functions; leaked-password protection.

## Not inspected

The `nearify-ios` repository, the Nearify project database, browser behaviour while signed in, and logs older than 24 hours.
