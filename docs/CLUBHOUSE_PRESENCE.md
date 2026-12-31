# Clubhouse presence registry

**Status (2026-12-14): applied to production and released.** The owner approved release commits innovation-engine `790ad36` and charlestonhacks.github.io `52a1d5f`. The release ran in runbook order:

1. **Pre-check.** All 10 rows passed.
2. **Migrations applied** to project `mqbsjlgnsirqsmfnreqd` and recorded in its migration history: `20261215_clubhouse_presence_registry` (23:11 UTC), then `20261215b_clubhouse_presence_cleanup_job` (23:12 UTC).
3. **Verification.** All 9 rows passed. All five function bodies match the files at `790ad36` (md5 of each body). The cleanup job command matches. pg_cron 1.6.4 is in `pg_catalog`, and `clubhouse-presence-cleanup` is the only job; its first run succeeded.
4. **Pause and resume** were exercised in production. The monitor reported `PAUSED`, then the switch was set back to `enabled`.
5. **Site deployed.** charlestonhacks.github.io#581 was squash-merged as `4c783a5` and deployed by Pages.
6. **Release smoke test** (stage `released`) passed. A signed-out browser check confirmed the visitor view and gameplay are unchanged.

One transport correction during the release: the migration tool turned most of the `\uXXXX` escapes in `private.clubhouse_presence_named(text)` into literal characters (an equivalent character class). The function was immediately re-created with the exact reviewed text, built server-side with `chr(92)`, and now matches the file byte for byte (body md5 `47ea3405bc80d4a4e601ca06c08c657d`). Its grants were unchanged.

The Supabase security advisor lists the intended findings only:
- RLS without policies on the two private tables;
- the two `SECURITY DEFINER` functions executable by `authenticated`.

Known limitation: the monitor's "sync calls" line counts any statement mentioning `clubhouse_presence_sync`, including operator catalog queries. Treat it as approximate until it is filtered.

## What members get

The owner approved this behaviour on 14 Dec 2026:
- **Consent.** Explicit opt-in, off by default, and per account. Members see a "Appear to members here" button in the Clubhouse panel.
- **Names.** Verified profile names, shown **only to members in the same room**. Every other room is reported as a head count. This is enforced in the database, not in the browser.
- **Timing.** The browser refreshes every 10 s while visible, active and in the foreground. Each sync is a 90 s lease, and the browser leaves after 5 minutes without interaction.
- **Capacity.** At most **50 visible tabs** in the whole Clubhouse. Anyone refused keeps playing invisibly, and their browser stops polling.
- **Tabs.** A member with several tabs is counted once, in the room they entered most recently.
- **Not included.** No history, no Realtime and no paid infrastructure. Expired rows are removed every minute.

## How it works

