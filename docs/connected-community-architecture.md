# CharlestonHacks connected community architecture

**Draft for cross-team review · 13 December 2026**

**Recommendation.** Keep CharlestonHacks in charge of community identity, culture and moderation. Use its existing BBS for shared conversations. Start with a link from Nearify and Innovation Engine to [community chat](https://charlestonhacks.com/bbs.html). Members can participate without linking a Nearify account. Resolve audience and delivery discrepancies before promoting the chat.

## Evidence and limits

The assessment used repository source, recent development history and read-only schema, grant, policy, function and publication metadata from the Innovation Engine Supabase project. No personal records were inspected. Source references identify review snapshots. Deployment parity, end-to-end behavior, actual channel use, backups, capacity and the live Nearify database remain unverified. Recheck these findings against the release candidates.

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
