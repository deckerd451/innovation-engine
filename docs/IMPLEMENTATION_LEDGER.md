# Implementation ledger

Concise record of what has been verified and changed since the 2026-11-29 reconciliation report, so later work does not repeat it. "Live" means the production Supabase project `mqbsjlgnsirqsmfnreqd`, inspected read-only. Nothing below has been applied, merged or deployed unless it says so.

Main at the start: `888d762`. Last updated: 2026-11-30 04:10 UTC.

Every merge to `main` is published to the site by GitHub Pages, so a merge is a deployment. Migrations are never applied by CI; they are applied by hand only with the owner's explicit approval. Merging, deploying and applying are separate approvals: one never implies another.

## Applied to production (owner-approved, one at a time)

| Migration | PR | Applied (UTC) | Verified |
| --- | --- | --- | --- |
| `20261129e_activity_log_integrity` | #433 | 2026-11-29 | Yes: rules and privileges as reviewed |
| `20261129b_notification_count_execute_revoke` | #424 | 2026-11-29 | Yes: grants `postgres`, `service_role` only; member and visitor calls refused |
| `20261129d_award_xp_execute_revoke` | #426 | 2026-11-29 | Yes: function body unchanged; member and visitor calls refused |
| `20261129c_capability_journey_event_types` | #425 | 2026-11-29 ~23:00 | Yes: 13 allowed types; no test data persisted; no real Capability Journey events yet |

## Merged to `main` (each merge deployed by GitHub Pages)

| PR | Change | Merge commit |
| --- | --- | --- |
| #433 | `activity_log` write and read rules | `1177a16` |
| #434 | Recommendation logic stops reading `activity_log` | `d1c3dd1` |
| #424 | Unread-notification count made server-side only | `77926df` |
| #426 | `award_xp` made server-side only; XP recorded as untrusted display data | `5e5ec91` |
| #425 | Capability Journey steps stored through `telemetry.js` | `87a37a6` |
| #427–#431 | Daily Brief evidence sections (Capability Memory, own requests and offers, completed tasks, own HPOE collaborations, Nearify gate) | `f27d1f7` … `1f72273` (deployed 2026-11-29 22:38) |
| #442 | Home shows the member's own signals ("Your activity"); source labels on brief items (client only) | `71a5d74` (head `33131a1`; deployed 2026-11-30 02:59 UTC, verified in the deployed files; signed-in view to be checked by the owner) |
| #443 | Collaboration outcomes from Home: record, review, reuse (client only; includes #440) | `2a990bc` (head `924b319`; deployed 2026-11-30 04:01 UTC, verified in the deployed files) |
| #444 | Home Phase 1: an invitation received and an outcome proposed for you appear in Needs your attention (client only) | `7595d7c` (head `6d76587`; owner-authorized; deployed 2026-11-30 10:46 UTC, verified in the deployed files) |

The site the app is served from is `deckerd451.github.io/innovation-engine`.

## Open: outstanding approvals

| PR | Change | Database change | Merge | Apply |
| --- | --- | --- | --- | --- |
| #435 | Member identity by account id in eight project and connection rules | `20261129f` + rollback | Approved in principle; **awaiting explicit authorization** (packet on the PR) | **Awaiting explicit authorization** |
| #438 | `product_events` keeps only the privileges telemetry uses (MAINTAIN left unchanged, per review) | `20261129h` + rollback | **Awaiting authorization** (packet on the PR) | **Awaiting authorization** |
| #439 | `collaboration_outcome_recorded` allowed, with no pointer; client sends none | `20261129i` + rollback | **Awaiting authorization** (merging deploys the client change) | **Awaiting authorization** |
| #437 | Nearify presence is stored only while authorization is active | `20261129g` + rollback | Awaiting decision | Awaiting decision |
| #441 | Known issue: recurring 400 from the unapplied reflection-watermark column (documentation only) | None | Awaiting decision | n/a |
| #432 | This ledger | None | Kept separate, unmerged | n/a |

Closed without merging: #436 (superseded by #435) and #440 (superseded by #443), both per the owner's authorization.

Each authorization packet pins the migration and rollback checksums. Merging one of these PRs makes the others need `main` merged in; their head commits then change, but their migration files do not.

## Diagnosis: #427–#431 deployed but not seen (2026-11-30, read-only)

