# CharlestonHacks connected community architecture

**Draft for cross-team review · 13 December 2026**

**Recommendation.** Keep CharlestonHacks in charge of community identity, culture and moderation. Use its existing BBS for shared conversations. Start with a link from Nearify and Innovation Engine to [community chat](https://charlestonhacks.com/bbs.html). Members can participate without linking a Nearify account. Resolve audience and delivery discrepancies before promoting the chat.

## Evidence and limits

The assessment used repository source, recent development history and read-only schema, grant, policy, function and publication metadata from the Innovation Engine Supabase project. Phase 0 also used aggregate counts without retrieving individual messages, names or account identifiers. Source references identify review snapshots. Deployment parity, end-to-end behavior, deployed client usage, backups, capacity and the live Nearify database remain unverified. Recheck these findings against the release candidates.

| Repository and snapshot | Verified components |
| --- | --- |
| [CharlestonHacks website](https://github.com/Charlestonhacks/charlestonhacks.github.io/tree/277e1c24) | [Standalone BBS](https://github.com/Charlestonhacks/charlestonhacks.github.io/blob/277e1c24/bbs.html), [client](https://github.com/Charlestonhacks/charlestonhacks.github.io/blob/277e1c24/assets/js/bbs.js), [portal](https://github.com/Charlestonhacks/charlestonhacks.github.io/blob/277e1c24/hub.html) and [authentication bridge](https://github.com/Charlestonhacks/charlestonhacks.github.io/blob/277e1c24/assets/js/portal-auth-bridge.js) |
| [Innovation Engine](https://github.com/deckerd451/innovation-engine/tree/6726ba9b) | [Shared Supabase client](https://github.com/deckerd451/innovation-engine/blob/6726ba9b/assets/js/supabaseClient.js), [Discover](https://github.com/deckerd451/innovation-engine/blob/6726ba9b/assets/js/discover.js), [older BBS client](https://github.com/deckerd451/innovation-engine/blob/6726ba9b/assets/js/bbs.js) |
| [Nearify iOS](https://github.com/deckerd451/nearify-ios/tree/318d3fad) | [Authentication and offline state](https://github.com/deckerd451/nearify-ios/blob/318d3fad/Beacon/Services/AuthService.swift), [encounters](https://github.com/deckerd451/nearify-ios/blob/318d3fad/Beacon/Services/EncounterService.swift), [isolated community session and relationship sync](https://github.com/deckerd451/nearify-ios/blob/318d3fad/Beacon/Services/InnovationEngineBridgeService.swift) |
| [Nearify web](https://github.com/deckerd451/nearify-web/tree/56209990) | [Separate Supabase client](https://github.com/deckerd451/nearify-web/blob/56209990/assets/js/supabaseClient.js), [event participation and discovery](https://github.com/deckerd451/nearify-web/blob/56209990/assets/js/eventDetail.js), [private contacts](https://github.com/deckerd451/nearify-web/blob/56209990/assets/js/connectionsPrivate.js) |

## Verified architecture

CharlestonHacks serves the BBS directly and embeds it in the portal. The site and Innovation Engine point to the same Supabase project. Nearify web uses a different project. The iOS bridge maintains a separate Innovation Engine OAuth session alongside primary Nearify authentication. The primary iOS endpoint was not independently confirmed.

The BBS loads 150 messages at a time, orders history by timestamp, highlights mentions, renders links, tracks unread activity and includes Zork. It subscribes to inserts and deletes. Presence uses a locally generated guest name, a ten-second heartbeat and a seven-second refresh while visible. The active view covers 25 seconds. Presence does not establish physical proximity or verified identity.

| Live object | Implication |
| --- | --- |
| `bbs_messages` | Stores ID, timestamp, text, username, auth user ID and optional channel and reply IDs. Indexes cover ID, timestamp, user and channel. The main client reads a single chronological stream without the channel or reply fields. |
| `bbs_channels` | Contains type, project, user references and archive state. Channel policies distinguish audiences. Message access requires independent verification. |
| `bbs_online`, `bbs_online_active`, `bbs_presence` | The client uses the first two. Validate profile-based policies against guest naming before expanding presence. |
| `conversations`, `messages` | Private reads depend on active community participation in the conversation. Keep these separate from BBS history. |
| `project_comments` | Existing project comments have their own policies. Preserve their audience and attribution. |
| `published_community_needs` | Filters published entries with a publication timestamp and future expiration. A candidate source for the first contextual links. |

Innovation Engine's older BBS file inserts a name and text without the user ID required by current policy. Verify which entry points still run before redirecting any. Discover already uses Nearify relationship data for contextual reconnections. Keep that personalization inside its existing permission boundary.

## Identity, permissions and moderation

**Observed.** Google and GitHub sign-in identify a Supabase account. Its auth UID maps to unique `community.user_id`. The separate `community.id` identifies the community profile. BBS posts use the auth UID. Private conversation membership uses community profile IDs.

The live BBS insert policy requires an active profile, matching UID and profile name, and 1–500 trimmed characters. Authenticated insert grants cover only user ID, username and text. Deletion requires an active administrator. No ordinary update policy was observed. The inspected client supports administrator removal. Reporting, review queues and moderation audit history were not established.

The identity path is `community.id → nearify_identity_map.community_id ↔ nearify_user_id`. Both mapping columns have unique indexes. The iOS bridge checks that the secondary session belongs to the current profile and supports unlinking. The link function initializes new authorization choices with contextual use on, presence sharing and discoverability off. The database has separate authorization, relationship context and event presence records.

**Security decisions before expansion**

- **Audience.** The page and [historical SQL](https://github.com/Charlestonhacks/charlestonhacks.github.io/blob/277e1c24/supabase/sql/security/20261027_secure_bbs_and_private_messages.sql) describe public history. Live row-level security allows authenticated reads with no active-profile condition. No anonymous read policy was observed. Keep history from reaching a wider audience pending approval. Decide separately how disabled and profileless accounts should read.
- **Channels.** Current message reads do not enforce channel membership. Keep restricted channels out of scope until server-side checks cover reads, writes, replies, subscriptions, previews and membership removal. Review ancillary grants for least privilege.
- **Delivery.** The catalog did not list the message table in the inspected Realtime publications. Verify delivery in staging. Test equal timestamps and reconnect gaps over 150 messages because catch-up reads one bounded page. Confirm deletion reconciliation.
- **Account assurance.** The reviewed link function derives the community profile from the session and accepts a supplied Nearify ID. Independent server verification of Nearify ownership was not established. Before granting any new access, verify fresh control of both identities, require explicit confirmation, reject conflicts and test unlink, relink, offline recovery and account switching. Never infer ownership from names or email.
- **Session isolation.** The portal bridge checks frame and origin and passes session credentials to Innovation Engine. Review that boundary separately. Do not extend credential forwarding to Nearify.
- **Privacy.** Exclude contacts, notes, encounters, attendance, relationship signals, private messages and credentials from discussion metadata, previews, URLs, logs, analytics and notifications. A discussion contribution must never imply attendance or a relationship. Existing consent does not authorize publication.
- **Moderation.** CharlestonHacks should assign report reviewers, define rate limits, retention and appeals, and decide whether to hide or delete content. Preserve current administrator controls during transition.

## Phase 0 review · 13 December 2026

**Disposition — hold rollout.** The [cross-workstream review](https://github.com/deckerd451/innovation-engine/pull/542#issuecomment-7676920740) supports a canonical link after Phase 0/1. Treat audience, channel enforcement, delivery and independent identity proof as gates for expanded access or any new permission based on a link. A plain link must preserve existing access, use ordinary community sign-in and pass the applicable audience, isolation and delivery tests. It needs no Nearify identity or session. No schema change is proposed for this stage.

### Verified findings

**Audience and history.** The October 27 SQL and [site wording](https://github.com/Charlestonhacks/charlestonhacks.github.io/blob/277e1c24/bbs.html#L149-L153) support historical public visibility. The [November 15 privacy migration](https://github.com/deckerd451/innovation-engine/blob/6726ba9b/supabase/sql/migrations/20261115d_privacy_presence_bbs.sql#L1-L27) deliberately changed reads to signed-in users because chat includes real names. Its assumption that only the dashboard reads chat misses the standalone site. Live policy matches the later migration. An anonymous table grant alone cannot satisfy row security. Signed-in reads do not check profile or disabled status. Neither source establishes what each author expected or consented to.

Read-only aggregate snapshot of the connected project, with no message bodies or identity values returned:

| Inventory | Count |
| --- | ---: |
| Messages | 147 |
| With channel / reply / missing timestamp | 0 / 0 / 0 |
| Missing auth user ID | 141 |
| Channels / associated with projects / archived | 14 / 11 / 0 |

A missing ID does not establish guest authorship. The user foreign key can also become null on account deletion. Preserve stored attribution without guessing identities. These counts are a point-in-time baseline, not a backup.

**Channel enforcement.** Both tables have row security enabled. Live policies, grants and foreign keys establish the following boundaries.

| Path | Verified behavior |
| --- | --- |
| Channel metadata | Public type is readable. DM checks either auth participant. Project policy compares membership user ID with auth UID, but the membership foreign key targets community profile ID. Authenticated channel creation has an unconditional policy check, subject to table constraints. No channel update/delete policy observed. |
| Message history, older pages and catch-up | Authenticated SELECT is unconditional. The client has no channel predicate. The channel foreign key provides referential integrity only. No channel-associated message was counted. |
| Writes and moderation | Insert grants exclude channel and reply IDs. Profile and text checks apply to general posts. Admin deletion has no channel scope. Foreign keys cascade channel deletion to messages and parent deletion to replies. Project deletion can cascade to its channel. |
| Subscriptions | The client requests table-wide INSERT and DELETE. No message publication membership was returned by pg_publication_tables. No live channel isolation or delivery guarantee was established. |

**Delivery.** The [initial load and subscription](https://github.com/Charlestonhacks/charlestonhacks.github.io/blob/277e1c24/assets/js/bbs.js#L298-L343) run in sequence. Initial subscription does not automatically reconcile the intervening gap. A successful [sender response](https://github.com/Charlestonhacks/charlestonhacks.github.io/blob/277e1c24/assets/js/bbs.js#L499-L519) renders locally. Seeing one's own post or a subscribed indicator cannot confirm delivery to another client. Re-subscription after error, timeout or closure triggers catch-up. Returning to a visible tab does so only when status is not live. Presence timers do not poll messages.

**Local test evidence.** Node 24 ran the unchanged date, insert, receive, removal and [history functions](https://github.com/Charlestonhacks/charlestonhacks.github.io/blob/277e1c24/assets/js/bbs.js#L1227-L1283) from 277e1c24 against synthetic rows. The in-memory query double applied ordering, bounds and limits. Rendering was stubbed using Zork mode. Each gap test seeded one cached row and added distinct later timestamps before one catch-up call. No network or live mutation was involved.

| Fixture | Measured result | Assessment |
| --- | --- | --- |
| Gaps of 1, 149, 150 and 301 | Recovered 1, 149, 149 and 149 respectively | Inclusive cursor consumes one of 150 slots. No drain loop. |
| 151 rows at the same timestamp, initial plus older page | 150 loaded | Strict older-than cursor skips the tie. |
| Same insert delivered twice | One cached row | ID deduplication passed. |
| Cached row removed from fixture while offline | One stale row after catch-up, zero after explicit delete handler | Missing deletes are not reconciled. |

**Nearify ownership.** The [iOS bridge](https://github.com/deckerd451/nearify-ios/blob/318d3fad/Beacon/Services/InnovationEngineBridgeService.swift#L141-L169) submits a profile UUID under the separate community session. [Innovation Engine web](https://github.com/deckerd451/innovation-engine/blob/6726ba9b/assets/js/nearify-link.js#L1-L17) handles status and unlink. The live authenticated security-definer link function takes one text parameter, derives the community profile from auth, checks the supplied value and existing mapping, and records the link and authorization. The only observed custom map trigger cleans up after unlink. No direct authenticated map insert/update grant was observed. No independent verification of a Nearify-issued identity assertion was found in this path. The separate Nearify backend remains outside this review. Uniqueness and device-side consistency do not prove control of both accounts. Preserve [#541](https://github.com/deckerd451/innovation-engine/pull/541) Discover signals and [iOS #824](https://github.com/deckerd451/nearify-ios/pull/824) sync exclusively within their existing consent boundaries.

**Legacy entry points.** Static scan of Innovation Engine 6726ba9b found these paths. Runtime use remains unconfirmed.

- [index.html](https://github.com/deckerd451/innovation-engine/blob/6726ba9b/index.html#L664) mounts bbs-modal and loads dashboard-actions and dashboardPane at lines 875 and 1008.
- [Dashboard actions](https://github.com/deckerd451/innovation-engine/blob/6726ba9b/assets/js/dashboard-actions.js#L83-L90) bind an optional btn-bbs. The optional btn-view-controls handler at line 208 opens a panel containing a [Community Chat action](https://github.com/deckerd451/innovation-engine/blob/6726ba9b/assets/js/dashboard-actions.js#L423-L428). Neither button ID was found in the scanned static markup.
- [Dashboard pane](https://github.com/deckerd451/innovation-engine/blob/6726ba9b/assets/js/dashboardPane.js#L3824-L3835) exposes window.initBBS at line 458, imports the older module and falls back to fab-bbs-trigger. No matching static trigger was found. The [legacy writer](https://github.com/deckerd451/innovation-engine/blob/6726ba9b/assets/js/bbs.js#L108-L116) echoes before confirmation and omits the required UID. Database configuration constants alone are not navigation.

### Security concerns and prioritized proposed remedies

| Priority | Risk and proposed owner action |
| --- | --- |
| P0 · before wider exposure | CharlestonHacks should preserve signed-in visibility pending a decision, reconcile public labels and verify that sign-out, account switching and session expiry clear previously rendered history. The inspected auth callback refreshes identity and decorations without an explicit history reset. |
| P0 · before channel use | Database maintainers should resolve community versus auth ID semantics, define who creates channels, and enforce the same audience for messages, replies, previews, moderation and events. Review cascade retention before associating any history. Keep private messaging separate. |
| P0 · before identity-dependent access | Nearify and community maintainers should verify fresh server-issued proof bound to both accounts and the intended operation, with expiry, replay protection, atomic conflict checks and revocation. Existing mappings confer no new BBS rights. |
| P0 · before promoting links | BBS maintainers should verify authorized delivery in staging before considering publication changes. Reconcile initial subscription and reconnect, drain pages using stable timestamp and ID ordering, and refresh cached ranges for removals. Do not enable a broader feed as a shortcut. |
| P1 · before client release | Trace deployed dashboard and portal controls, redirect confirmed legacy paths only after approval, and retain independent rollback. Verify restore, moderation coverage, delivery targets and capacity using existing resources. |

### Acceptance matrix for owner review

All staging cases below are pending. Use isolated synthetic fixtures and two independent clients. Record revision, role, expected and observed IDs, timing, result and reviewer without private payloads. Do not run write scenarios against production.

| ID | Scenario | Release criterion |
| --- | --- | --- |
| A1 | Guest, profileless, disabled, active and admin read history on standalone and portal | Anonymous sees no history under current contract. Signed-in roles match approved matrix. Labels agree. Sign-out, expiry and switching clear stale content. |
| A2 | Active and disabled posting, wrong attribution, blank and 1/500/501-character posts, moderator removal | Only active correctly attributed posts of trimmed length 1–500 persist. Only approved admins remove. |
| C1 | Project member with distinct auth/profile IDs, outsider, removed member and DM participants | Metadata, history, search, previews and realtime payloads obey identical audience rules after membership changes. |
| C2 | Channel creation, cross-channel replies, archived writes and parent/project removal | Unauthorized operations denied. No cross-audience reference or unapproved historical loss. General history remains intact. |
| R1 | Two clients, confirmed send, initial-load race, duplicate echo and admin deletion | Authorized peer receives each ID once within agreed time and converges after deletion. No unauthorized event metadata. |
| R2 | Disconnect for 1, 149, 150 and 301 inserts, tied timestamps, hidden tab and missed delete | After one recovery cycle both clients match the authorized snapshot exactly, including older pages and removals. |
| I1 | Both accounts proven, mismatched account, expired or reused proof and concurrent link attempts | Only fresh matching proof succeeds once. Conflict leaves prior mapping and consent intact. |
| I2 | Offline identity, switch, unlink and relink | No stale privilege or implicit consent. Community-only access survives. No private signals, credentials or contacts in links, telemetry or public content. |
| L1 | Desktop/mobile dashboard, portal, Nearify web and iOS navigation, cancelled login and rollback | One canonical destination, no duplicate write, no sign-in loop. Disabling links restores existing behavior. |
| H1 | Restore isolated snapshot and compare before/after | IDs, timestamps, attribution including nulls and content integrity match. Moderation and Zork still work. |

### Decisions requiring owner approval

1. Confirm signed-in history versus active profiles only, including disabled accounts. Decide future visibility separately. No retroactive publication.
2. Assign moderation, retention, channel creation and deletion authority. Decide whether restricted discussions are needed at all.
3. Approve the identity proof contract and treatment of existing links before any permission depends on them.
4. Designate an isolated test environment, release reviewers, delivery targets and rollback owner. Approve any subsequent implementation separately.

**Still open.** Deployment parity, live peer delivery, runtime authorization, backups and restore, capacity and owner sign-off remain unverified. Keep this PR in draft. No change to grants, publication, application code or production data is part of this review.

## Integration options and recommended design

| Option | Benefit | Cost or constraint | Recommendation |
| --- | --- | --- | --- |
| Canonical BBS links | One history, existing moderation, independent rollback | Browser transition and possible sign-in | MVP |
| Authorized previews and native clients | Read and reply in context | Requires uniform permissions, pagination, revocation and delivery tests | Later, based on demand |
| Separate discussion service or copied feeds | Independent interface | Duplicate history, moderation and operational cost | Avoid |

The current backend can serve the shared general conversation through the canonical client. Capacity and authorization for additional audiences remain open. Retain separate Nearify storage. Use existing Supabase capabilities first and seek approval before adding paid infrastructure.

For the MVP, link from Nearify iOS through the system browser, from Nearify web through ordinary navigation and from Innovation Engine through a verified community entry point. Use the same destination without personal parameters or prefilled private context. Keep existing CharlestonHacks branding, portal behavior, Zork and community sign-in. Allow each application to disable its link independently.

For later contextual discussions, evaluate existing channels and replies first. Associate a discussion with a source application, object type and stable ID. Validate the source audience on every display, deduplicate associations and suppress withdrawn previews. Preserve historical authorship and timestamps. Keep private coordination and execution in Innovation Engine.

| Context | Proposed connection |
| --- | --- |
| People | Voluntary public profile links with no relationship explanation |
| Events | Public questions and follow-up resources without attendee lists |
| Needs | Discuss a published need and return to its authorized action while current |
| Projects | Request public feedback or share milestones without exposing tasks or bids |
| Challenges | Let members nominate a conversation for human review before creating an opportunity. Confirm the owning entity first. |
| Knowledge | Curate useful answers with attribution and original audience controls |

## Proposed roadmap and release criteria

| Phase and lead | Dependencies and main risk | Acceptance criteria |
| --- | --- | --- |
| 0. Baseline · CharlestonHacks and maintainers | Confirm owners, deployed versions, Nearify metadata access and release windows. Historical audience is unresolved. | Approve audience matrix, inventory channel use through aggregates, record history integrity checks, rehearse restore and agree on rollback in a safe environment. |
| 1. Stabilize · BBS and database maintainers | Phase 0. Policy drift, missed messages and moderation gaps. | Test anonymous, profileless, active, disabled and admin roles. Reject false attribution and unauthorized deletion. Verify reconnect, pagination, presence, deletion and Zork. Confirm history integrity. |
| 2. Link MVP · all clients | Phase 1. Navigation or sign-in regression. | All four experiences reach one history. Community-only users can post. No private payloads or credential transfer from Nearify. Disable each integration independently and verify original workflows. |
| 3. Optional account linking · Nearify and identity maintainers | Baseline and coordinated authentication changes. Stale or mismatched sessions. Independent of the link MVP. | Prove both accounts, reject conflicting links, preserve consent and verify revocation and account switching. |
| 4. Context · Innovation Engine and BBS | Stable permissions and approved source IDs. Require phase 3 for linked personalization. | Pilot published needs, then events and public projects. Test duplicate links, expiration, withdrawal and membership loss. Keep restricted discussions disabled until isolation passes. |
| 5. Embedded clients · app teams | Measured demand and tested shared interface. Privacy and load risks. | Verify consistent authorization, offline recovery, opt-in notifications, moderation propagation and approved capacity under load. |
| 6. Knowledge and execution · community stewards | Adoption and editorial approval. Attribution or audience drift. | Require human review, retain source attribution and keep private material outside published outputs. |

## Decisions for coordination

- **CharlestonHacks** — Who owns moderation and recovery? Who can read historical and future messages? Approve the canonical client and retention rules before rollout.
- **Nearify** — Confirm the server-side proof of account ownership, consent scope and revocation contract. Coordinate with [iOS #824](https://github.com/deckerd451/nearify-ios/pull/824) and [web #470](https://github.com/deckerd451/nearify-web/pull/470) on session changes and private contact boundaries.
- **Innovation Engine** — Check remaining legacy BBS entry points, determine how challenges relate to opportunities and decide whether existing project comments stay separate. Coordinate with [#541](https://github.com/deckerd451/innovation-engine/pull/541) on Discover outreach.
- **Joint review** — Agree on a pilot context, test owners, delivery targets, capacity limits and rollback authority. Review current work before assigning changes to authentication or discovery. This draft authorizes no rollout or migration.
