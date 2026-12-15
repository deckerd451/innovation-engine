# Clubhouse social interaction, Phase 1

**Status (15 Dec 2026): database applied to production with talk and reports OFF; Doug Hamilton designated as the initial moderator; awaiting the activation checkpoint.** A backup moderator is to be designated by the owner. Talk is not enabled for the community until separately approved after moderation coverage is confirmed and a supervised production test is completed.

The changes were made through these PRs:
- innovation-engine #550 (this repository): database, operations, tests.
- charlestonhacks.github.io #585: the Clubhouse pages, the moderation panel, the design and security review (`docs/clubhouse/social-phase1.md`).

## Approved design (owner, 14 Dec 2026)

- **Commands:** WAVE, WAVE TO name and SAY, between signed-in members who are visible in the same room. No guest messaging.
- **Refresh:** every 3 s during an active conversation, otherwise every 10 s.
- **Retention:**
  - ordinary messages are deleted after **10 minutes**;
  - reports are deleted **30 days after resolution**, and **after 90 days at most**.
- **Safety tools:**
  - **mute** is temporary (this tab, this visit);
  - **block** is permanent until the member unblocks.
- **Identity and cost:** existing member identities; no paid infrastructure.
- **Moderation owner:** the owner. **Backup:** a trusted CharlestonHacks administrator, to be designated.

## Release conditions requested by the owner, and the evidence

