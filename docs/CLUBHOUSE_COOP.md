# Clubhouse Phase 4: The Lantern Hour with other members (multiplayer)

Status (15 Dec 2026):
- **Code:** merged (#555 server; charlestonhacks.github.io #596 client, multiplayer **off**).
- **Database:** the migration is **not applied** to production. Multiplayer and room talk are both **off**.
- **Approvals:** each step below needs separate approval. Design: charlestonhacks.github.io `docs/clubhouse/coop-phase4.md`.

| Piece | Where |
|---|---|
| Migration | `supabase/sql/migrations/20261217_clubhouse_coop.sql` |
| Rollback | `supabase/sql/rollback/20261217_clubhouse_coop_rollback.sql` |
| Read-only checks | `supabase/sql/diagnostics/clubhouse_coop_precheck.sql`, `_verify.sql`, `_verify_rollback.sql`, `_monitor.sql` |
| Operator scripts | `supabase/sql/ops/clubhouse_coop_pilot_add.sql`, `_pilot_remove.sql`, `_pilot_on.sql`, `clubhouse_coop_off.sql` |
| Tests | `scripts/tests/clubhouse-coop/` (adversarial integration, real-browser end-to-end, load, and the release SQL itself), all on a throwaway local Supabase stack in `.github/workflows/clubhouse-coop-integration.yml` |

## Final review (owner's request, 15 Dec 2026, 20:11)

Each item was first probed against the merged code. **Confirmed** means a probe showed the defect. Every confirmed defect is fixed, with regression checks under "final review" in `integration.mjs`.

| Area | Finding | Fix |
|---|---|---|
| Completed rounds after presence expiry or session revocation | **Confirmed.** A finished round stayed readable by a participant after their presence lease lapsed (once cleanup had run), or after they moved to another room. These cases were exempt as "idle". **Not a defect:** a revoked sign-in session already gets nothing, because the member check rejects sessions missing from `auth.sessions`. | Finished rounds now step out **any** participant who is no longer eligible (lapsed lease and room change included). Tested: room change, lease expiry plus cleanup, revoked session (open round, and seat released once the lease lapses). |
| Stale invitation visibility | **Confirmed.** An invitation stayed visible, with the host's name, after the host was silenced, hid their profile, let their lease lapse or changed room, and after the 10-minute limit. It stayed until the next participant sync or the minute's cleanup ran. When the host left, the invitation named nobody. | Before showing an invitation, the server brings that room's round up to date (one round per room). The invitation names the earliest arrival who is still there. Tested: all five revocations and a departed host. |
| Action ownership when seats are reused | **Confirmed.** Duplicate client ids were bound to the seat number, so a later occupant of the same seat could claim an earlier occupant's action, and was handed it as its own. | Every action records the member who sent it. A reused id from anyone else is `client_id_conflict`. The rate limit is per member, not per seat. Tested with a reused seat. |
| Departed participants' names in replay history | **Confirmed.** Arrivals (`join`) kept each departed participant's name for the life of the round. Anyone joining later, replaying from the start, learned who had been there. The seat rows kept the name too. | When someone leaves, for any reason, their name is removed from their seat and from their arrivals in the history. Later replays show "Someone". People who were present keep what they already saw. Tested, including that replays still work. |

**Pilot gate (added for the supervised pilot, no new capability).** The switch row has `pilot_only` (starts on) and a pilot list (starts empty). While `pilot_only` is on, only listed members can take part, and **an empty list admits nobody**. Everyone else, in the same room included, is told multiplayer is switched off: they see no invitations and can't join or invite. Removing someone steps them out at once. Tested.

Totals: **136/136** integration checks on the CI stack (133 on a scratch Postgres; 3 are stack-only), **37/37** in real browsers, and the release SQL sequence passes. Load is unchanged: about 1 MB per player-hour, 100% delivery, and replays agree.

## Preflight (read-only; already run on production 15 Dec 2026, 20:30 ET: 11/11 pass)

Run `diagnostics/clubhouse_coop_precheck.sql` in the SQL editor as `postgres`. Every row must say `pass = true`. Rows 2–6 pin the **exact** presence and social functions the migration was tested against, by checksum of their definitions. Production matches the tested code byte for byte. The preflight also checks:
- no multiplayer objects exist yet;
- room talk is paused;
- pg_cron is installed (1.6.4);
- the `public.community` columns the checks use are present;
- the current user can create in `private`.

Also confirm:
- **Client:** the live Clubhouse is on the reviewed client: module version `20261220b` or later, once charlestonhacks.github.io #597 is merged; `20261220a` without the pilot opt-in.
- **CI:** the latest innovation-engine CI for `clubhouse-coop` is green on the commit being applied.

## Apply (separately approved)

1. Run the preflight again. All rows must pass.
2. Apply `20261217_clubhouse_coop.sql` as one migration. It is idempotent and starts **off**, with `pilot_only` on and an empty list.
3. Run `diagnostics/clubhouse_coop_verify.sql`. All 10 rows must pass, and the fingerprint must equal the value CI prints for the same commit (`FINGERPRINT` in the "Production release SQL" step).
   - Expected value for this branch: `00c62aafa03e719e45188a22d5d164c2`. It is identical on a scratch Postgres 16 and on the CI stack's Postgres 17 (production runs 17.6).
   - The fingerprint uses function sources only, so the Postgres version doesn't change it.
4. Nothing changes for members. Browsers on the ordinary page keep using `clubhouse_social_sync`. A tab opened with `?coop=1` says multiplayer is switched off.

## Rollback

- **Instant (no deploy):** `ops/clubhouse_coop_off.sql`. Multiplayer goes off for everyone and all rounds are deleted at once. Browsers say it's switched off on their next sync (3–10 s). Solo play is unaffected.
- **Full removal:** run `rollback/20261217_clubhouse_coop_rollback.sql`, then `diagnostics/clubhouse_coop_verify_rollback.sql`.
  - The rollback refuses to commit if anything is left over, or if presence or social would be missing.
  - Browsers step back to the existing sync by themselves; no site deploy is needed.
- **Client:** `COOP_ENABLED` is already false, and `?coop=1` is the only way in. Reverting #597 removes the opt-in.
- CI runs the whole sequence (precheck → apply → verify → pilot scripts → off → rollback → verify rollback) on the stack, on every change.

## Supervised two-account pilot: Doug and Descartes (separately approved)

Both accounts were checked read-only on 15 Dec 2026: Doug Hamilton and Descartes are each active, visible, onboarded, with complete profiles, named, not silenced and with no blocks. There is also a "Douglas Lehrman", so the scripts identify people by **sign-in email**, not name. No emails or ids are kept in this repository.

**Before:**
- The migration is applied and verified (above).
- charlestonhacks.github.io #597 is merged and live.
- Room talk stays paused.

**Setup (operator, SQL editor):**
1. `ops/clubhouse_coop_pilot_add.sql` with Doug's sign-in email, then again with Descartes's. It refuses unknown, duplicate or ineligible accounts.
2. `ops/clubhouse_coop_pilot_on.sql`. It refuses unless the list holds 2–4 members and `pilot_only` is on.
3. Keep `diagnostics/clubhouse_coop_monitor.sql` at hand. It shows counts only: no names or content.

**Session (two browsers or devices, one per account, about 20 minutes):**
1. Both open `https://charlestonhacks.com/clubhouse/?coop=1`, sign in, press **Appear to members here**, and go to the Lounge.
2. Doug: `LANTERN HOUR WITH OTHERS`. Descartes should see one invitation naming Doug●, saying it's optional, with JOIN LANTERN · NOT NOW.
3. Descartes: NOT NOW. Nothing else should happen. Then Doug: `QUIT`, and `LANTERN HOUR WITH OTHERS` again after 10 minutes (one invitation per 10 minutes), or swap roles and let Descartes invite.
4. JOIN LANTERN, then START. Both should see "The lanterns are lit" and each other arrive.
5. Play for a while:
   - try signals (OOH, YOUR CALL);
   - SHOW, TRY, TAKE and GIVE … TO the other, MOVE, PANEL;
   - deliberately pop the fuse;
   - confirm LOOK is private.
6. Both READY. The room should open for both, showing the same ending. Descartes: KEEP A POSTCARD; POSTCARDS should show it "with other members", with no names.
7. **Departures:** in a new round, Descartes presses **Hide me**. Doug should see "Descartes● hangs up their lantern…" and can carry on or QUIT.
8. **Not part of the pilot:** a third account (any other member) opening `?coop=1` in the Lounge should be told multiplayer is switched off and see no invitation. This is optional; skip it if no third account is to hand.

**Watch:**
- monitor counts;
- departures by reason;
- cleanup job failures (must stay 0);
- room talk (must stay paused);
- the browser console for errors;
- the felt pace of the 3-second refresh.

**Stop at once** (`ops/clubhouse_coop_off.sql`) if:
- a name appears to anyone who shouldn't see it;
- the two screens disagree about the room;
- anyone outside the pilot sees an invitation;
- any error repeats.

**After:**
1. `ops/clubhouse_coop_off.sql`.
2. `ops/clubhouse_coop_pilot_remove.sql` for both accounts.
3. Note what felt good or confusing.
4. Opening to members (setting `pilot_only` off) is a later, separate decision.

## Pilot 1 outcome (15–16 Dec 2026)

Multiplayer was switched off after the pilot. The transaction did three things:
- set `enabled=false` and `pilot_only=true`;
- deleted all rounds;
- emptied the pilot list.

It was verified read-only afterwards:
- nobody is admitted;
- no rounds, seats or actions remain;
- the fingerprint is unchanged at `00c62aafa03e719e45188a22d5d164c2`;
- presence, social and the Guestbook are untouched;
- room talk is still paused;
- the cleanup job ran with no failures.

Findings, and the browser fixes, are in charlestonhacks.github.io `docs/clubhouse/COOP_PILOT_1.md`.

**Runbook lessons from pilot 1**

- **Identify pilot members by verified profile, not email.** In production the operator looked up each member's `community.id` read-only, by name plus the profile checks: active, visible, onboarded, complete, named, not silenced, no blocks. The operator confirmed there was exactly one match, then inserted that id. Use `ops/clubhouse_coop_pilot_add_by_profile.sql`.
  - Sign-in emails are never written into this repository, into issues or into logs.
  - `ops/clubhouse_coop_pilot_add.sql` (by email) is kept for operators who already have the email to hand.
- **Approve connector prompts promptly.** Destructive operator SQL, and migrations applied through the Supabase connector, show a confirmation prompt that times out after about 2 minutes. If it times out, nothing happens; retry only after the person confirms they are present.
- **Watch a background window.** With two accounts in two windows on one desk, the window that isn't in front is a background tab. That explains the low sync rate and the "Reconnected." line seen in the pilot. Pilot 2 should use separate devices.

## Away hold: 20261222_clubhouse_coop_away.sql (draft, not applied; needs separate approval)

**What it does.**
- A tab that goes into the background calls `clubhouse_coop_away` once.
- If the seat's only problem is a lapsed presence lease, it is held for 6 min 30 s from that call (the 90 s lease, then 5 minutes). Round-mates see `away: true`.
- When the tab returns and renews its presence, the hold clears.
- If it doesn't return in time, the seat leaves as `away`. This is logged as `leave {why: away}` and the name is forgotten.
- Deliberate departures and revoked eligibility step the seat out at once, away or not: QUIT, Hide me, sign-out, closing the tab, switch off, pilot removal, silence, hidden or incomplete profile, block, or a live lease in another room.
- The hold is tied to the Auth session that declared it (JWT `session_id`, presence's live-session rule). Signing out anywhere deletes that session, so the hold ends at the next reconcile (cleanup runs every minute) even if the background tab can't be reached.
- **Bound (the one case still held):** another account signs in to the same browser without any sign-out. The hold then lasts at most 6 min 30 s from going away; the seat is inert (acting needs a live lease for that member and tab) and only its round-mates see "stepped away". Then it leaves as `away` and the name is forgotten.
- General presence and visibility are unchanged.

**Browser.** charlestonhacks.github.io sends the away call and shows the lines. It works with or without this migration: without it, the call returns "not found" and is ignored, and seats lapse as before.

**Apply (when approved).**
1. Preflight: `diagnostics/clubhouse_coop_verify.sql` all pass (20261217 as deployed) and multiplayer is off.
2. Apply `20261222_clubhouse_coop_away.sql` as one migration. It is idempotent.
3. Run `diagnostics/clubhouse_coop_away_verify.sql`: all 8 rows must pass, with fingerprint `bda8b9e92eea28b4484e5068969f2362`. That value was measured on a scratch Postgres 16 with this branch; CI prints its own value on the stack.
4. Nothing changes for members while multiplayer is off.

**Rollback.**
- Run `rollback/20261222_clubhouse_coop_away_rollback.sql`. It restores the 20261217 function bodies verbatim and refuses to commit unless the fingerprint is back to `00c62aafa03e719e45188a22d5d164c2`.
- Seats that left as `away` are recorded as `idle`.
- The full 20261217 rollback also removes the away functions, if it is run first.

**Tests.**
- `scripts/tests/clubhouse-coop/integration.mjs` section 12 holds 25 away checks, including the Auth-session tie. In total, 158 of 158 checks passed locally against scratch Postgres 16 (`DRIVER=psql`), replaying with the #605 client's `lantern.js`. CI runs them on the local Supabase stack.
- `scripts/tests/clubhouse-coop/e2e.mjs` adds a combined browser and database background-tab scenario in real browsers. It runs only when the Clubhouse under test has the away call and the database has the away hold; otherwise it says so and skips. To run it combined, set `clubhouse_ref` to the #605 commit.
- `release-sql.sh` covers apply, verify, rollback and verify.

## Pilot 2 (proposal; needs separate approval)

- **Participants:** three or four independent members, each on their own device, at least one on a phone. Add them by verified profile.
- **Scenarios:**
  - a non-pilot account checks that it sees nothing;
  - a background tab returns within the hold, and another stays away beyond it;
  - sign-out in another tab while away;
  - a real network drop;
  - the free-text check.
- **Watch:**
  - sync rate per visible player (design: 20 a minute);
  - departures by reason, `away` included;
  - cleanup job failures (must stay 0).
