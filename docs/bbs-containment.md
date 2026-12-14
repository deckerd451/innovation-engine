# BBS emergency containment and recovery

**Draft. NO-GO.** Depends on #545 and its [release checks](bbs-member-history-release.md).
These are manual operator scripts outside migrations. Nothing schedules or installs them.
The rehearsal used synthetic data only. No hosted backup was created, read or verified.
Backup availability, retention, a responsible operator and an alternate are **unconfirmed**.
The repository owner must name responders with existing authorized access, approve
recovery time and acceptable data loss, and authorize any production action separately.

## Before release

- Record the correct project, operator, incident lead, reviewer, approved commands and hashes,
  escalation channel, maintenance window and review expiry outside the public repo.
  Verify recent recoverable backup evidence and restore dependencies including Auth identities,
  ownership, private functions, grants, sequences and schema versions. Rehearse a timed full
  restore to an approved isolated target with outbound delivery disabled. If unavailable,
  keep release blocked. No new service is assumed.
- Verify the actual #545 checks, direct clients, old tabs, privileged jobs, functions,
  replicas, caches and publication state. Confirm no rewrite rules, inheritance, other
  write targets or unreviewed trigger paths. The operator must own the table.
  Save aggregate counts and a protected ordered digest of the seven stored columns
  using consistent UTC encoding. Keep digests, logs and identifiers private.
- Rehearse with `bash scripts/tests/run-db-tests.sh` on a disposable local cluster.
  The BBS suite restores a synthetic fixture, compares each original row, and exercises
  pause, read closure, denied operations and recovery. Its 147 rows and 141 null user
  IDs describe the fixture only. Never rewrite attribution or assume fixed live counts.

## Incident sequence

1. For suspected exposure or corruption, record UTC time and scope. Stop application
   writers, consumers and privileged jobs where authorized. Coordinate a maintenance
   notice and client refresh. A UI switch cannot stop direct API requests.
2. With incident approval and independently verified target, use a fresh owner session
   with stop-on-error for each file. Run [pause](../supabase/sql/operations/bbs_pause.sql)
   first. The exclusive lock waits for earlier transactions, which may already have
   committed. Record the commit boundary and recheck counts. Verify the enabled-always
   statement trigger and function against this revision. It rejects INSERT, UPDATE,
   DELETE and TRUNCATE with P5501, including ordinary BYPASSRLS traffic. It also stops
   moderation. DDL-capable operators can remove it. Quiesce those paths separately.
3. For read containment, use the separately guarded
   [read closure](../supabase/sql/rollback/20261213_bbs_member_history_rollback.sql).
   Verify the authenticated SELECT predicate is false with no competing policies,
   RLS enabled and zero ordinary member, admin and visitor reads using approved probes.
   Read closure is independent and can still be attempted if the write lock fails.
   It cannot withdraw previously downloaded text, invalidate JWTs, block privileged
   reads or purge an old browser. No publication changes are part of this response.
4. On timeout, collision or unexpected state, roll back the failed transaction,
   retain any committed protection, inspect actual state and escalate. Never assume a
   freeze from an error or retry by replacing objects. Use separately authorized
   service isolation if needed. Prove write rejection on a disposable copy, including
   legacy direct requests. No live test writes are authorized by this document.

## Recovery

- Keep containment while investigating. For suspected data loss, preserve the incident
  state and restore separately. Compare all seven fields, nulls, author links, replies,
  ordering, high-water marks, roles and grants. Reconcile post-backup activity under a
  separately reviewed plan. Never restore over production or replay broad policies.
- After independent review and owner authorization, reapply the guarded
  [member policy](../supabase/sql/migrations/20261213_bbs_member_history.sql) while
  paused. This reopens authorized reads. Check profile eligibility including incomplete
  enrollment, denied observers, access helpers, stale clients and history integrity.
  If checks fail, close reads again. Resolve the onboarding discrepancy before release.
- Only after separate write approval run [resume](../supabase/sql/operations/bbs_resume.sql).
  It checks the member rule, write predicates, client grants and pause under one lock
  before removing its two objects. A repeated command should fail closed on missing
  objects. Verify authorized returned inserts and admin moderation in isolation,
  restore jobs in stages and monitor error rates, delivery and attribution. Re-pause
  on drift. Record actual recovery time and data loss before closing the incident.