- The code is live and runs: every brief request from the signed-in account succeeded on each page load after the deploy, with no brief errors. Caching is not a factor (the service worker is network-first with `no-cache`).
- The new sections render only in the "Next steps" side panel, under "Signals". On desktop that panel is hidden on Home (`body[data-destination="home"] #network-reflection { display:none }`), and Home is where every session starts, so they show only on Explore or Network. On phones the panel starts collapsed and "Signals" sits behind "More context".
- Home's own content uses other brief sections (ways to join in, community) and none of the new ones. The Command Dashboard runs the brief but shows none of the new sections.
- For the active account, the data would fill three sections (Capability Memory, requests and offers, collaborations); "Work you finished" is empty (no task done in 30 days) and an accepted collaboration is not shown on `main` (#440 adds it).
- Unrelated: one request per page load fails because the reflection-watermark column was never added (open owner decision 7).
- Fix proposed in #442 (owner-authorized, client only): the sections also appear on Home. The 400 is recorded separately in #441 (GitHub Issues is disabled).

## Product journeys (one PR each, in this order)

| Journey | PR | Status |
| --- | --- | --- |
| 4. Accepted collaborations toward confirmed outcomes | #443 | **Merged** (`2a990bc`, head `924b319`), deployed 2026-11-30 04:01 UTC. #440 closed as superseded (owner-authorized) |
| 1. Continue a Capability Memory attempt | — | Not started (on hold) |
| 2. Create and manage requests and offers | — | Not started |
| 3. Complete tasks and record outcomes, plus author verification (database change) | — | Not started |

## Home plan (approved 2026-11-29)

Owner decisions: (1) recommendations stay visible when attention items exist, below Needs your attention and Your work, never hiding a pending action; Your work keeps its own next action. (2) Needs your attention holds only incoming collaboration invitations and collaborator-proposed outcomes; other collaboration stages belong in Your work.

| Phase | PR | Status |
| --- | --- | --- |
| 1. Collaboration obligations in Needs your attention | #444 | **Merged** (`7595d7c`, head `6d76587`), deployed 2026-11-30 10:46 UTC. No database change. |
| 2. Section order and single column (layout only) | #445 | **Merged by the owner** 2026-11-30 13:35 UTC (`bbbf7e8`, head `2656d92`); GitHub Pages deployed 13:36 UTC. No database change. |
| 3–7 | — | Superseded by the Home redesign sequence below (A–G); nothing started |

## Home redesign decisions (2026-11-30)

Recorded from the owner's review of the Home usability review and the revised Home proposal. These are product decisions only. They do not authorize implementation, PRs, merges, deployments, migrations or production database changes; each step comes back for separate authorization.

| # | Decision |
| --- | --- |
| 1 | **Public discovery: yes.** Real, active projects and opportunities are visible before sign-in, within privacy boundaries. Visitors can understand the work and what it needs; signing in is required to participate, contact members or see private information. |
| 2 | **Pilot consent moves out of Home discovery.** Consent is shown in context, when a person is asked to join research or turn on a feature that needs consent. All existing consent and privacy protections stay. |
| 3 | **Usability testing: 15 participants**: 5 newcomers, 5 returning members, 5 potential contributors. The initial benchmark is that 4 of 5 complete each task, per group. |
| 4 | **"Your next step" and "Ways to get involved" merge into "Ways you could help"**, with a clear distinction between obligations and optional opportunities. Needs your attention stays first when a real response is required; for newcomers and contributors, Ways you could help leads. |
| 5 | **The disappearing-match defect is the first implementation priority.** A relevant project must never disappear because another item is in Needs your attention (or, as found Nov 30, because a person suggestion is shown). |
| 6 | **Published volunteer opportunities**: show the 27 reviewed, published Charleston opportunities (`data/hpe-published-opportunities.json`) to all visitors and members, not only participation-pilot participants. Privacy boundaries around member information and participation details stay. |
| 7 | **Public projects**: a per-project, owner-controlled public-display setting, **private by default**. For the first rollout, ask the five current project owners to opt in; no project is shown publicly automatically. |
| 8 | **Someone to meet moves to Explore.** Ways you could help stays focused on actionable projects, requests, offers and opportunities. |
| 9 | **Ledger**: these decisions are recorded here; #432 is not merged. |

### Home redesign sequence (order and dependencies kept)

| Step | PR | Depends on | Database | Status |
| --- | --- | --- | --- | --- |
| A | Fix the disappearing match (first priority) | — | No | Not started; awaiting authorization |
| B | Ways you could help (merge, action buttons, no person card per decision 8) | A | No | Not started |
| C | Consent in context; lighter start (search last, "What are you good at?") | — | No | Not started |
| D | Your work (next task, requests sent, interest shared, collaboration workspace) | B | No | Not started |
| E | Plain wording for What you've done (evidence levels unchanged) | — | No | Not started |
| F | Signed-out page: the 27 published opportunities (decision 6) | — (can run in parallel with A) | No | Not started |
| G | Signed-out Innovation Engine projects and opportunities: read-only public-safe function; per-project setting, private by default (decision 7) | — | **Yes**, migration with its own authorization | Not started |

## Future hardening (not scheduled)

- Remove MAINTAIN from `anon` and `authenticated` on `product_events`; needs PostgreSQL 17 testing first (CI runs 16).
- The `activity_log` rollback (#433) does not re-grant visitor MAINTAIN, so on PostgreSQL 17 it is not exact for that one privilege.
- `product_sessions` holds the same unused visitor privileges as `product_events` did.
- Capability attempt verification is impossible today: only a different package author may verify, but only the attempt's own member may update it (Journey 3).

## Verified facts (live, 2026-11-29)

- **Notification bell** reads `notifications`/`messages` directly; it calls neither `get_unread_notification_count` nor `get_unread_count`.
- **XP**: members can set their own `community.xp`/`level` directly (column grants + `community_update_self`); `daily-engagement.js` relies on this. XP is display-only and read by no evidence or recommendation code.
- **`product_events`** allow-list has 13 types since #425; `collaboration_outcome_recorded` is still not among them and is silently dropped until #439 is merged and applied.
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
