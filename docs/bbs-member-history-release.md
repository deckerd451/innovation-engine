# Phase 1C · Member history release review

**NO-GO.** See [completion, retirement and capacity gates](bbs-release-gates.md). Pair with [CharlestonHacks #577](https://github.com/Charlestonhacks/charlestonhacks.github.io/pull/577) at 545e300c and [architecture #542](https://github.com/deckerd451/innovation-engine/pull/542). Recheck both revisions before release. Neither merge nor deployment is authorized here.

## Evidence and scope

The December 13 Phase 0 read-only inventory found RLS enabled on public.bbs_messages. The checked-in [reference schema](../supabase/sql/reference/buildspace_schema.sql) has an older public read policy. [The November privacy migration](../supabase/sql/migrations/20261115d_privacy_presence_bbs.sql) removes it. The resulting policy set matches that prior inventory. No production SQL ran for 1C. Reconfirm drift under separate authorization.

| Operation | Reviewed baseline | Candidate |
| --- | --- | --- |
| SELECT | anon and authenticated have table grants. Only authenticated has a matching policy, bbs_messages_member_read, with unconditional access. No second SELECT or ALL observed. | Require a null channel, active linked identity and completed profile via an additional restrictive policy. |
| INSERT | Authenticated column privileges cover only user_id, username and text. Active profile, auth UID, matching name and 1–500 trimmed characters required. | Retain these checks and additionally require completed membership even for blind inserts. The site uses INSERT with a returned row, which also requires read access. |
| DELETE | Authenticated table grant, private.is_admin() checks active Admin. | Keep the admin predicate. ID-targeted moderation also needs read eligibility. Verify completed moderator coverage before any change. |
| UPDATE | No ordinary client policy or grant observed. | Unchanged. |

This change protects general message reads and posts. Channel membership, presence, private messages, service-role access, onboarding writes, guest features and Realtime publication remain outside its scope. The helper resolves community.user_id from auth.uid(), returning the community profile ID. Its previous definition treats null disabled flags as active. Review this assumption and the exact helper definition, privileges and ownership again before release. No author match is required to read a historical message.

The earlier snapshot contained 147 general messages, 141 null author UIDs and zero channel assignments. Eight of 32 non-deleted authenticated accounts lacked profiles and none matched disabled profiles. These are potential access changes, not readership. Keep the same-account Innovation Engine profile completion and recheck path available to those eight accounts. Never assign legacy posts to newly onboarded members.

## Reproduce locally

Run `bash scripts/tests/run-db-tests.sh` as a non-root user with Node and matching PostgreSQL server and client tools, pgcrypto, pg_dump and pg_restore. Use a clean environment on an isolated developer machine. The runner starts a temporary loopback cluster. No Supabase credentials or external database are needed.

The [extended #544 harness](../scripts/tests/run-bbs-history.sh) extracts table, identity, policy and client ACL statements from the reference schema and applies the November migration. Synthetic profiles, auth claims and private helper doubles stand in for hosted Auth. The fixture omits unrelated objects, remote integrations and foreign-key side effects. It exercises the actual candidate files, including:

- Demonstrate that the old read rule fails the denial matrix. Refuse conflicting SELECT or ALL rules, unexpected channel insert rights and existing channel history without changing policies.
- Apply twice. Check anonymous, profileless, disabled, active and admin behavior, distinct profile and auth IDs, a channel sentinel, label and UID mismatch, content limits, onboarding, subsequent disablement and administrator removal. Additional permissive policies injected after migration must trip the matrix.
- Compare all 147 ordered SHA-256 record digests across the seven fields before and after, after restoring a synthetic dump to a second database, after closing reads twice and after reapplication. Compare table and column grants and write policies. Repeat role checks after restore and reapplication.

## Coordinated release gates

1. **Review.** Require independent review of both exact commits, green CI, human security review and explicit owner authorization for each production step. Confirm a recoverable backup and rehearse recovery. Keep #577 and #542 draft until separately directed.
2. **Preflight.** A separately authorized operator should confirm the intended project, all effective SELECT/ALL and write policies, inherited and column grants, privileged roles, views, functions and subscriptions. Check the exact helper semantics, any null disabled flags, active Admin access and that channel assignments remain zero. Inspect legacy entry points and any alternate feeds. Stop on drift. Guard checks cover expected policy shapes and client privileges, not all privileged paths. Catalog rendering differences can conservatively stop the candidate.
3. **Coordinate.** Stage #547 and CharlestonHacks #578 over #577 with the candidate first. Verify standalone and portal login, profile completion, disablement, cache clearing, logout during Zork, stale replies and old clients using synthetic accounts. Confirm no blocked audience receives subscription content or deletion metadata. Never enable publication as part of this change. Schedule a short maintenance window. Pause writes including moderation and take a private ordered integrity baseline. Keep message hashes, names and bodies out of PRs and logs.
4. **After approvals only.** Enforce [1C](../supabase/sql/migrations/20261213_bbs_member_history.sql) before reopening the member UI. Use a transaction-aware, stop-on-error runner. An exclusive lock serializes preflight and policy replacement. Lock timeout is three seconds and statement timeout is fifteen seconds. Abort on contention, investigate and reschedule. Release #577 in the same window, invalidate old clients and verify current role behavior, admin controls and unchanged attribution before resuming writes.
5. **Monitor.** Watch aggregate read denials, failed returned inserts, profile completion and moderator access. Re-audit policies after any future grant or policy change. PostgreSQL can combine a newly added permissive policy with this one using OR. Keep history expansion and channel discussions blocked pending separate review.

## Containment and rollback

On exposure, integrity mismatch, onboarding failure or moderation loss, close the UI and pause writers. Preserve evidence and the recovery point. A failed forward transaction leaves the prior rules in effect. A failed guard is a stop condition, never permission to drop conflicting policies blindly.

The [guarded rollback](../supabase/sql/rollback/20261213_bbs_member_history_rollback.sql) deliberately sets SELECT to false for ordinary clients. It does **not** restore the November authenticated-wide rule. This temporarily removes even member and admin history access. It leaves INSERT and DELETE rules intact, so it cannot serve as a write freeze. If a conflicting permissive read policy exists, rollback refuses to claim containment. Escalate for separately approved containment and verify actual denial. Never assume hiding the UI revokes database access.

After resolving the cause, retest in isolation, obtain separate approval, reapply the reviewed candidate and repeat integrity and role checks. Retain restrictive server rules if the client alone is reverted. No transcript rewrite, guest enablement, permission expansion or production restore is part of this PR.