| # | Condition | Where it is met | Evidence |
|---|---|---|---|
| 1–3 | Minimal, protected moderation panel (pending reports, content, reasons, dismiss, remove, temporary silence); moderator authorization on the server | `/clubhouse/moderate/` (charlestonhacks #585) and the `clubhouse_social_moderation`, `_mod_reports`, `_mod_act` and `_mod_lift` functions. A moderator must be an active admin **and** listed in `private.clubhouse_social_moderators`. This is checked on every call, so losing the admin role ends access at once. | Integration: non-moderators, admins who aren't designated, and designated non-admins are all refused. E2E: a member opens the panel and sees nothing; the moderator removes a message and silences the sender, the message disappears from another member's screen, and the sender is told they're silenced; the moderator lifts the silence. Panel preview: content rendered as text; refuses to render inside a frame; usable on a phone. |
| 4 | Member-facing information on retention and reporting | `TALK RULES` / "How talking works" in the panel; a one-time note when talking first becomes possible; REAL; the report step itself | Unit tests check every approved fact in the text; e2e and preview tests check the note appears once. |
| 5 | Report retention and automatic deletion | `private.clubhouse_social_cleanup()`, run every minute by pg_cron (`clubhouse-social-cleanup`) | On the stack: real pg_cron deletes an expired message, a 91-day-old open report and a report resolved 31 days ago **by itself**, and keeps one resolved 29 days ago. Moderators see each report's deletion date. |
| 6 | Blocking, muting, reporting, account switching and moderation with several members at once | `scripts/tests/clubhouse-social/e2e.mjs`: five accounts in separate Chromium browsers (one iPhone-sized) on the real Clubhouse pages, against the local stack | See "Evidence". |
| 7 | Combined presence and messaging egress at 10, 25 and 50 visible visitors, including sustained conversation | `scripts/tests/clubhouse-social/load.mjs` | See "Egress". |
| 8 | Rate limits and the independent pause switch | Integration (each limit) and e2e (pause stops talk within one refresh while presence keeps working) | See "Evidence". |
| 9 | Final migration, rollback and deployment procedure | This document | — |

## Evidence

All of the following ran in CI (`clubhouse-social-integration.yml`) on a throwaway local Supabase stack: Postgres 17, the real Auth (GoTrue), the Data API behind Kong, and real pg_cron. Synthetic accounts only. Run of commit `9560843`: **all passed**.

- **Integration, 109 checks** (`scripts/tests/clubhouse-social/integration.mjs`):
  - **Switches:** both start off; the operator pre-check and verification pass on the stack.
  - **Access:** visitors are refused; the tables can't be reached through the Data API.
  - **Same room only:** you receive only what is said after you entered; nothing from before.
  - **Tabs:** a tab that isn't the one shown can't post.
  - **Text:** cleaning of bidi, zero-width, ◇, ● and newlines; the 280-character limit.
  - **Limits:** every rate limit (5 per 15 s, 40 per 5 min, duplicates, 60 per room-minute, 6 waves per minute, 30 s per wave target).
  - **Wave targets:** resolved within the room; absent, unknown, self and blocked all get the same answer.
  - **Receipts:** forged and other members' receipts are refused.
  - **Blocks:** both directions and silent.
  - **Reports:** off until enabled; one per message per reporter; 10 per day.
  - **Moderation:** moderator authorization; remove, silence and lift; every report of one message resolved together; losing the admin role ends access.
  - **Operator scripts:** they refuse to turn talk or reports on without moderation; pausing mid-conversation leaves presence working.
  - **Eligibility:** hidden, disabled and signed-out accounts are refused at once.
  - **Retention:** nothing older than 2 minutes is delivered; real pg_cron deletes expired messages and reports by itself.
  - **Paging:** 30 messages per answer, with the cursor paging the rest.
- **End to end, 34 checks** (`e2e.mjs`). Five accounts (four members and a moderator) in separate Chromium browsers, one emulating an iPhone 13, on the real Clubhouse pages from charlestonhacks.github.io #585:
  - SAY, the SAY… chip on the phone, and WAVE TO ("to you" is highlighted);
  - a 3 s refresh while talking;
  - another room doesn't hear, and walking back doesn't reveal what was said;
  - MUTE in one tab only;
  - BLOCK both ways from the phone's ⋯ menu;
  - a report through the menu, with the retention text shown;
  - a non-moderator sees nothing on the panel;
  - the moderator removes a message and silences the sender: the line leaves the other member's screen and the sender is told; then the silence is lifted;
  - signing out clears the window, and a different account in the same browser sees none of it and inherits no blocks;
  - hiding clears the window;
  - the pause switch removes the talk controls within one refresh while presence keeps listing who is here;
  - nothing in saved adventures, and no page errors.
- **Rollback:** after all of the above, the rollback removes every social object and leaves the 5 presence functions.

**Function fingerprint** (verify row 12) for the reviewed migration: **`0f532b85d8f4567f374edc848d2322f6`**. It is computed from the function source text, so it doesn't depend on the Postgres version.

## Egress

Measured by `load.mjs` in CI (run of `9560843`). Each simulated visitor behaves exactly like the browser: `clubhouse_social_sync` every 10 s, or every 3 s during a conversation (a message in the last minute, and others present), with `p_known` and `p_after`. Senders sync at once after sending.

- **Quiet:** visitors are spread over the 7 rooms and nobody talks.
- **Conversation:** in every room with two or more people, someone says something every ~4 s for the whole run. That is busy, sustained talk in all rooms at once, the worst realistic case.

Egress is response bodies plus headers, the uncompressed planning figure (Supabase doesn't document whether compression reduces billed bytes). Headers measured on the local gateway averaged 350 B per response; production's may be somewhat larger.

| Visible | Scenario | Requests / visitor / min | Egress per visitor-hour (raw / gzip) | p95 latency | Delivered | Delivery time p50 / p95 | Errors or refusals |
|---|---|---|---|---|---|---|---|
| 10 | quiet | 5.4 (6 at steady state) | 176 / 163 KB | 14 ms | — | — | none |
| 10 | conversation | 20.0 | 706 / 625 KB | 5 ms | 100% | 1.4 / 3.0 s | none |
| 25 | quiet | 5.4 | 179 / 164 KB | 14 ms | — | — | none |
| 25 | conversation | 24.3 | 928 / 797 KB | 5 ms | 100% | 1.6 / 3.0 s | none |
| 50 | quiet | 5.4 | 184 / 165 KB | 14 ms | — | — | none |
| 50 | conversation | 20.9 | 850 / 713 KB | 3 ms | 100% | 1.6 / 3.0 s | none |

Quiet rates are slightly below 6 per minute because simulated tabs start at random within the first 10 s; the monthly figures below scale them up by 11%.

**What it means against the free plan.** This organization is on the free plan: 5 GB of egress a month for the whole organization, never billed. Talk can't create a bill, but it shares the 5 GB with everything else.

Assuming 4 hours a day for 30 days:

| Visible | Quiet the whole time | Talking ¼ of the time | Busy talk in every room the whole time |
|---|---|---|---|
| 10 | 0.22 GB | 0.37 GB | 0.81 GB |
| 25 | 0.57 GB | 1.09 GB | 2.66 GB |
| 50 | 1.17 GB | 2.09 GB | **4.86 GB** |

- **Quiet:** social adds almost nothing to presence. The quiet figures match the presence measurements from 14 Dec.
- **During a conversation:** traffic rises about 4× because of the 3 s refresh, as approved.
- **The extreme case:** 50 people chatting busily in every room for 4 hours every day would use nearly the whole organization quota.

**Mitigations available without new infrastructure:**
- **Watch usage weekly** (see "Monitoring").
- **Pause talk** if the organization passes 60% of the quota by mid-month (`ops/clubhouse_social_pause.sql`).
- **Lengthen the active-conversation refresh** from 3 s to 5 s: one line, `FAST_MS` in `clubhouse/social.js`; about −35% during conversations.

**Load on the database** is negligible: p95 latency 3–14 ms, with no errors and no refusals throughout.

## Release procedure (owner, by hand)

**Order:** database (switches off) → moderators → site → moderator check → reports on → talk on → two-member check. The site is safe in either order: without the new functions it falls back to the presence sync, and with talk switched off it shows nothing new.

1. **Pre-check (read-only).** Run `supabase/sql/diagnostics/clubhouse_social_precheck.sql` in project `mqbsjlgnsirqsmfnreqd`. All 7 rows must say `pass = true`.
2. **Apply** `supabase/sql/migrations/20261216_clubhouse_social.sql` as one run. It is transactional and re-runnable, and leaves **talk and reports switched off**. The file is plain ASCII with no backslash escapes (the text-cleaning character classes are built with `chr()`), so no transport can rewrite it; step 3 still checks.
3. **Verify (read-only).** Run `supabase/sql/diagnostics/clubhouse_social_verify.sql`.
   - Rows 1–10 must say `pass = true`. Row 7 proves the text-cleaning escapes survived the transport.
   - Row 12's fingerprint must equal the value for the reviewed file (`0f532b85d8f4567f374edc848d2322f6`). If it differs, run the rollback and apply again.
   - After 2 minutes, `clubhouse_social_monitor.sql` should show the cleanup job `succeeded`.
4. **Designate moderators.** Edit the email in `supabase/sql/ops/clubhouse_social_moderator_add.sql` and run it for the owner, then for the backup administrator once named. Each must already be an active admin.
5. **Deploy the site.** Mark charlestonhacks.github.io #585 ready and merge; Pages deploys it. Run the "Clubhouse release smoke test" workflow (stage `released`). With talk off, members see no change.
6. **Moderator check.** Sign in at https://charlestonhacks.com/clubhouse/, then open https://charlestonhacks.com/clubhouse/moderate/.
   - The panel must show "Talk: off · Reports: off · 0 open" and the moderators.
   - A non-moderator account must see "isn't one".
7. **Reports on:** `ops/clubhouse_social_reports_on.sql`. It refuses unless a moderator exists.
8. **Talk on:** `ops/clubhouse_social_resume.sql`. It refuses unless reports are on and a moderator exists.
9. **Two-member check.** Use two accounts (for example the owner and Descartes) in the same room, both pressing "Appear to members here". Check:
   - SAY, WAVE and WAVE TO;
   - a message from another room is not seen;
   - TALK RULES;
   - report a test message, then dismiss it in the panel;
   - BLOCK and UNBLOCK;
   - Hide me clears the window.
10. **Watch** daily in the first week (see "Monitoring").

## Pausing and rollback

| Need | Do this | Effect |
|---|---|---|
| Stop talk now, keep presence | `ops/clubhouse_social_pause.sql` | Messages in transit are deleted. Talk controls disappear within one refresh (≤ 10 s). Presence and the game are untouched. Reports and blocks stay. |
| Turn talk back on | `ops/clubhouse_social_resume.sql` | Refuses unless moderation is operational. |
| Stop new reports | `UPDATE private.clubhouse_social_switch SET reports_enabled = false;` | Members are told reporting isn't on. Pause talk too, since talk shouldn't run without reporting. |
| Remove a moderator | `ops/clubhouse_social_moderator_remove.sql`, or remove their admin role | Takes effect on their next call. |
| Hide talk in the browser | Set `SOCIAL_ENABLED = false` in `clubhouse/presence-ui.js` and deploy | The browser goes back to the presence sync alone. |
| Remove everything | `supabase/sql/rollback/20261216_clubhouse_social_rollback.sql` | Drops every social object, including blocks and reports, which is consistent with the retention policy. Presence is untouched; the browser falls back on its own. CI checks this. |
| Pause presence too | `ops/clubhouse_presence_pause.sql` | Stops both. |

## Monitoring (existing tools only)

| What | Where | How often | Act when |
|---|---|---|---|
| Open reports | The panel (moderators) | Daily (owner; backup when the owner is away) | Any open report older than a day. |
| Messages in transit, senders, open reports, silences, blocks, cleanup job (counts only) | `diagnostics/clubhouse_social_monitor.sql` | Daily in week 1, then weekly | The cleanup job is not `succeeded`, or messages in transit stay above ~1,000. |
| Egress | Supabase dashboard → Organization → Usage | Weekly | See "Egress" for expected use. If the organization passes 60% of the 5 GB by mid-month, pause talk. |
| Presence | `diagnostics/clubhouse_presence_monitor.sql` | As before | As before. |