| Piece | What it does |
| --- | --- |
| `private.clubhouse_presence` (UNLOGGED) | One row per visible tab: session id, member id, room, when the tab entered that room, last seen, lease expiry. It stores no names. Clients get no grants, and RLS is on with no policies. Being unlogged, it never reaches WAL, replicas, PITR or physical backups. |
| `public.clubhouse_presence_sync(session, room, known_tag)` | **The one request.** It renews the lease and returns `{room, people, counts}`: `room` is where the caller is shown, `people` holds the names of members shown in that room with the caller first, and `counts` gives members per room. If nothing changed since the caller's last tag, it returns `{unchanged: true}` (91 bytes). It skips the write while the lease has ≥ 60 s left. |
| `public.clubhouse_presence_leave(session)` | Removes one tab, or every tab of the caller when the session is null. It works for disabled accounts too. |
| `private.clubhouse_presence_cleanup()` + pg_cron job `clubhouse-presence-cleanup` | Every minute it deletes expired rows and trims the job's own run history to a day. It is a backstop: expired rows are never named or counted, and every sync removes them. |
| `private.clubhouse_presence_member()`, `private.clubhouse_presence_named(text)` | These decide eligibility: an active, directory-visible member with a completed profile and a non-blank name (the same rule as the BBS, #548), calling with a **live Auth session**. |
| `private.clubhouse_presence_switch` | One row (`enabled`). This is the operator pause; see "Disabling presence". |

**Room-scoped names, server-side.** A response carries names only for the room the caller is *shown* in. Asking for another room moves the caller there, visibly, before any names come back, so nobody can read a room without appearing in it. A tab that isn't the member's most recent one is told where they are shown and gets only that room's names.

**Identity.** The member comes only from the JWT, through the deployed `private.current_active_community_id()`, and the browser never sends a name. Names are read live from `public.community`, so a disabled, hidden or renamed member is reflected on every viewer's next sync.

## Evidence

### Throwaway PostgreSQL (`db-authz` CI job → `run-clubhouse-presence.sh`)

Everything passes on a throwaway PostgreSQL. The suite asserts:
- it fails before the migration is applied;
- the fixture helper is byte-identical to production's (md5 read-only, 14 Dec);
- no existing object, grant, policy, publication or default privilege changes (catalog hash), and the rollback restores that hash exactly;
- names appear only in the caller's room, with counts elsewhere, and no other room's name appears anywhere in a response;
- names are only readable by being shown in that room;
- one member is shown once across tabs, in the room entered last, and lease renewals don't move them;
- caps of 5 tabs per member (also under 10 parallel first syncs) and **50 in total**; refused callers receive nothing;
- expiry with no cleanup job;
- disabled, hidden, renamed and deleted members;
- sign-out and account switching;
- dump exclusion and restore of expired rows.

Four deliberate defects each made the suite fail: room filtering removed, capacity at 200, `entered_at` not updated, and ordering by `seen_at`.

Response sizes from the suite:
- 50 visible across 7 rooms: **395 bytes**;
- 50 visible in one room (the worst case): **1,326 bytes**.

### Throwaway local Supabase stack (workflow `clubhouse-presence-integration`)

The workflow runs on the GitHub runner with Supabase CLI 3.6.0, Postgres 17.12, GoTrue, PostgREST, Realtime and pg_cron. It uses no secrets and connects to no project. On head `d45bb99`, **51 of 51 checks passed.**

| Measured on the real stack | Result |
| --- | --- |
| Tokens signed with the wrong key, unsigned, or edited to claim another member | 401; no row written |
| A member on the roof | Sees the lounge only as a count; the lounge member's name appears nowhere in the response |
| Walking into the lounge | Both members see each other by name on their next sync |
| Table through the Data API; a `list` endpoint; a `p_name` parameter | Not reachable / doesn't exist |
| A disabled member, as seen by others | Gone from names and counts on the next sync (3 ms after the change) |
| A disabled member's own sync | Refused immediately; they can still `leave` |
| Lease lapse after the last sync | **90.2 s** |
| pg_cron removing expired rows with no traffic | **48.6 s** |
| A failing job | Shows as `failed` in the monitoring query. Expired rows are never named or counted, and syncs remove them. Reapplying 20261215b repairs the job. |
| 100 visitors arriving together | Exactly 50 visible. Each refused visitor made one request and stopped. |
| Realtime messages and publications | Unchanged |
| Rollback, then reapply on the stack | Both work |

### Load and egress, revised architecture

Each visible visitor syncs every 10 s; about 3% of syncs change room. Supabase bills Data API responses as egress, and it doesn't document whether gateway compression reduces the billed bytes, so the uncompressed figure is the planning number.

| Scenario | Visible | Requests/h | Unchanged | Mean body | Largest response | p95 | DB/sync | DB time/s | Egress/h | (gzip bodies) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 10 across rooms | 10 | 3,600 | 48% | 160 B | 249 B | 16 ms | 0.71 ms | 0.7 ms | **1.8 MB** | 1.8 MB |
| 25 across rooms | 25 | 9,000 | 35% | 208 B | 319 B | 14 ms | 0.74 ms | 1.9 ms | **5.0 MB** | 4.6 MB |
| 50 across rooms | 50 | 18,000 | 12% | 314 B | 406 B | 12 ms | 0.81 ms | 4.0 ms | **12.0 MB** | 9.7 MB |
| **50 in one room (worst case)** | 50 | 18,000 | 23% | 657 B | 1,110 B | 4 ms | 0.84 ms | 4.2 ms | **18.1 MB** | 9.9 MB |
| 100 arrive, 50 refused | 50 | 19,500 | 32% | 247 B | 421 B | 13 ms | 1.01 ms | 5.5 ms | **11.6 MB** | 10.0 MB |

Compared with the previous design, 50 visible spread across rooms dropped from 29 MB/h to 12 MB/h. The capacity limit puts a ceiling on the worst case at about **18 MB/h**, where 100 visible previously used 120 MB/h. Response headers (about 350 B per request) are now most of the traffic at small sizes.

The free plan includes 5 GB a month for the organization. At 4 hours a day for a month:
- 10 visible: about 0.22 GB;
- 25 visible: about 0.6 GB;
- 50 visible: about 1.4 GB;
- 50 in one room the whole time: about 2.2 GB.

Database load is negligible: under 1% of one core at capacity.

### Adaptive refresh study

The study used 14 visitors over 7 rooms (a quiet evening) and about 1% room changes. A probe member joined an occupied room every 15 s and stayed 40 s; each policy ran for 300 s. "Noticed" is how long the members already in that room took to see the arrival.

| Policy | Requests per visitor-hour | Egress/h (14 visitors) | Arrival noticed p50 / p95 / max | Departure p50 / p95 |
| --- | --- | --- | --- | --- |
| Fixed 10 s (current) | 360 | 2.86 MB | 5.0 / 9.4 / 10.0 s | 5.0 / 9.4 s |
| Back off to 20/30 s after 3/6 unchanged replies | 360 (no effect) | 2.89 MB | 4.4 / 9.3 / 9.3 s | 4.3 / 9.3 s |
| 30 s while alone in the room | 339 (−6%) | 2.76 MB | 4.3 / 7.9 / **14.3 s** | 4.3 / 7.9 s |
| Both | 319 (−11%) | 2.58 MB | 5.0 / 9.4 / 9.4 s | 5.0 / 9.4 s |

**Finding.** Backing off after unchanged replies saves nothing. Room counts change whenever anyone anywhere moves, so replies are rarely unchanged several times in a row. Slowing down while alone saves 6–11%, and its cost is that a member sitting alone may notice a newcomer up to 30 s late. The newcomer still sees them at once.

The savings are small because about 350 B of headers come with every request regardless of the interval. The samples are small (28–38 viewer pairs per policy), so the delays are indicative.

**Recommendation:** keep the fixed 10 s. If egress ever approaches the budget, "30 s while alone" is the variant worth enabling first.

## Sign-out: kept tokens stop working at once

A Supabase access token is a signed JWT that stays valid until it expires (≤ 1 h). Sign-out only revokes the session. Every presence request therefore also checks that the token's `session_id` claim is still a row in `auth.sessions`, for the same user and before its `not_after`. Auth deletes that row at sign-out, so presence refuses the kept token on the very next request.

This is closed **without project-wide changes**:
- it is one primary-key lookup inside `clubhouse_presence_sync`;
- the function runs as `postgres`, which can already read `auth.sessions` (pre-check row 8);
- no Auth setting, JWT expiry or hook changes.

Evidence:
- **DB suite.** Ended, foreign, missing and expired sessions are refused, and an ended session can still `leave`.
- **Stack.** After a real logout, the kept token got 401/403 immediately. A token refresh keeps the same `session_id`, so presence continues normally.

`leave` deliberately does not require a live session, so a signed-out tab can still remove its own row. It can only delete the caller's own rows.

What remains:
- **Within a live session**, a token is honoured as before. That is the member themselves.
- **Disabling or hiding a profile** takes effect on the next request regardless.

## Backups

- **Physical backups, PITR and replicas.** The table is UNLOGGED, so its rows aren't in WAL and are emptied on restore.
- **Logical dumps** include unlogged table data by default, which the suite confirms. Always exclude it:
  - `pg_dump ... --exclude-table-data=private.clubhouse_presence` (or `--no-unlogged-table-data`)
  - `supabase db dump --data-only -x private.clubhouse_presence`

  The table comment repeats this.
- **Supabase's managed logical backups can't be configured from here.** Any rows they capture hold ids, rooms and times, no names, and those leases have expired before any restore. A restored expired row is never shown and is removed by the next sync (tested).

## Review notes

| Case | Behaviour |
| --- | --- |
| Multiple tabs | Each tab has its own session id. The member is counted once and shown in the room entered last; renewals don't move them. The 6th tab is refused. |
| Account switching | The browser turns consent off, rotates the session id and requires the new account to opt in. The server refuses a live session id owned by another member. The old row lapses within 90 s. |
| Sign-out | Covered in the section above. |
| Disabled membership | Removed from names and counts for everyone on the next sync. Their own sync is refused, and `leave` still works. |
| Reconnects | The browser pauses while offline or hidden and syncs at once on return. Gaps under 90 s keep the row; errors back off 10/20/40/60 s. |
| Impersonation | Identity and names come only from the JWT and the profile. Session ids are bound to their owner. Forged or edited tokens get 401, and a `p_name` argument doesn't exist. |
| Room enumeration | Reading a room's names requires appearing there. Someone could walk room to room, but they would be visibly shown in each room they read. |
| Capacity | 50 tabs. Refused visitors receive no names or counts, keep playing and stop polling; "Try again" retries once. |
| Cleanup-job failure | Expired rows are never named or counted, and syncs remove them. The failure shows in the monitoring query; reapplying 20261215b repairs the job. |
| Emergency pause | See "Disabling presence without touching gameplay". |

## Security and privacy review (release candidate)

| Area | Finding | Status |
| --- | --- | --- |
| Authorization | Both functions are executable by `authenticated` only, never `anon`. Identity comes only from the JWT plus a live session; session ids are bound to their owner. Tables have no client grants; RLS is on with no policies. | Verified: suite, stack and `verify.sql` |
| Room filtering | Names are returned only for the room the caller is shown in. Reading a room means appearing in it, and no other room's name appears anywhere in a response. | Verified: suite (4 mutations caught) and stack |
| Consent | Off by default, per account and per page load. Nothing is sent before the button; switching accounts ends consent and rotates the session id. | Verified: browser checks |
| Kept tokens after sign-out | Refused at once through the session check. | **Closed** in this release candidate |
| Disabled, hidden or incomplete profiles | Refused and removed from names and counts on the next sync. | Verified |
| Name injection | A profile name could contain game markup (`[[label|command]]`, `{object}`), which the game would have rendered as a clickable command, or the ◇ mark that labels fictional characters. Names are now stripped of markup, brackets, ◇, and control and direction characters in the browser (and again in WHO), and always rendered as text. | **Fixed** in #581 |
| Auth callback | Leaving presence on an auth change now runs after Supabase releases its auth lock, as real.js and the BBS do. | **Fixed** in #581 |
| Abuse by a member | A signed-in member could call `sync` faster than every 10 s. Each call is under 1 ms with no write inside 30 s, but it costs egress. There is no per-user rate limit in the stack. | Accepted for early access; the monitor and operator pause cover it |
| Room enumeration | Walking room to room reveals names, but the visitor is visibly shown in every room they read. | Accepted (by design) |
| Exposure | Not in any publication or Realtime. Not exposed through GraphQL (`pg_graphql` is not installed in production). The tables are not reachable through the Data API. | Verified |
| Backups | The registry is UNLOGGED; the exclusion flags for logical dumps are documented (see "Backups"). | Documented |
| Regression | Gameplay and text are unchanged unless presence is available. Homepage navigation and the CSP are unchanged. The site's write-guard test allows only the two presence calls, from one file. | Verified: 44 Node tests, 74 browser checks |

## Release procedure

Both PRs stay draft until the owner approves this release. Production is changed only by the owner, by hand, in this order. Every check is read-only.

**Order: database first, then the site.** The site detects missing functions and hides the control, so the reverse order is safe too, but this order lets presence be verified before anyone sees it.

1. **Pre-check (read-only).** Run `supabase/sql/diagnostics/clubhouse_presence_precheck.sql` in the SQL editor of project `mqbsjlgnsirqsmfnreqd`. All 10 rows must say `pass = true`; this was confirmed on 14 Dec 2026. Optionally run the charlestonhacks Actions workflow "Clubhouse release smoke test". Until #581 is merged, the workflow can't be started by hand: re-run its latest run on the PR branch (it runs in `auto` mode and reports the stage it finds).
2. **Apply** `supabase/sql/migrations/20261215_clubhouse_presence_registry.sql`, then `20261215b_clubhouse_presence_cleanup_job.sql`, each as one SQL-editor run. Both are transactional and re-runnable.
3. **Verify (read-only).** Run `supabase/sql/diagnostics/clubhouse_presence_verify.sql`; all 9 rows must say `pass = true`. After 2 minutes, run `clubhouse_presence_monitor.sql` and confirm the cleanup job shows `succeeded`. Then run the smoke workflow; it should report `migrated`.
4. **Deploy the site.** Mark charlestonhacks.github.io#581 ready and merge; GitHub Pages deploys it within a few minutes. Run the smoke workflow with stage `released` (from main it can be started by hand).
5. **Member check.** Sign in, open the Clubhouse, press "Appear to members here", walk between rooms, and press "Hide me". Optionally do the same from a second account, in a second browser, in the same room and in a different one.
6. **Watch.** Run the monitor every day during the first week (see "Monitoring").

**Rollback, in order of severity:**
- **Pause** (instant, no deploy): `supabase/sql/ops/clubhouse_presence_pause.sql`.
- **Hide the browser side** (one deploy): set `PRESENCE_ENABLED = false` in `clubhouse/presence-ui.js`.
- **Remove the database objects:** run `20261215b_..._rollback.sql`, then `20261215_..._rollback.sql`. The site copes with missing functions on its own. pg_cron stays installed; drop it separately only if no other job uses it.
- **Revert the site:** revert the #581 merge commit.

## Disabling presence without touching gameplay

| Need | Do this | Effect |
| --- | --- | --- |
| Stop presence now | Run `supabase/sql/ops/clubhouse_presence_pause.sql` | Every row is deleted at once. Each open Clubhouse shows "Presence is paused right now. Keep playing" on its next sync (≤ 10 s) and stops polling. The game and all other pages are unaffected. |
| Turn it back on | Run `supabase/sql/ops/clubhouse_presence_resume.sql` | Members reappear only when they press the button again. |
| Remove the control from the page | Set `PRESENCE_ENABLED = false` in `clubhouse/presence-ui.js` and deploy | No presence code runs; the game reads exactly as before presence. |
| Last resort | `REVOKE EXECUTE ON FUNCTION public.clubhouse_presence_sync(uuid, text, text) FROM authenticated;` | Members see "Presence is for active members who are signed in". Re-`GRANT` to undo. |

## Monitoring (early access, existing infrastructure only)

| What | Where | How often | Act when |
| --- | --- | --- | --- |
| Visible tabs and members, busiest room, expired backlog, table size, cleanup-job runs in the last hour, sync calls and mean time | `supabase/sql/diagnostics/clubhouse_presence_monitor.sql` (SQL editor; read-only, no names) | Daily in week 1, then weekly | Visible tabs at 50 for long periods (people are being refused). Expired backlog above ~50 or job runs `failed` (job problem; presence stays correct — reapply 20261215b). Mean sync time above 5 ms. |
| Egress (all projects) | Supabase dashboard → Organization → Usage → Egress | Weekly | Presence is expected to add at most ~18 MB per hour at full capacity. If organization egress passes 60% of the 5 GB by mid-month, pause presence or move to "30 s while alone" (see the adaptive study). |
| API requests | Supabase dashboard → Logs → API (filter `/rest/v1/rpc/clubhouse_presence_sync`) | When investigating | A single member far above 360 requests per hour (abuse): pause, then disable that profile. |
| Release state | charlestonhacks Actions → "Clubhouse release smoke test" (`auto`) | After any deploy | Any failure. |
