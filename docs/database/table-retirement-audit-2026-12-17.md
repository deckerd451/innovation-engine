# Database table-retirement audit and proposal

**Prepared:** 2026-12-17  
**Status:** Review only. No database objects or data were changed.  
**Scope:** Shared Innovation Engine / CharlestonHacks Supabase project `mqbsjlgnsirqsmfnreqd`. Nearify's separate project is assessed independently below.

## Executive recommendation

Do not attempt a broad table-count reduction and do not add Lost + Found persistence yet. The inventory is large, but table count alone is not evidence of waste: some empty tables are required by functions, triggers, policies, views, realtime publication, or application code.

The audit identified three possible retirement workstreams, in this order:

1. `messages_backup` — strongest candidate, pending confirmation that no retention or recovery requirement depends on it.
2. `theme_actions` — candidate if the associated feature is confirmed retired.
3. `cynq_teams` and `cynq_team_members` — candidate as a coordinated removal only if the teams feature is confirmed retired. Preserve `cynq_cards`; its six existing rows have null `team_id` and `project_id`, but its FK and policies need deliberate treatment.

These are candidates, not authorization to drop. This document intentionally contains no executable DDL.

## Inventory snapshot

### Shared Innovation Engine / CharlestonHacks database

- 92 public tables
- 13 public views
- 15 tables in the private schema
- 29 empty public tables
- 204 public functions
- 81 public triggers
- 209 public RLS policies
- 124 public foreign-key constraints
- 3 cron jobs
- 17 recorded Supabase migrations
- PostgreSQL 17.6

### Nearify database

- 40 public tables
- 4 empty public tables

The two databases are distinct. CharlestonHacks web and Innovation Engine share the first database; Nearify iOS uses the second.

## Retirement candidates

### 1. `messages_backup`

**Assessment:** Strongest candidate; a guarded removal migration is proposed separately.

Backup/retention check completed 2026-12-17:
- The linked Supabase organization reports the project on the Free plan.
- Supabase's current documentation says automatic daily database backups are provided on Pro, Team, and Enterprise plans; Free projects should make their own exports. PITR is a paid add-on and is not available on the Free plan.
- The project-management tools available in this session do not expose this project's backup inventory or any manually exported/off-site archives. No repository reference to `messages_backup` was found, but that does not rule out an external archive or operational process.
- The table contains zero rows, so there is no table data to preserve. It is not a useful recovery copy of the live `messages` table, which contains 192 rows at inspection.
- Because no managed backup can be relied on, the proposed migration includes an exact zero-row precondition and a schema/RLS recreation snippet for rollback. The migration must not be applied unless the current empty-table check is repeated and the team accepts that no external archive has been independently verified.

Observed in the audit:
- Empty at inspection.
- No foreign keys or triggers.
- No database function or view references found.
- Service-role-only policy.
- No direct application reference found in the targeted source inspection.

Before removal:
- Confirm it is not a required recovery/retention copy and identify who created it and why.
- Search all deployed clients, Edge Functions, operational scripts, and external integrations for the exact table name.
- Capture a schema/metadata backup and confirm the table is still empty immediately before any eventual removal.

### 2. `theme_actions`

**Assessment:** Candidate, conditional on feature retirement.

Observed:
- Empty at inspection.
- No database function, trigger, view, or incoming foreign-key dependency found.
- Its own policies and foreign keys to community/theme structures exist.
- No direct application reference found in the targeted source inspection.

Before removal:
- Confirm the theme-action feature is no longer part of the product or an admin workflow.
- Trace all web entry points, Edge Functions, scheduled jobs, and external callers.
- Record and review its policies and constraints before preparing a migration.

### 3. `cynq_teams` and `cynq_team_members`

**Assessment:** Strong coordinated retirement candidate, conditional on explicit feature-retirement approval and final caller review. A guarded migration proposal is prepared separately.

Fresh read-only recheck on 2026-12-17:
- `cynq_teams`: 0 rows; `cynq_team_members`: 0 rows.
- `cynq_cards`: 6 rows; all six have null `team_id` and null `project_id`.
- The only incoming foreign keys to `cynq_teams` are the expected references from `cynq_team_members` and `cynq_cards`.
- `cynq_team_members` has its primary key, unique (team_id, user_id), team FK, and auth.users FK. `cynq_teams` has its primary key and owner FK to auth.users.
- Both team tables have RLS enabled and their existing team/member policies. Neither is in a Realtime publication.
- No view or database-function dependency on either team table was found. The only CYNQ-related function dependency found was `update_cynq_cards_updated_at()`, which belongs to the preserved cards table.
- No CYNQ-named source files were found in the CharlestonHacks repository tree. The inspected `teamBuilder.js` queries `community`; `enhanced-team-builder.js` uses `theme_circles`, `community`, `projects`, and `project_members`. These are separate team/project experiences, not callers of the CYNQ team tables. No direct references to `cynq_teams` or `cynq_team_members` were found in the three repositories searched.

Before removal:
- Confirm the CYNQ team feature is retired across any external clients, legacy/admin workflows, and operational scripts. Repository searches cannot rule out those callers.
- Preserve `cynq_cards`, all six records, its four RLS policies, its updated-at trigger, and all other columns/relationships.
- If approved, remove the two empty team tables and the now-unused nullable `cynq_cards.team_id` column/FK/index as one coordinated migration. The proposal is fail-closed by default, checks row counts and dependencies again, and uses RESTRICT rather than CASCADE.
- Do not execute the migration until product-owner confirmation and a current schema/data backup plus restore rehearsal are complete.

