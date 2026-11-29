# XP and level are untrusted display data

`community.xp` and `community.level` (and the streak and quest state shown with them) are **member-editable display data**.
The XP feature in `assets/js/daily-engagement.js` computes them in the browser and writes them to the member's own `community` row.
Any signed-in member can therefore set their own XP and level to any value. This is how the feature works, and it is kept on purpose: XP is a light motivational display, not a record of anything.

## Rule

XP, level, streaks and quests must **never** be used as:

- evidence of capability, contribution or participation
- a capability score, ranking or reputation signal
- verification that work was done
- an input to recommendations, matching, the Daily Brief, suggestions, Capability Memory, HPOE, Nearify features or any other intelligence logic

They may be shown to the member themselves, in their own progress panels, and in admin views, labelled as XP.

Evidence comes from the sources that were built for it, such as Capability Memory verification, bilateral HPOE confirmation and project task records. Each source keeps its own provenance and permissions.

## Enforcement

- `scripts/tests/test-xp-not-evidence.js` fails if evidence, capability or recommendation code (browser modules, Edge Functions or the related SQL migrations) reads XP or level.
- `supabase/sql/migrations/20261129d_award_xp_execute_revoke.sql` stops members from calling `award_xp`, an unused server function. That function could add any amount of XP and write `activity_log` rows with a caller-chosen action. Revoking it does not make XP trustworthy, and it is not meant to.

## Related open issue: `activity_log` is not trusted either

The live `activity_log` table accepts inserts that are not reliably bound to the caller, so its rows, including `task_completed` and other task events, could be fabricated. This is being investigated separately and is **not** changed here.

Until that investigation finishes, treat `activity_log` as untrusted: do not use it as evidence of completed work, contribution or participation. For task completion, read the project task record itself (`project_tasks.completed_at` under its existing access rules).
