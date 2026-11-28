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
**Status:** Scoped reuse and planner-driven initiation are merged in #406 and #409. [Three-account release procedure](HPOE_PROPAGATION_RELEASE.md). Production migrations and flag remain gated pending a third designated account and an authenticated smoke test. Codex owns the branching, convergence and repeat-cycle fixtures on `hpoe-propagation-validation`; Claude #407 owns offline evaluation.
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

**Active claim (2026-11-28T17:20Z):** Claude Code session `session_01P7eC6Y7rZXQnDEfN7QGyJb`, branch `hpoe-experiential-learning`. Offline, synthetic-only experiential learning loop: permission-aware experience memory with withdrawal, stratified pattern recognition, versioned strategy registry with gated reversible activation (offline only), multi-domain seeded benchmark, paired strategy evaluation with benefit/burden/equity guardrails, and independent re-validation. Paths: new `scripts/hpoe-learning/**`, `scripts/hpoe-self-improvement.js`, `scripts/tests/test-hpoe-learning-*.js`, `docs/HPOE_EXPERIENTIAL_LEARNING.md`, this backlog entry. Reads (does not edit) `assets/js/hpoe-compose.js`. No collaboration schema, SQL, production adapter or UI changes. Acceptance: `npm test` and `npm run lint` pass; benchmark reproducible from seeds; an engagement-maximizing strategy is rejected; withdrawn experience is provably excluded; no production promotion path.

## Agent claim format
Record agent/session identifier, UTC timestamp, branch, task, paths to be edited, dependencies, acceptance criteria and current status in the relevant PR, or propose a short backlog change PR. Claims are advisory, not mutual exclusion. Keep agent sessions from editing overlapping files. After merge, update backlog and remove stale claims. 
