# Clubhouse presence registry

**Status: final draft for review, not applied.** The migrations are `supabase/sql/migrations/20261215_clubhouse_presence_registry.sql` and `20261215b_clubhouse_presence_cleanup_job.sql`, each with a rollback. They may be applied by hand only after the owner approves the migration. This is a sensitive release under `docs/AI_ORCHESTRATION.md`.

The browser side, wired into the Clubhouse but not deployed, is in charlestonhacks.github.io#581. Until these functions exist, its control removes itself after one attempt and the game behaves as before.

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
| `private.clubhouse_presence_member()`, `private.clubhouse_presence_named(text)` | These decide eligibility: an active, directory-visible member with a completed profile and a non-blank name (the same rule as the BBS, #548). |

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

## Remaining limitation: access tokens after sign-out

Supabase Auth's sign-out revokes the **refresh** token. The **access** token already issued is a signed JWT that stays valid until it expires (≤ 1 hour by default); the stack measurement returned 200 after logout. During that window, a copy of the token kept in the browser could still renew presence, **but only as the same member.** It can't impersonate anyone, see another room's names without appearing there, or outlive a membership change, because disabled, hidden or incomplete profiles are refused on every request.

Mitigations in place:
- The Clubhouse calls `leave` *before* signing out (`beforeSignOut`).
- If sign-out happens elsewhere (another tab or the member portal), the Clubhouse stops polling as soon as the auth state changes. The row then lapses within 90 s.
- Disabling a member takes effect on their next request, without waiting for token expiry.

Closing the window entirely would mean shortening the project-wide JWT expiry or checking `auth.sessions` on every sync. Both are project-wide or cost-bearing changes, so neither is proposed here.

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
| Emergency pause | `REVOKE EXECUTE ON FUNCTION public.clubhouse_presence_sync(uuid, text, text) FROM authenticated;` stops all presence at once. Everyone disappears within 90 s, and `leave` keeps working. Re-`GRANT` to resume. |

## Applying (owner, by hand, after approval)

1. Read-only pre-check:
   ```sql
   SELECT md5(pg_get_functiondef('private.current_active_community_id()'::regprocedure));
   ```
   It must return `aba6fb8c4befb1e5c36b772f3e210cbd`, and `to_regclass('private.clubhouse_presence')` must be null.
2. Apply `20261215_clubhouse_presence_registry.sql`, then `20261215b_clubhouse_presence_cleanup_job.sql`.
3. Verify:
   - `SELECT proname, proacl FROM pg_proc WHERE proname LIKE 'clubhouse_presence%';`
   - `SELECT jobname, schedule, active FROM cron.job;`
   - After 2 minutes, run the monitoring query in 20261215b.
4. Deploying the Clubhouse change (charlestonhacks.github.io#581) is a separate approval.
5. Roll back with `20261215b_..._rollback.sql`, then `20261215_..._rollback.sql`. pg_cron stays installed; drop it separately only if no other job uses it.
