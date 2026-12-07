# Nearify permissions

Since migration `20261207d`, linking Nearify and sharing between the two products are separate. Each choice is the member's own, can be changed at any time in You → Connected apps → Nearify, and is enforced on the server.

| Choice | Column | What it allows | Default |
|---|---|---|---|
| Linked | `status` (`authorized`, `needs_reconfirmation`, `revoked`) | The two accounts are connected. Made in the Nearify app; Disconnect undoes it. | Set by linking |
| Use my profile to help me in Nearify | `use_context` | Recommendations, live signals, relationship enrichment and between-events intelligence are served to the member. | On |
| Share my Nearify activity here | `share_presence` | Event check-ins and live status are stored in Innovation Engine; the member sees People you met; the Daily Brief may use the member's own check-ins. Turning it off deletes the member's check-ins. | Off |
| Let Nearify show me to other members | `discoverable` | The member can appear in other members' recommendations, live signals, enrichment, between-events intelligence and People you met. | Off |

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

**RPCs for members:** `get_nearify_permissions()` and `set_nearify_permissions(p_share_presence, p_use_context, p_discoverable)`, where NULL leaves a choice unchanged and setting works only while linked. The helper `nearify_scope_allowed(community_id, scope)` is not executable by members.

**Not covered:** the service-role ingestion RPCs (`ingest_nearify_evidence_v2`, the deprecated `ingest_nearify_interaction`) have no caller today and do not check these choices. Add the checks before giving either one a caller.

**The Nearify iOS app** calls the same RPCs and gets empty results where a choice is off. It does not show the three choices yet; members set them in Innovation Engine.
