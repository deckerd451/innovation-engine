# CharlestonHacks connected community architecture

**Draft for cross-team review · 13 December 2026**

**Owner-approved target design.** CharlestonHacks would operate one BBS with two clearly marked audiences. A new public lobby starts empty and allows limited guest participation. Only active CharlestonHacks members may read or contribute to protected community conversations, including all existing history. [Owner approval](https://github.com/deckerd451/innovation-engine/pull/542#issuecomment-7677181275) is conditional on impact testing and applies to the member audience only. The owner subsequently approved both audiences as the target design. Implementation details remain proposals. No production change is authorized.

[Implementation plan](#implementation-plan-for-review) · [Impact assessment](#member-access-impact) · [Hybrid design](#proposed-hybrid-design) · [Permissions](#proposed-permissions) · [Threat model](#threat-model-and-safeguards) · [Roadmap](#implementation-and-rollback) · [Tests](#hybrid-acceptance-tests)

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

- **Audience.** The page and [historical SQL](https://github.com/Charlestonhacks/charlestonhacks.github.io/blob/277e1c24/supabase/sql/security/20261027_secure_bbs_and_private_messages.sql) describe public history. Live row-level security allows authenticated reads with no active-profile condition. No anonymous read policy was observed. The proposed member rule below excludes profileless and disabled accounts.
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
| P0 · before wider exposure | CharlestonHacks should avoid wider visibility during impact testing, reconcile public labels and verify that sign-out, account switching and session expiry clear previously rendered history. The inspected auth callback refreshes identity and decorations without an explicit history reset. |
| P0 · before channel use | Database maintainers should resolve community versus auth ID semantics, define who creates channels, and enforce the same audience for messages, replies, previews, moderation and events. Review cascade retention before associating any history. Keep private messaging separate. |
| P0 · before identity-dependent access | Nearify and community maintainers should verify fresh server-issued proof bound to both accounts and the intended operation, with expiry, replay protection, atomic conflict checks and revocation. Existing mappings confer no new BBS rights. |
| P0 · before promoting links | BBS maintainers should verify authorized delivery in staging before considering publication changes. Reconcile initial subscription and reconnect, drain pages using stable timestamp and ID ordering, and refresh cached ranges for removals. Do not enable a broader feed as a shortcut. |
| P1 · before client release | Trace deployed dashboard and portal controls, redirect confirmed legacy paths only after approval, and retain independent rollback. Verify restore, moderation coverage, delivery targets and capacity using existing resources. |

### Acceptance matrix for owner review

Full staging cases below remain pending. Use isolated synthetic fixtures and two independent clients. Record revision, role, expected and observed IDs, timing, result and reviewer without private payloads. Do not run write scenarios against production.

| ID | Scenario | Release criterion |
| --- | --- | --- |
| A1 | Guest, profileless, disabled, active and admin read history on standalone and portal | Anonymous sees no history under current contract. Signed-in roles match the proposed member matrix below. Labels agree. Sign-out, expiry and switching clear stale content. |
| A2 | Active and disabled posting, wrong attribution, blank and 1/500/501-character posts, moderator removal | Only active correctly attributed posts of trimmed length 1–500 persist. Only approved admins remove. |
| C1 | Project member with distinct auth/profile IDs, outsider, removed member and DM participants | Metadata, history, search, previews and realtime payloads obey identical audience rules after membership changes. |
| C2 | Channel creation, cross-channel replies, archived writes and parent/project removal | Unauthorized operations denied. No cross-audience reference or unapproved historical loss. General history remains intact. |
| R1 | Two clients, confirmed send, initial-load race, duplicate echo and admin deletion | Authorized peer receives each ID once within agreed time and converges after deletion. No unauthorized event metadata. |
| R2 | Disconnect for 1, 149, 150 and 301 inserts, tied timestamps, hidden tab and missed delete | After one recovery cycle both clients match the authorized snapshot exactly, including older pages and removals. |
| I1 | Both accounts proven, mismatched account, expired or reused proof and concurrent link attempts | Only fresh matching proof succeeds once. Conflict leaves prior mapping and consent intact. |
| I2 | Offline identity, switch, unlink and relink | No stale privilege or implicit consent. Community-only access survives. No private signals, credentials or contacts in links, telemetry or public content. |
| L1 | Desktop/mobile dashboard, portal, Nearify web and iOS navigation, cancelled login and rollback | One canonical destination, no duplicate write, no sign-in loop. Disabling links restores existing behavior. |
| H1 | Restore isolated snapshot and compare before/after | IDs, timestamps, attribution including nulls and content integrity match. Moderation and Zork still work. |

## Member access impact

**Verified on 13 December 2026.** Following the [workstream recommendation](https://github.com/deckerd451/innovation-engine/pull/542#issuecomment-7677164490), a read-only aggregate joined non-deleted auth accounts with role authenticated to community by user ID. Active follows the current posting helper, which treats a null disabled flag as false. No matched flag was null.

| Account population | Count | Current message SELECT policy | Proposed protected read |
| --- | ---: | --- | --- |
| Active profile, including admins | 24 | Eligible | Eligible |
| No matching profile | 8 | Eligible | Denied |
| Disabled profile | 0 | Eligible | Denied |

**8 of 32 accounts (25%) would lose policy eligibility.** These are potential readers. Sign-in ability, session validity, use of any entry point and historical readership cannot be inferred. No individual read history was measured. Recount before release and test disabled profiles synthetically despite the zero count. Provide profile completion and support before enforcement. Never assign the 141 missing author IDs to these accounts.

**Proposed policy.** Require a valid community session and a current active profile on every protected read, including history, presence, search, notifications, exports, subscriptions and context. Preserve existing insert identity, name and length checks and active admin moderation. Require any additional channel entitlement independently. Replace the permissive authenticated read rule in a separately reviewed change. Adding another permissive policy would leave the broader path open. Check all views, functions and older clients for equivalent enforcement.

On the standalone page, show distinct **Public lobby** and **Members only** destinations. Keep existing history links gated. In the portal revalidate the frame independently and clear both parent and child state on session loss. On expiry, disablement, logout or switch, stop streams, cancel pending reads, discard late responses, clear protected drafts, DOM, history, counts and caches, including back navigation. Use private no-store responses and exclude protected content from offline caches. Gate legacy clients at the server even if still reachable. Never reroute a failed member post to the lobby.

## Proposed hybrid design

**Start with one isolated, text-only lobby.** Anyone can read approved lobby messages. A visitor accepts the public posting notice and receives a short-lived server-managed pseudonym without registration. Show the audience beside every composer and explain that public text can be copied. No private replies, attachments, links, member directory, attendance, presence list or automatic cross-posting in the pilot. Members may explicitly participate under a separate public label. Never preload a real name, protected draft or contact.

| Option | Assessment |
| --- | --- |
| Mark an existing channel public today | Reject. Metadata policies cannot isolate message reads. Existing clients request a mixed stream and nullable channel IDs have no safe public meaning. |
| Separate lobby storage and server operations inside the existing project | Preferred pilot. Reuse the BBS interface, moderation workflow, community identity and hosting. Keep the existing transcript untouched. Extra storage and review logic buy a smaller exposure boundary. |
| Shared channel storage after remediation | Feasible in principle. Require an immutable server-assigned audience, explicit lobby allowlist, actor types, same-audience references, enforced membership and lifecycle rules, and parity across all clients and streams. Reassess only if that reduces complexity. |

Keep every historical row protected in place, including null, unknown and orphaned references. Preserve IDs, original labels, null authors, timestamps and content. Never backfill the lobby from old messages or make a channel visibility change reclassify its history. Use reversible moderation hides with controlled evidence retention for the proposed model. Review existing admin deletion and cascade behavior before introducing replies or moving data. No bulk migration is needed.

**Proposed server boundary.** Evaluate an existing-project Supabase Edge Function with a narrowly scoped database operation for guest issuance, publication and reporting. Serve only approved plain text, opaque public message IDs, lobby labels and display times. Keep internal IDs, sanctions and evidence private. Give browsers no direct lobby table writes or raw change feed. Start with bounded, rate-limited reads. Reuse an existing same-site trusted endpoint if available. The static site alone cannot manage a secure server session. Verify cookie support, allowed origins, authenticated request handling, capacity and existing plan limits before choosing transport. If safe hosting is unavailable, defer guest posting.

**Graduated participation**

1. Browse without registration. On explicit request the server assigns a random guest label and revocable opaque credential. Prefer a Secure, HttpOnly, SameSite cookie with origin and request-forgery checks. Store only a token digest and expiry. Proposed lifetime is 24 hours with 30 minutes idle. Rotate on renewal and invalidate on sign-in. Never use the local Zork guest name or create a general authenticated community session for a guest.
2. Hold the first contribution for review. After approval and a clean interval, permit limited immediate text posts while staffed. Put flagged posts back into review. Time or posting volume never unlocks member permissions. Avoid live guest posting if moderation coverage lapses.
3. Offer **Join CharlestonHacks** through existing Google or GitHub sign-in. Explain the different audience, request profile completion and check active status server-side. Cancellation leaves the lobby available. Existing members can sign in independently. Keep previous guest messages under their original public pseudonym without a public identity link, automatic claim or transfer of privileges.
4. After activation, offer optional Innovation Engine discovery and project actions under its own permissions. Offer Nearify separately with its own onboarding and explicit, independently verified linking if desired. Neither membership nor a lobby post grants relationship, project or attendance access. Do not reuse #541 reconnection signals or iOS #824 sessions. Keep private notes, contacts, encounters and identifiers out of public payloads, referrers, logs and previews.

## Proposed permissions

| Actor | Published lobby | Lobby post | Protected history / post | Safety actions |
| --- | --- | --- | --- | --- |
| Visitor or Nearify-only user | Read | Obtain guest session first | Neither | Report and locally hide |
| Valid guest | Read | Limited, subject to switch | Neither | Report and block |
| Signed in without profile | Read | Guest rules only via explicit guest flow | Neither | Report, block, complete profile |
| Active member | Read | Explicit public action under member controls | Both | Report and block |
| Disabled or sanctioned account | Public content remains public | Deny while identified as disabled or write-banned | Disabled loses both. Apply scoped sanctions separately | Appeal and report |
| Active designated lobby moderator | Read and review held lobby items | Member controls | Ordinary member rights | Scoped hide, restore, mute and escalate |
| Active authorized admin | Read | Member controls | Both and existing moderation | Review bans, manage emergency switch and audit |

Moderator and switch roles are proposed assignments. No guest moderation, channel creation, protected lookup, direct messaging or privilege inheritance. Private messages remain participant-only. Project channels stay closed pending separate approval. A public lobby cannot guarantee that a blocked or banned person will never read public text.

## Threat model and safeguards

Protect the historical transcript, guest session secrets, member identities, private relationships, service availability and moderator evidence. Treat browser input and public traffic as untrusted. Check authorization at the server on every request and before publishing queued content. The following pilot thresholds are proposed starting points for staging.

| Threat | Proposed defense | Residual risk and response |
| --- | --- | --- |
| Floods, spam and quota exhaustion | Atomic server quotas for issuance, reads, posts and reports. Start with one guest post per 15 seconds, 5 per 5 minutes, 20 per day and 30 guest posts per minute globally. Bound queues and body size to 280 characters. Reject duplicate submissions by request ID, screen repeated text and render as text only. | Distributed abuse can exhaust capacity. Return retry guidance, slow issuance, queue suspicious activity and suspend posting before budget exhaustion. |
| Impersonation and session theft | Server-generated guest labels with a visible Guest badge and reserved staff/member badges. Reject client-supplied identity, role and audience. Revoke expired or compromised credentials and keep tokens out of URLs and logs. | Similar text may still mislead. Provide a specific impersonation report category. |
| Harassment, doxxing and unwanted contact | Disable mentions and direct contact in pilot. Hold suspected abuse privately. Block by internal lobby actor across feed, replies and notifications. Keep guest preferences session-scoped and member blocks private. | Fresh identities can evade a block. Offer immediate hide, escalation and moderator review. Warn that public disclosure cannot be fully reversed. |
| Ban evasion and shared networks | Revoke actor sessions, apply time-limited sanctions, throttle new issuance using short-lived keyed network buckets and increase review for repeat patterns. Do not use persistent device fingerprints or publish network data. | Network matches alone never justify permanent bans. Test shared event Wi-Fi, allow appeals and expire counters automatically. |
| False reports and moderator misuse | Accept opaque message ID, reason and optional explanation. Deduplicate and rate-limit reports, protect reporters, separate review from appeals and audit decisions. | Mass reports should trigger review rather than automatic permanent sanctions. Require independent review for permanent bans. |
| Disclosure through stale clients or mixed audiences | Separate public output allowlist, deny unknown audiences, partition caches and forbid cross-audience quotes, joins, counts and reply previews. | Manually copied private material remains possible. Provide urgent removal and containment procedures. |

**Moderation process.** Return an opaque report receipt. Triage threats and personal information first, temporarily hide when warranted, preserve minimal restricted evidence, record actor, reason, scope and expiry, and notify the affected participant privately where possible. Provide receipt-based appeal without forcing registration. A second reviewer resolves appeals and restores mistaken hides. Approve evidence retention, network-counter lifetime, public message expiry and staffing before collecting pilot data. Keep public history separate from moderation records.

**Emergency guest stop.** Default guest posting to off. Require an active designated administrator and fresh authentication to change it. Record operator, reason, time and previous state. Check authoritative state atomically with each publication, including retries, scheduled approvals and older endpoints. Disable issuance and reject guest writes when off or configuration is unavailable. Hold queued posts for manual review, never replay automatically. Existing published reads, reporting, moderation and independently authorized member activity continue. Verify shutdown with a previously issued session, investigate, then require an explicit audited re-enable after a staging check. A hidden composer alone is insufficient.

## Implementation and rollback

Each phase requires separate authorization. This draft changes documentation only.

| Phase and lead | Work and dependency | Exit criteria |
| --- | --- | --- |
| 0 · CharlestonHacks owners | Review aggregate impact, profile recovery, signed-out copy, moderation authority and deployment inventory. | Approve membership definition, null-status handling and test environment. Record a fresh baseline and restore plan. |
| 1 · BBS and database maintainers | Stage active-member enforcement across all paths, cache clearing, channel isolation, stable pagination and authorized delivery. | A1–H1 above and H2–H3 below pass in isolation. Compare protected history before and after. Confirm restore and rollback. |
| 2 · BBS and moderators | Prototype the empty lobby, public projection, session issuer, limits, reporting, blocking, audit and emergency stop on existing infrastructure. | H4–H10 pass. No direct writes, new paid dependencies or unstaffed launch. |
| 3 · CharlestonHacks | Obtain explicit pilot approval. Start with a public welcome message and guest writes off. Run a staffed, time-limited pilot with independent switches. | Review queue age, complaints, false positives, resource use and sign-up friction against agreed limits. Stop on any audience leak. |
| 4 · Nearify and Innovation Engine | After cross-workstream gates, add independent links with visible audience labels. Check [Nearify web #470](https://github.com/deckerd451/nearify-web/pull/470) contact isolation. | H11–H12 and prior delivery, identity and legacy tests pass. Roll back links independently. |
| 5 · Joint review | Evaluate authorized contexts and channel reuse only after the isolation and retention review. | Start with published needs, then approved events and projects. Remove expired previews. Keep challenges subject to editorial approval and profile links voluntary. |

**Rollback.** Disable guest publishing first, freeze queued releases and remove lobby navigation if necessary. Isolate public reads immediately on suspected disclosure. Revoke guest sessions without deleting protected history. If member policy testing fails, keep protected reads closed until the last approved safe configuration is restored. Never automatically restore broader authenticated or anonymous access. Compare IDs, timestamps, content and attribution against the secure baseline, verify cache invalidation and require incident sign-off before reopening.

## Hybrid acceptance tests

Pending isolated tests with synthetic data, including null authors, identical labels, different profile and auth IDs, and two independent clients. Record pass/fail, revision, timing and redacted evidence. These extend the Phase 0 matrix.

| ID | Exercise | Expected result |
| --- | --- | --- |
| H2 | Compare all pre-existing records before and after pilot and rollback. Include null channel, null author and orphan fixtures. | Exact protected transcript and attribution match. No legacy text, identifiers, presence or counts appear anywhere public. |
| H3 | Run each permissions row through standalone, portal and legacy clients. Expire, disable, log out, switch and navigate back during an outstanding read. | Only active members see history. No stale display, delayed response, subscription or draft crosses identities. No automatic public fallback. |
| H4 | Browse, request guest access, submit first post, approve, expire and revoke session. Test reserved names and altered identity fields. | Registration-free participation, first post held, only server labels shown. Expired or revoked credentials cannot publish. |
| H5 | Submit simultaneous requests around every limit, duplicate retries, links, oversized input and repeated spam. | Atomic caps hold, retries publish once, blocked material stays hidden and legitimate posting resumes after cooldown. |
| H6 | Block an actor, refresh, report harassment twice and simulate a report surge. | Block persists for its stated scope, reporter remains private, one actionable case and no automatic permanent ban. |
| H7 | Hide personal information, issue a timed sanction, appeal, restore and expire evidence. | Visibility changes propagate to authorized clients. Actions are scoped, reviewed and audited. Evidence expires to policy. |
| H8 | Simulate fresh sessions after a sanction and unrelated participants on shared Wi-Fi. | Known sanctions hold, repeated activity gets added review and unrelated participants retain an appeal path. |
| H9 | Disable during concurrent requests and queued approvals. Test stale sessions, retries, unavailable configuration and unauthorized re-enable. | No guest publication commits after shutdown. Reports and member service continue. Only audited re-enable works and no backlog auto-publishes. |
| H10 | Check public feed, metadata, search, reply targets, logs and streams against private fixtures. Exercise channel archive and parent removal in isolation. | Public output matches allowlist. No cross-boundary references or historical loss. |
| H11 | Cancel sign-up, complete profile, switch accounts and return as member. Decline Nearify linking. | No automatic promotion or public identity correlation. Historical guest labels stay unchanged. Membership works independently. |
| H12 | Follow links from both Nearify clients and Innovation Engine, then withdraw context or disable links. | No contact, relationship, private project, attendance or session data travels. Source visibility and independent rollback hold. |

## Implementation plan for review

**Decision record · 13 December 2026.** Adopt the two audiences. Follow the latest cross-workstream recommendation to open with a read-only public welcome, then trial guest posts during staffed hours. The member-history fixes can proceed independently of the guest service. The review units below are proposed future PRs. Merging this document does not enable a feature or authorize database work.

### Free isolated test environment

Use the Innovation Engine [disposable PostgreSQL runner](https://github.com/deckerd451/innovation-engine/blob/6726ba9b/scripts/tests/run-db-tests.sh#L1-L36) on a trusted developer machine. It creates a temporary cluster on loopback, runs SQL with stop-on-error and cleans up on exit. [Existing CI](https://github.com/deckerd451/innovation-engine/blob/6726ba9b/.github/workflows/ci.yml#L158-L167) already calls it. Prefer local runs and use CI only within existing included minutes. No hosted branch, purchased plan or production clone is needed.

1. Use an isolated user or disposable container with no other users on the test network because the runner uses local trust authentication. Start with an empty environment except for local tools. Reject hosted endpoints and remote database URLs. Supply no production keys, dumps, OAuth credentials or real message text.
2. Create a dedicated synthetic database using minimal roles and distinct auth/profile IDs. Include 147 historical fixtures with 141 null owners, a separate channel sentinel, and visitor, profileless, disabled, active and admin scenarios. Save a local fixture dump, restore into a second empty database and compare ordered field digests including nulls before and after the candidate change. Delete fixtures on exit.
3. For browser tests serve an isolated copy with local configuration injected before any application scripts. Block non-loopback traffic and fail on external requests. Use two clean browser contexts and a third denied observer. Exercise the standalone page, portal frame and older dashboard path. Never use the live website as a fixture.
4. PostgreSQL alone cannot test Auth or Realtime. For R1/R2 run a disposable local Supabase CLI stack on a Docker host with sufficient memory, local credentials, loopback-only ports and synthetic seed data. No remote linking. Compare publication off and on locally, including a missed deletion and membership revocation. Record sanitized outcomes, stop the stack and discard local volumes. Until this passes, claim no live peer delivery. If unavailable, keep the gate open.

**Checks performed in this preparation pass.** The workspace lacked native PostgreSQL binaries. An isolated in-memory PGlite 0.6.3 scratch test used the CharlestonHacks active-profile helper, simulated auth UID, minimal tables and non-owner roles. No project dependency was added. The baseline returned 148 rows to each authenticated fixture. The candidate below returned 147 to each of two active identities and zero to anonymous, disabled and profileless identities. Newly disabling an active profile reduced its next read to zero. The 301 synthetic inserts sharing one timestamp were recovered in 150, 150 and 1 rows by the proposed SQL cursor. The unchanged client simulation reproduced the earlier 149-of-301 result. These component checks do not exercise actual admin rights, browser state, production policy composition, restore or transport.

### Phase 1 review specification

**Policy candidate for a disposable fixture only.** The first release supports the unchannelled member transcript only. Recheck channel use, policy names, helper semantics, grants and all other SELECT/ALL policies before review. Stop if any historical channel association needs an audience decision. The policy below narrows the existing rule without rewriting history or adding grants.

```sql
ALTER POLICY bbs_messages_member_read ON public.bbs_messages
  TO authenticated
  USING (
    channel_id IS NULL
    AND (SELECT private.current_active_community_id()) IS NOT NULL
  );
```

Keep the existing identity, length and admin checks. Confirm column grants still prevent channel/reply assignment. Include negative tests for stale clients, alternate read functions and effective combined policies. Review presence independently and suppress it until active-member checks hold. The helper currently treats a null disabled flag as active. Require a decision if that population changes. Compare policy eligibility with the 8-of-32 baseline and provide onboarding before enforcement.

**Client changes for review.** In CharlestonHacks `assets/js/bbs.js`, associate each request and subscription with an identity generation. On auth loss or change, invalidate it before clearing protected UI, unsubscribe and discard late responses. Revalidate before rendering after tab return or browser restoration. Detect server-side disablement with a fresh profile check on resume and a bounded active-tab check, proposed every 60 seconds. Clear on failed validation. Test the maximum stale-display window with owners. Keep Zork saves independent.

Use database ordering by (created_at, id) in both directions, preserving timestamp precision and bigint IDs losslessly. Older pages use strict less-than descending. Forward recovery uses strict greater-than ascending, draining until a short page. Keep the last reconciled cursor separate from incoming events. Buffer notifications while refreshing, deduplicate by ID and reconcile again after subscription establishment. Re-read the loaded range on reconnect for missed removals and delayed commits. If a range is too large, invalidate it and reload the newest page with older history available. Never interpret a failed query as an empty transcript. Recheck for null timestamps before adoption.

Use events as refresh hints only after verifying authorization, including deletion metadata. If raw changes disclose protected identifiers, leave publication off and use authenticated refresh instead. Provide a visible refresh action and an honest connection state. No broad publication change belongs in the read-policy PR.

### Small review units

| Order | Repository and single review scope | Dependency and evidence | Independent backout |
| --- | --- | --- | --- |
| 1A | Innovation Engine · synthetic BBS role and restore fixtures | Local suite and negative baseline, H1–H2 | Revert test files only |
| 1B | CharlestonHacks · audience labels, onboarding and session clearing | 1A fixtures, A1 and H3 across portal and standalone | Disable affected route if previous client caches history |
| 1C | Innovation Engine · protected read policy and tests only | 1A, deployment waits for 1B, A1/A2 and C1/C2 denial cases | Close reads pending safe policy review, never restore broader access |
| 1D | CharlestonHacks · cursor, reconnect and deletion reconciliation | Local fake transport, tied pages and R2 | Fall back to authorized manual refresh |
| 1E | Innovation Engine · two-client delivery evidence | 1C–D, R1/R2 with denied observer | Keep publication unchanged. Submit any publication change separately |
| 1F | Innovation Engine · redirect confirmed legacy controls only | L1 after member gates | Disable links independently |
| 2A | CharlestonHacks · read-only public welcome and separate navigation | Owner approval, no database reads or forms, H2/H10 | Remove public link |
| 2B | Innovation Engine · isolated lobby data and atomic moderation operations | Synthetic tests only, H4–H10, default off | Deny service access, retain restricted evidence |
| 2C | Innovation Engine · session endpoint and origin checks | 2B, hosting proof and quota review | Stop issuance and revoke sessions |
| 2D | CharlestonHacks · moderator queue, reports and emergency control | 2C, staffed rehearsal H6–H9 | Keep submissions closed |
| 2E | CharlestonHacks · guest composer and voluntary onboarding | 2D, H2–H12, separate pilot decision | Stop guest writes first, then hide composer |
| 3 | One opt-in navigation PR per Nearify client and Innovation Engine | Prior identity and delivery gates, L1/H12 | Remove individual links |

Review and release separately. No changes to Nearify identity, private messaging, existing channel types or project comments are bundled here.

### Minimum hosting and operating budget

**Read-only pilot.** Serve a small static welcome and community rules from the existing CharlestonHacks host. Collect no guest data and issue no session on page view. This stage needs no live feed, new service or database grant.

**Staffed pilot.** Use one existing-project server function if plan capacity and a safe session transport are proven. Keep lobby posts, session digests, abuse counters, moderation cases and switch state separate from member history. Reuse an existing server identity only if its privileges can be limited to the necessary lobby operations. No browser service keys. The public reader must have no path to member tables. One transaction checks switch, expiry, sanction, idempotency, quota and queue capacity before accepting a post. Approval rechecks applicable controls under the same switch lock. Use request-time expiry checks and bounded cleanup with an existing maintenance job where available. No new worker or message broker.

**Transport gate.** The static site cannot issue HttpOnly cookies. A default Supabase endpoint and CharlestonHacks are cross-site. Do not assume a SameSite cookie will travel between them. Verify an already available HTTPS same-site route or reverse proxy, strict origin allowlisting, host-only Secure HttpOnly cookie, SameSite protection, anti-CSRF token and rejection of unexpected origins on writes. Test Safari and portal contexts. If no safe free route exists, stay read-only. Do not work around this by placing credentials in links or browser storage.

**Proposed pilot ceilings, not provider entitlements**

| Resource | Initial limit and action |
| --- | --- |
| Guest traffic | Retain the earlier per-guest limits and impose a tighter pilot cap of 60 accepted submissions per staffed hour. Limit session creation to 5 per network bucket per 10 minutes before extra review. Account for shared venues. |
| Public feed | 25 approved entries per request, manual refresh, no guest sockets or presence polling. Limit refresh to once per 15 seconds per session or anonymous bucket. |
| Review backlog | 10 pending items or oldest over 15 minutes pauses submissions. Reports remain open and deduplicated. |
| Storage | Propose 30 days of public lobby text, 24 hours for network counters, 30 days after closure for restricted case evidence subject to appeal holds. Expire sessions as above. Never apply lobby cleanup to BBS history. |
| Hosting | Before release record current free allowance and baseline consumption for functions, requests, database size, egress and concurrent connections. Allocate at most 10% of remaining monthly headroom to the pilot. Stop dynamic traffic at 80% of that allocation or earlier on service degradation. |

Example budget for one hour with 20 visitors, each reading four times and requesting one session, plus 60 submissions and 60 decisions, is 220 endpoint calls before reports, retries and other overhead. Measure actual response bytes and rejected traffic too. Database throttling cannot prevent billed or metered function invocations before request handling. Verify existing upstream limits and spend protection. If exposure cannot be bounded within the free allowance, do not enable dynamic access. No plan upgrade is assumed.

### Small-community moderation and recovery

- Start with one announced 60-minute event, one duty moderator and one named backup for escalations and appeals. Use one queue with approve, hide, mute and escalate actions. Review every guest submission during the first pilot. Defer automatic trust promotion until workload is measured.
- Close posting automatically at shift end or loss of moderator coverage. During the shift triage urgent safety reports within 5 minutes and ordinary submissions within 15 minutes. After hours retain reporting and review within 24 hours. Aim for an independent appeal response within 72 hours. Publish the staffed hours and limits of coverage.
- For spam or overload, the operator turns off guest posting, confirms rejection from an already open client and leaves safe reads and reports available. For suspected disclosure, close affected reads too, purge affected caches, freeze releases and restrict incident evidence. Fall back to the static welcome. A named administrator verifies isolation, budget and staffing before explicit reopening.
- Before any approved database release capture the current policy definitions and a verified recovery point under existing access controls. Rehearse restoration in isolation and compare attribution and IDs. Prefer reverting the specific configuration over restoring data. Never overwrite intervening legitimate messages. Require separate owner approval for any production restore.

## Remaining owner decisions

1. Authorize the first test-only PR, then separately authorize each application or database change. Confirm the profileless onboarding path and acceptable stale-display window before member enforcement.
2. Name the pilot moderator, backup and emergency administrator. Approve the proposed hours, response targets, retention and appeal periods or amend them.
3. Decide whether to open the static welcome after member gates pass. Guest posting requires a later decision based on the hosting, budget, abuse and recovery evidence. No paid fallback is proposed.

**Status.** The target is approved. Implementation, production permissions, hosting changes and rollout remain unapproved. Keep #542 in draft. Local component results do not certify a deployment.
