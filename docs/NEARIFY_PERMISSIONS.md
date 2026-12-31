# Nearify permissions

Since migration `20261207d`, linking Nearify and sharing between the two products are separate. Each choice is the member's own, can be changed at any time in You → Connected apps → Nearify, and is enforced on the server.

| Choice | Column | What it allows | Default |
|---|---|---|---|
| Linked | `status` (`authorized`, `needs_reconfirmation`, `revoked`) | The two accounts are connected. Made in the Nearify app; Disconnect undoes it. | Set by linking |
| Use my profile to help me in Nearify | `use_context` | Recommendations, live signals, relationship enrichment and between-events intelligence are served to the member. | On |
| Share my Nearify activity here | `share_presence` | Event check-ins and live status are stored in Innovation Engine; the member sees People you met; the Daily Brief may use the member's own check-ins. Turning it off deletes the member's check-ins. | Off |
| Let Nearify show me to other members | `discoverable` | The member can appear in other members' recommendations, live signals, enrichment, between-events intelligence and People you met. | Off |
| Use my relationship context in Innovation Engine | `share_relationship_context` | Sends a private, derived snapshot of shared event context, shared interests, encounter count, connection state and conversation existence to the member's own Innovation Engine account. Never includes notes, contact details, names, avatars or message content. Other people must independently be linked, authorized and discoverable. | Off |

`choices_confirmed_at` is empty until the member chooses; You then opens the Nearify row and says nothing more is shared until they do.

**Defaults.** Links that existed before `20261207d`, a new link, and a link made again after Disconnect all start with only "Use my profile" on. Re-linking an active link keeps the member's choices.

**Where each choice is checked** (all on the server):

| Function | Viewer needs | Others need |
|---|---|---|
| `ingest_nearify_event_presence`, `set_nearify_event_live_presence` | linked (`authorized`) and `share_presence` | — |
| `get_nearify_event_recommendations` | not revoked, `use_context` and `share_presence` | `authorized` and `discoverable` |
| `get_nearify_live_attendee_signals`, `get_nearify_relationship_enrichment` | not revoked and `use_context` | `authorized` and `discoverable` |
| `get_nearify_between_intelligence` | `authorized` and `use_context` | `authorized` and `discoverable` |
| `get_nearify_event_peers` (People you met) | not revoked and `share_presence` | `authorized` and `discoverable` |
| `interaction_edges` direct reads, `promote_edge_to_connection` (20261210) | not revoked and `share_presence` (same helper: `nearify_encounter_visible`) | `authorized` and `discoverable`; hidden members only to accepted connections |

**RPCs for members:** `get_nearify_permissions()` and `set_nearify_permissions(p_share_presence, p_use_context, p_discoverable, p_share_relationship_context)`, where NULL leaves a choice unchanged and setting works only while linked. The helper `nearify_scope_allowed(community_id, scope)` is not executable by members.

**Not covered:** the service-role ingestion RPCs (`ingest_nearify_evidence_v2`, the deprecated `ingest_nearify_interaction`) have no caller today and do not check these choices. Add the checks before giving either one a caller.

**The Nearify iOS app** calls the same RPCs and gets empty results where a choice is off. It does not show the three choices yet; members set them in Innovation Engine.

## Encounter records (20261210)

- **Reading:** a member reads an encounter row only under People you met's rule, through `nearify_encounter_visible(from, to)`. Signed-out visitors have no access to the table.
- **Writing:** members can't insert or edit rows. Ignoring or blocking goes through `dismiss_interaction_edge(edge_id, 'ignored' | 'blocked')`. Either participant can always dismiss, even after disconnecting, and blocked is final.
- **Bluetooth proximity:** `infer_ble_edges` is service-role only. No consent exists yet for proximity inference. Restoring it needs a consent choice of its own and a separate approval.
- **Beacon presence:** `upsert_presence_ping` stores pings against the signed-in account's own profile only. It never matches by email and never creates a profile.
- **Not decided:** how long encounters and check-ins are kept, and whether one participant disconnecting deletes a shared encounter. Until that's decided, rows stay; they are hidden by the rules above.

## The day after an event (Daily Brief and Inbox)

- **Source:** `get_nearify_event_peers()` (People you met), so the same choices apply on the server. Nothing new is read.
- **What the member sees:** one row in Inbox, Waiting on you, for someone met in the last 7 days: "You met Bo K. at Show & Tell." If the member's own open request matches a skill the person lists, it adds "They list React, which you asked for (not verified)." At most two rows, after anything others are waiting on.
- **Actions:** Connect sends an ordinary request the other person must accept. Not now sets the person aside, on this device.
- **Left out:** existing connections, requests either way, and anyone set aside.
- **Evidence:** a meeting is `observed_participation` with permission basis `people_you_met_rule`. It ranks a suggestion; it never feeds capability, reputation or contribution.

## Event follow-through report

`supabase/sql/reports/nearify_event_outcomes.sql` is a read-only report run in the SQL editor. No grants and no UI. Per event it counts RSVPs still held (a commitment, not attendance: the data keeps no record of who actually checked in), members who met anyone, pairs who met, pairs already connected, new requests and new connections within 30 days, HPOE invitations within 30 days, and joint confirmations within 30 days by their own time (`jointly_confirmed_at`, from 20261205). Confirmations without a time are reported as timing unknown. Events where fewer than 5 members met anyone show no counts. A request or collaboration after meeting is a sequence, not proof the meeting caused it.

## "Did meeting at <event> lead to this?" (HPOE, 20261210c)

Once both members of an HPOE collaboration confirm their first action, each is asked privately: "You two met at Show & Tell. Did meeting there lead to this collaboration?" They answer Yes or No.

- **When it's asked** (decided by the server):
  - they met at an identified Nearify event before the collaboration was created, and the encounter isn't blocked;
  - the encounter passes People you met's rule for the person being asked (`nearify_encounter_visible`): they share their Nearify activity, and the other person is authorized and discoverable;
  - both are in the HPOE audience.
- **Privacy:** each answer is private to the member who gave it and can be changed. It's never shown to the other person or used to rank anyone.
- **Lifecycle:** removing the collaboration deletes the answers. Disconnecting Nearify or leaving the audience withdraws the question.
- **Event report:** `collaborations_both_say_meeting_led` counts collaborations where both people said yes about that event; each answer stores the event it was about. It's the only count in the report that speaks to cause, and it's the pair's own report.


## Private relationship context (20261212)

The fourth choice is independent of event check-in sharing. When enabled, Nearify automatically sends a bounded snapshot after its existing relationship-memory refresh. Innovation Engine stores it privately for the linked member only; it is not a public profile, feed item, or candidate-side signal.

The snapshot contains only derived facts: counterpart Nearify profile ID, encounter count, accepted/pending connection state, up to five shared event labels, up to ten shared interests, first/last encounter dates, and whether a conversation exists. It excludes names, photos, phone/email, personal notes, message text, self-reported talk notes, raw encounter rows and exact overlap duration.

The server resolves the owner from `auth.uid()`, requires the owner's active link and opt-in, and stores only counterparts whose own Nearify link is authorized and whose `discoverable` choice is on. Unknown, hidden, unlinked or non-discoverable counterparts are omitted. Turning the choice off deletes the stored projection immediately. Disconnect also cascades the owner row through the existing community identity lifecycle. A later non-empty sync replaces the snapshot atomically. Nearify does not send an empty snapshot after an empty/possibly partial refresh, so the last snapshot remains until a later non-empty refresh or explicit opt-out/disconnect.
