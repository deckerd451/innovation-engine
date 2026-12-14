# Clubhouse presence registry

**Status: draft, not applied.** The migrations are `supabase/sql/migrations/20261215_clubhouse_presence_registry.sql` and `20261215b_clubhouse_presence_cleanup_job.sql`, each with a rollback. They may be applied by hand only after integration testing passes and the owner approves the migration. This is a sensitive release under `docs/AI_ORCHESTRATION.md`.

This is opt-in presence for charlestonhacks.com/clubhouse/: which consenting members are visible in which virtual room right now. The owner approved the architecture on 14 Dec 2026:
- refresh every 10 s, a 90 s lease and a 5-minute inactivity timeout;
- verified names, explicit opt-in that is off by default, and no history;
- automatic cleanup and no Realtime;
- no paid infrastructure.

## How it works

| Piece | What it does |
| --- | --- |
| `private.clubhouse_presence` (UNLOGGED) | One row per visible browser tab, holding only session id, member id, room, last seen and lease expiry. It stores no names. Clients get no grants, and RLS is on with no policies. Being unlogged, it never reaches WAL, replicas, PITR or physical backups. |
| `public.clubhouse_presence_sync(session, room, known_tag)` | **The one request a visible browser makes.** It renews the 90 s lease and returns `{"people": [[name, room], ...], "tag": ...}` with the caller first. If the caller's tag still matches, it returns `{"unchanged": true}` (91 bytes). It skips the write while the lease has ≥ 60 s left. |
| `public.clubhouse_presence_leave(session)` | Removes one tab, or all of the caller's tabs when the session is null. It works for disabled accounts too. |
| `private.clubhouse_presence_cleanup()` + the `clubhouse-presence-cleanup` pg_cron job | Deletes expired rows every minute and trims the job's own run history to a day. It is a backstop: expired rows are never listed or counted, and every sync removes them. |

