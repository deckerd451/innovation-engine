# Innovation Engine AI development backlog
GitHub Issues are disabled. This backlog and the related pull requests are the coordination queue. Update via small PRs and reconcile concurrent changes; do not commit private or operational secrets.

## P0 — Production release gate: private reusable outcomes
**Status:** Closed on 2026-11-28. Production migration, designated-account smoke, privilege verification, and live activation passed by operator report. The Home flag is live for the existing pilot audience. **Owner:** operator for production evidence; engineering agent for release checks. **Source:** merged #399, #401, #405.
- Verify production project and prerequisite collaboration schema.
- Apply `supabase/sql/migrations/20261201_hpoe_reusable_outcomes.sql` exactly once, unless already applied. Do NOT reapply quota SQL.
- Read-only verify table and RPC signatures.
- Using designated existing synthetic test accounts only, test creation, independent confirmation, one and two reuse reports, changed next suggestion, withdrawal, denial and privacy.
- Only then separately enable the off-by-default `HPOEReusableOutcomes` Home feature for existing allowlist, after reviewing the test result; keep research off.
**Evidence:** The operator reported successful migration and a designated two-account production smoke covering aspiration interpretation, complementary capability discovery, invitation and acceptance, joint action confirmation, asset recording, independent outcome confirmation, mutual reuse permission, reuse reports, adaptive follow-up, withdrawal and recommendation reversal. Synthetic records are excluded from real developmental evidence. The operator reported RLS enabled, no direct table privileges for anon or authenticated, and no anonymous execute privilege for either RPC. Disposable database tests cover unrelated signed-in accounts, independent confirmation, and withdrawal. The operator verified the form in authenticated production Home without DevTools and confirmed that the withdrawn test outcome remained absent. **Caution:** rollback deletes reusable-outcome records; do not use without data-handling approval.

## P1 — Cross-collaboration developmental propagation
**Status:** Scoped reuse is merged in #406, with the production migration and UI flag still gated. It covers dual source authorization, exact accepted target binding, expiry, withdrawal and independent target reuse reports. Automated checks passed with synthetic data. Codex claims the trusted planner adapter and planner-driven initiation on `hpoe-planner-follow-on` in #406. Production activation will require designated-account validation. **Source:** #399–#402, #406.
- Implement scoped revocable authorization for a confirmed output to be reused for an explicitly named target objective/team, with independent consent as appropriate.
- Build trusted production adapter supplying permission-filtered evidence to compositional planner; reject expired, withdrawn, private or out-of-scope outcomes.
- Create distinct follow-on collaboration with voluntary invitations and provenance from source outcome to target collaboration, without exposing identity/description before consent.
- Record actual independently attested reuse in new collaboration, not only reports within original pair.
- Validate across multiple domains with database RLS tests, real auth synthetic accounts, browser/mobile/accessibility tests, security review and rollback.
**Evidence:** PR, tests, gated deployment. **Risk:** consent and cross-team privacy; keep feature off until validated.

## P2 — Experience-informed self-improvement
**Status:** Fixed-fixture evaluation delivered with #404. It compares versioned follow-up strategies for phase alignment and guards against premature adaptation. Claude owns the offline experiential learning and evaluation continuation in #407. Consented real-outcome evaluation and strategy promotion remain independent release steps.
- Versioned, inspectable orchestration strategies and evaluated comparisons against fixed and eventual consented real-outcome datasets.
- Distinguish feasibility and human developmental benefits from engagement, coverage and generated suggestion count.
- Never autonomously promote production algorithms without independent evaluations and release controls.

## Agent claim format
Record agent/session identifier, UTC timestamp, branch, task, paths to be edited, dependencies, acceptance criteria and current status in the relevant PR, or propose a short backlog change PR. PR comments are advisory. Use the Git reservation command in AI_ORCHESTRATION.md for eligible tasks in the machine-readable queue. Keep agent sessions from editing overlapping files. After merge, update backlog and remove stale claims.

## Machine-readable queue
[AI development state](ai-development-state.json) records dependencies, linked PRs, provider slot limits and human-only prerequisites for the tasks the reporting workflow tracks. Update the JSON and any affected backlog narrative together when recording new work or reconciling a closed PR.