## Objects to preserve

The audit found dependencies or credible active use for the following objects. Empty row counts do not make them safe to remove.

- `presence_sessions`: used by web event-presence code and database functions. Its reported 18 MB total size is mostly indexes despite zero rows; investigate index/storage characteristics separately.
- `opportunity_engagement`: direct application use.
- `project_bids`: referenced by `get_start_sequence_data`.
- `project_requests`: notification trigger and project-request behavior.
- `discovery_dismissals`: dismissal/cooldown functions.
- `email_campaign_suppressions`: multiple function references.
- `hpe_research_consent`: privacy-sensitive consent structure.
- `hpoe_reusable_outcome`, `hpoe_outcome_transfer`, `hpoe_discovery_input`, `hpoe_meeting_origin`: active database-function dependencies.
- `hackathon_project_claims`, `hackathon_project_claim_codes`, `hackathon_claim_attempts`: claim, verification, and rate-limit functions.
- `profiles`: empty in this database, but required by BBS policies, views, and functions. This is distinct from Nearify's populated `profiles`.
- `node_interactions`: written by `assets/js/unified-network/action-resolver.js` and referenced by a database function.
- `user_achievements`: referenced by `get_start_sequence_data`.
- `hpe_research_window` and `hpe_outcome_response`: referenced by `assets/js/home-view.js`.
- `project_comments`: included in Realtime publication and has policies.
- `project_upvotes`: has triggers and policies.
- `organization_theme_sponsorships`: has a foreign key, policy, and historical index activity.
- `signals`: referenced by a foreign key from `feedback`.
- `feedback`: has an insert policy and relationships; its submission path was not located in the selected source files. Preserve until all routes and external callers are checked.

Other objects needing a fuller caller trace before any decision:
- `idea_comments`: empty, with an FK to ideas and three RLS policies.
- `project_comments`, `project_upvotes`, and `feedback`: preserve pending complete UI and external-route trace, as noted above.

## Nearify: do not remove based on emptiness

- `profiles`: core table; used by `Beacon/Services/ProfileService.swift`.
- `encounters`: empty, but `Beacon/Services/EncounterService.swift` writes/upserts encounter data. Investigate why expected records are not persisting; do not delete.
- `event_gatt_tokens`: client code, migrations, and functions exist. Feature is disabled by default; keep parked pending roadmap decision.
- `private_contacts`: owner-only saved-contact data; four RLS policies and historical index activity. A web route may exist outside the inspected iOS sources.
- `handshake_mailbox`: backend functions `handshake_post` and `handshake_take`; historical index activity and possible legacy web callers. Keep until all callers are traced. The internal table name is not a recommendation to use “handshake” in product UI.

## Evidence limitations

This was a targeted audit, not a proof that no caller exists anywhere.

- GitHub code search did not provide reliable complete coverage; likely source files and selected HTML entry points were inspected manually.
- Five shared-project Edge Functions were inspected; no candidate-table references were found in those inspected functions.
- The Nearify repository contains hundreds of source files and was only partially inspected.
- External clients, old deployed bundles, operational scripts, scheduled jobs, and integrations may not be represented in the inspected source.
- Database scan counters are cumulative since the recorded statistics reset on 2025-12-08. They are not proof of current use, and some recent activity may be from the audit itself.

## Required gates before any destructive migration

For each candidate, complete and record all of the following:

1. **Product-owner confirmation:** the feature or backup purpose is retired, and no current workflow depends on it.
2. **Caller trace:** search every repository, HTML entry point, deployed Edge Function, cron job, admin tool, and known external integration. Record exact search scope and results.
3. **Dependency snapshot:** re-check row count, constraints, indexes, triggers, policies, grants, views, functions, publications, and scheduled jobs immediately before change.
4. **Data and schema preservation:** export the table definition, grants, policies, indexes, constraints, triggers, and any data to a controlled backup location. Do not commit user data or database dumps to this repository.
5. **Restore rehearsal:** demonstrate that the backup can be restored in an isolated environment. A backup that has not been restore-tested is not a rollback plan.
6. **Change review:** prepare a separate, narrowly scoped migration with explicit preconditions and post-change verification. Review it before applying.
7. **Observation window:** monitor application errors and logs after any approved change. Keep the backup through an agreed retention period.

A table rename is not a safe substitute for this process: it can break clients just as a drop can, while creating a misleading sense of reversibility.

## Recommended sequence

1. Resolve the retention question for `messages_backup`.
2. Confirm whether `theme_actions` is a retired feature.
3. Confirm whether CYNQ teams are retired and review the `cynq_cards` FK separately.
4. Only then prepare individual migration PRs. Do not bundle all candidates into one irreversible cleanup.
5. Revisit `idea_comments`, `feedback`, and `signals` after complete caller tracing.

## Decision

**No production changes are authorized or performed by this proposal.** It is an audit record and a set of gates for later, separately reviewed migrations. No tables have been dropped, renamed, truncated, or modified, and no data has been moved.
