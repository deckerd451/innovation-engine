# Member BBS release gates · NO-GO

Review #545, #546 and the completion changes together. The candidate replaces the
unreleased 1C migration in this stack. Never apply intermediate revisions. Coordinate
with IE #547 and CharlestonHacks #578 over #577. No production change is approved.

## Eligibility and impact

An authenticated active linked profile needs both completion flags true and a name
containing a character outside JavaScript trim whitespace. The restrictive SELECT
and INSERT rules rely on existing community row access. They add no grants.
Keep the original null-channel read rule and identity, attribution, content and
administrator checks. A completion flag is self-service onboarding, not proof of
vetted trust. Verify the hosted flags, name, disabled semantics, helper definitions,
community SELECT visibility, trigger and allowed self-edit columns before rollout.

The previous aggregate snapshot had 32 accounts, eight without profiles and 24
active linked profiles including five admins. Thus at least eight would need
enrollment compared with authenticated-wide access. Between zero and 24 more
could be affected by completion, including zero to five admins. No current aggregate
of both flags was authorized. Obtain a separately authorized aggregate split by
missing profile, disabled, incomplete flags, blank name, eligible and eligible admin.
Do not collect identities, auto-complete accounts, bulk link legacy profiles or
change message attribution. Test return to the same BBS account after enrollment.
Require two available eligible moderators and verify targeted deletion. An incomplete
admin loses ordinary history and ID-based moderation. The separate owner-level
pause and read closure remain available regardless of profile. Never grant an
admin read exception to resolve staffing gaps.

## Retirement order after approvals

1. Inventory #577, old site and portal entry points, installed apps, cached HTML,
   workers, old bundles, direct API consumers and privileged jobs. Record approved
   client hashes. Publish an advance maintenance notice and same-account enrollment
   instructions. Verify logout, refresh and re-entry paths with synthetic old tabs.
2. Under explicit incident authority use [containment](bbs-containment.md) during
   cutover. Stop writers and close ordinary reads before serving the new versions.
   The rollback here expects the reviewed 1C policy. If still on the broad baseline,
   arrange independently approved isolation first. Do not assume rollback can close it.
3. Serve versioned HTML and modules, update worker caches and portal embeds, force
   revalidation on new navigation and require sign-in again where supported.
   Request old tabs be closed. Test old HTML, offline restores, back/forward cache
   and concurrent tabs. A legacy #577 sender retained a deleted row after nine
   seconds in the prior disconnected test. Previously downloaded content cannot
   be recalled. A cache key or client-supplied version cannot establish authority.
4. Rehearse old-client denial for ineligible accounts against server policies.
   Eligible old clients still using the same API cannot be selectively retired by
   these policies. Keep release blocked until an enforceable endpoint retirement
   or explicitly reviewed residual-risk plan is approved. Prove updated clients
   converge after deletion, disablement and resume. Never revert to broad reads.
5. Before reopening, require an owner, alternate, tested least-privilege access,
   independent reviewer, verified recoverable point, retention, approved loss and
   time objectives, isolated full restore and timed emergency drill. Record the
   evidence privately. No operator availability or hosted recovery has been
   verified. No production backups were accessed. Follow the playbook for phased
   read restoration, monitored resumption and re-pause conditions.

## Refresh and capacity

15 seconds is a responsiveness target for connected, running foreground tabs.
The eight-second refresh checks identity and membership. A stalled check clears
protected state. Suspension clears state and resume requires revalidation. Neither
timers nor sign-out revoke a previously issued bearer immediately. Earlier local
REST tests accepted an expired bearer at +29s and rejected it at +32s. Confirm
hosted tolerance separately. Always enforce permissions on the server.

Local GoTrue, PostgREST and PostgreSQL 17.12, unique synthetic sessions, no
publication. Each synchronized round issues user validation, own profile read,
descending null-channel history, presence list and heartbeat per member. The
fixture has 147 short messages and 304 additional 100-character posts. Fetch
one extra row for pagination. Presence uses synthetic names, one per member.
These are raw response body bytes across all five operations. The protocol
probe continues after errors to count demand. The UI must fail closed instead.

| Clients | Requests | 150 window bytes | 450 window bytes | p95 ms small / large | Errors small / large |
|---:|---:|---:|---:|---:|---:|
|10|50|331863|835063|612 / 334|0 / 0|
|25|125|840243|2098243|1092 / 1671|0 / 0|
|50|250|1715546|4231546|2114 / 1865|0 / 0|
|100|500|3571248|8590487|4435 / 3529|0 / 13|

At 100 sessions, Auth returned 13 HTTP 500s on the large round. Local PostgreSQL
logged exhausted connection slots. An earlier short-history burst also failed
12 requests. Spacing starts 70 ms apart across 100 sessions yielded zero errors
on both windows with per-client p95 84 / 281 ms. This was an isolated comparison,
not a hosted throughput guarantee or an implemented scheduling change.

History alone used 31,708 / 82,028 bytes per refresh. At 450 refreshes per active
hour that is 14.27 / 36.91 MB per member, or 1.43 / 3.69 GB per 100 active
member-hours. Add profile and Auth every eight seconds, presence every seven
and heartbeat every ten (about 2,224 requests per member-hour before retries).
Compression, headers, message sizes and other apps change actual billing.
The organization reports Free. [Supabase bandwidth](https://supabase.com/docs/guides/storage/serving/bandwidth)
lists 5 GB uncached plus a distinct 5 GB cached allocation. Never count cached
capacity for private reads. Current metered consumption, unrelated traffic,
connection budget and rate limits remain unverified. No safe cohort size is established.

Require owner-confirmed usage and spare capacity including a safety margin before
any pilot. Prefer desynchronized starts and cheap authorization checks independent
of history refresh. On overload or 429, clear unverified content, honor Retry-After,
back off with jitter and require a fresh check before display. Reduce history to
explicit refresh if needed, retain the authorization target and label the mode.
These mitigations need implementation and sustained retesting before release.