**Identity.** The member comes only from the JWT, through the deployed `private.current_active_community_id()`. The browser never sends a name. Names are read live from `public.community` on every sync. Hidden, incomplete (same rule as the BBS, #548) and blank-named profiles can't appear, and disabled ones are refused. Any change is reflected on every viewer's next sync.

**Limits.** At most 5 tabs per member and 200 visible tabs in total; the checks are serialized, so parallel first syncs can't exceed them. Rooms are restricted to `porch, lobby, lounge, workshop, sandbox, roof, cellar`.

The browser side is `clubhouse/presence.js` in charlestonhacks.github.io. It is not wired into the UI yet, and its fake-clock tests are in `tests/clubhouse-presence.test.mjs` there.

## Evidence

### Throwaway PostgreSQL

`run-db-tests.sh` → `run-clubhouse-presence.sh`, run by CI job `db-authz`. It checks the following:
- the suite fails before the migration;
- the fixture helper is byte-identical to production's (md5 read-only, 14 Dec);
- no existing object, grant, policy, publication or default privilege changes (catalog hash), and the rollback restores that hash exactly;
- the table shape, grants and definer settings;
- visitors and accounts without a profile are refused; hidden, incomplete, blank and disabled profiles too;
- session-id impersonation, unknown rooms, malformed tags and a client-supplied name are refused;
- one entry per member across tabs, showing the newest room;
- the 5-tab cap (also under 10 parallel first syncs) and the 200-tab cap;
- write skipping and lease renewal;
- expiry with no cleanup job; cleanup is exact and idempotent;
- disabled, hidden, renamed and deleted members;
- leave, sign-out and account switching on one browser;
- the response is 4,576 bytes with 200 visible.

### Throwaway local Supabase stack on the GitHub runner

`.github/workflows/clubhouse-presence-integration.yml` runs Supabase CLI 3.6.0 (Postgres 17.12, GoTrue, PostgREST, Realtime, pg_cron) with no secrets and no project connection. It ran `scripts/tests/clubhouse-presence/integration.mjs` on head `5210384`, and **41 of 41 checks passed.**

| Measured on the real stack | Result |
| --- | --- |
| Tokens signed with the wrong key, unsigned, or edited to claim another member | 401; no row written |
| Table through the Data API; a `list` endpoint; a `p_name` parameter | Not reachable / doesn't exist |
| Disabled member, as seen by others | Gone on the very next sync (5 ms after the change) |
| Disabled member's own sync | Refused immediately, with no token refresh needed; they can still `leave` |
| Lease lapse after the last sync | **90.2 s** |
| pg_cron removing expired rows with no client traffic | **51.8 s** (within one minute) |
| Job failing (command broken) | Shows as `failed` in the monitoring query. Expired rows are never listed and are removed by the next sync. Reapplying 20261215b restores the job. |
| Auth logout | Refresh token revoked. **The old access token still works until it expires (≤ 1 h), as that same member only.** This is why the client calls `leave` before signing out. |
| Realtime messages and publications | Unchanged (zero writes) |
| Rollback on the stack | Job, functions and table removed; the endpoint disappears; reapply works |

### Load

Every visitor syncs every 10 s for 2 minutes. About 3% of syncs include a room change, so everyone's list changes often. Bytes are HTTP bodies plus response headers. Supabase bills Data API responses as egress; whether gateway compression reduces the billed bytes isn't documented, so the uncompressed figure is the planning number.

| Visible visitors | Requests/hour | Unchanged responses | Mean body | Full list | p95 latency | DB time per sync | DB time per second | Egress/hour (uncompressed) | (gzip bodies) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 10 | 3,600 | 66% | 182 B | 393 B | 17.7 ms | 0.68 ms | 0.7 ms | **1.9 MB** | 1.7 MB |
| 25 | 9,000 | 64% | 341 B | 867 B | 17.2 ms | 0.71 ms | 1.8 ms | **6.2 MB** | 4.4 MB |
| 50 | 18,000 | 21% | 1,276 B | 1,684 B | 8.7 ms | 0.82 ms | 4.1 ms | **29 MB** | 11 MB |
| 100 | 36,000 | 4% | 2,996 B | 3,266 B | 8.4 ms | 1.06 ms | 10.6 ms | **120 MB** | 28 MB |

**Reading.** Database load is negligible: about 1% of one core at 100 visitors, about 11 commits per second, and a table under 140 kB. **The binding constraint is egress.** The free plan includes 5 GB a month for the whole organization, shared with Innovation Engine and the BBS. Each request carries about 350 B of headers. Above about 40 visible visitors, the list changes on almost every sync.

As a guide, 10 visible members for 4 hours a day is about 0.23 GB a month; 25 is about 0.75 GB; 50 is about 3.5 GB. Options, for the owner to decide before release:
1. Keep 10 s and lower the whole-Clubhouse cap from 200 to 50.
2. Show names only for the caller's own room and counts for other rooms. Lists then change far less often.
3. Lengthen the refresh when the list is unchanged.

Compacting entries to `[name, room]` already halved the full-list size: 6,267 → 3,266 bytes at 100 visible.

## Backups

- **Physical backups, PITR and replicas.** The table is UNLOGGED, so its rows aren't in WAL and are emptied on restore.
- **Logical dumps** include unlogged table data by default, which the suite confirms. Always exclude it:
  - `pg_dump ... --exclude-table-data=private.clubhouse_presence` (or `--no-unlogged-table-data`)
  - `supabase db dump --data-only -x private.clubhouse_presence`

  The table comment carries the same instruction. The repository has no backup tooling of its own.
- **Supabase's own managed logical backups can't be configured from here.** If one captures rows, they contain only session ids, member ids, room and times, and their leases have expired by the time any restore runs. The suite verifies that a restored, expired row is never listed and is removed by the next sync.

## Review notes

| Case | Behaviour |
| --- | --- |
| Multiple tabs | Each tab has its own session id; members are listed once, showing their most recent tab's room. The 6th tab gets `too_many_tabs`. |
| Account switching | The client leaves, turns consent off and rotates the session id; the next account must opt in itself. The server refuses a live session id owned by another member (400), and the old row lapses within 90 s if the leave failed. |
| Sign-out | The client calls `leave` before `signOut()`. After logout, the old access token can only act as its own member until it expires. |
| Disabled membership | Refused and removed for everyone on the next sync. |
| Reconnects | The client stops while offline or hidden and syncs at once on return. Gaps under 90 s keep the same row; longer gaps re-insert it. Errors back off 10/20/40/60 s. |
| Impersonation | Names and identity come only from the JWT and the profile. Session ids are bound to their owner. Forged and edited tokens are rejected (401). |
| Cleanup-job failure | Expired rows are never shown or counted, and syncs remove them. Failure is visible in the monitoring query. Reapplying 20261215b repairs the job. |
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
4. Roll back with `20261215b_..._rollback.sql`, then `20261215_..._rollback.sql`. pg_cron stays installed; drop it separately only if no other job uses it.
