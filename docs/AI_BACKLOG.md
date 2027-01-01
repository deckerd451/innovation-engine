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

**Implemented in PR #407 (2026-11-28, Claude Code session `session_01P7eC6Y7rZXQnDEfN7QGyJb`, branch `hpoe-experiential-learning`):** offline, synthetic-only experiential learning loop, see `docs/HPOE_EXPERIENTIAL_LEARNING.md`. It covers permission-aware experience memory (consent, expiry, withdrawal tombstones, pseudonyms, cohort suppression, tamper-evident log), domain-stratified pattern recognition, versioned strategies around `compose()`, a six-domain seeded benchmark, paired evaluation (benefit, burden, learner and safety guardrails; engagement diagnostic only), independent validation (reproduction, held-out seeds, perturbed simulators, claims lint), and an offline-only registry with gated activation, canary and rollback. Over four reproducible rounds the loop rejected a burden-cutting but benefit-losing change, scoped the hold-for-prerequisites change to its evidence, and activated it offline after validation. The engagement-maximizing control is rejected. **Not** deployed, no real data, no production planner change.

**Privacy remediation (2026-11-29, `14602b6`), after Work's review 6100894901:**
- The consented-real opt-in is enforced on reopen, query and aggregate, and is fixed at construction.
- Query results are detached, and every save and load revalidates against the allowlist.
- Per-cell small-count suppression was added (count and complement must both be at least `minCohort`).
- **Open limitation:** differencing across overlapping queries is not prevented. A fixed query set, release tracking and steward review are required before any real-mode use.

**Awaiting approval from a qualified separate reviewer on the exact head.** Integration order: #407, then #412, then #418, then #419.
**Next eligible P2 work:** (a) a reviewed migration and RLS table for learning-consented, de-identified episodes, with the adapter emitting the `experience-memory` shape (needs coordination with the P1 propagation owner); (b) add `outcomeFollowUp` (#404) and propagation strategies to the registry as additional strategy families; (c) a pre-registered sequential design for real-data evaluation; (d) a separate, release-gated PR if a validated strategy is proposed for the production planner.

**In review, PR #412 (2026-11-28, Claude Code session `session_01P7eC6Y7rZXQnDEfN7QGyJb`, branch `hpoe-consented-experience`, stacked on #407):** offline only.
- **Proposed data contract.** `docs/HPOE_EXPERIENCE_DATA_CONTRACT.md` is **proposed, awaiting Work sign-off**. A consumer adapter gated on consent from both members is tested on fixtures.
- **Strategy families.** Each family has its own offline registry:
  - propagation: a two-generation benchmark. The after-confirmation follow-on was validated and activated offline only.
  - follow-up (#404): fixture-aligned; activation is refused because fixtures do not measure benefit.
- **Real-outcome protocol.** `docs/HPOE_REAL_OUTCOME_PROTOCOL.md` is **draft, unfrozen**. It has concealed assignment and 619 proposals per arm, sized for decline non-inferiority. It uses cluster-robust intervals, withdrawal bounds, and IPW with E-values for observational data. Its decision rule never promotes to production.

No `supabase/**`, `assets/**` or UI edits.
**Contract agreed (2026-11-28):** rows 1–3 (learning consent, server-assigned strategy and planner provenance, first-transition timestamps) form the initial additive migration, **owned by Work**. Rows 4–5 (withdrawal accounting, snapshot export) are deferred until their semantics and the Vault key lifecycle are verified. Follow-ons are target-only. See `docs/HPOE_EXPERIENCE_DATA_CONTRACT.md`. Open with Work: pseudonym format confirmation and a `previouslyConnected` boolean for the proxy safeguard. The protocol stays unfrozen until rows 4–5 exist.

**In review, PR #418 (2026-11-28, Claude Code session `session_01P7eC6Y7rZXQnDEfN7QGyJb`, branch `hpoe-transfer-learning`, stacked on #412):** offline and synthetic only. It adds six scenario families on #413's planner (prerequisite, team-size, indirect-discovery, branching, convergence, repeated), cross-domain transfer learning, and adversarial and evaluation-gaming suites (`docs/HPOE_TRANSFER_AND_ROBUSTNESS.md`). After the independent review, only `prerequisite: plan` survives every check. It is activated in the offline registry only. Across held-out domains, the transfer learner was harmful in 0 of 36 folds versus 16 of 36 for a naive per-domain learner. "Plan explicit intermediate steps" is the one replicated cross-family principle. The review also reversed the earlier offline activations of branching and repeated propagation. No production promotion.
**Next eligible P2 work:** a direct developmental-instrument proposal (needs separate review per Work); a time-to-outcome model so delays are costed in every family; a strategy-interaction search beyond main effects, with the same transfer gates; wiring `previouslyConnected` into the protocol once Work confirms it.

## P3 — "Member since" (month and year) on member profiles and the Yarn Wall
**Status:** **Deferred** (operator decision, 2026-12-15) until reliable historical membership dates are available. Documented future enhancement; no work scheduled.
- Show "Member since Month YYYY" on Innovation Engine member profiles and in the Clubhouse Yarn Wall member detail panel.
- Respect profile visibility: nothing for hidden (`is_hidden`) or disabled profiles, and only where the viewer can already see that profile. Never shown in lists, sorts or filters.
- Omit unknown or unreliable dates rather than guessing.
- No seniority rankings, badges, tenure tiers, "longest-serving" lists or sorting by date.

**Data finding (read-only check, 2026-12-15):** there is **no reliable original community membership date** in the database.
- `community.created_at` is present for every profile, but it records when the **Innovation Engine profile** was created. The earliest is 2025-03-24 (Innovation Engine profiles began then), and the launch month alone holds about a quarter of all profiles. Members who joined CharlestonHacks earlier (for example through Meetup) show their Innovation Engine date, not their community date.
- Most profiles are not linked to a sign-in account. A few profiles predate their account, and a few were created more than 30 days after it (imported, then claimed). So the date can describe an import, not a person's decision to join.
- The February 2026 sign-in migration did **not** reset dates (checked against `community_backup_pre_oauth_migration`).
- No other table holds a community join date (`joined_at` columns are for projects, teams, themes and organizations).

**Decided (2026-12-15):** do **not** add a self-reported date field, and do **not** substitute profile creation dates (`community.created_at`) or any label based on them. Revisit only when an authoritative historical source of community membership dates exists and can be matched without publishing member data.

**Acceptance:** month and year only; omitted when unknown or hidden; no ranking or badges; tests for hidden, disabled, unknown and visible profiles on both surfaces; Yarn Wall change in the Clubhouse PR series, with its real-schema integration test updated.

## Agent claim format
Record agent/session identifier, UTC timestamp, branch, task, paths to be edited, dependencies, acceptance criteria and current status in the relevant PR, or propose a short backlog change PR. Claims are advisory, not mutual exclusion. Keep agent sessions from editing overlapping files. After merge, update backlog and remove stale claims. 


**Completed (2026-12-11, PR #531):** IE consumes Nearify's exact referral marker and retains its existing device-local co-brand.

**Active claim (2026-12-11T21:35Z):** Codex Work Mode, branch `codex/skip-reflection-anon`, owns the signed-out reflection startup guard and verification of the existing idea-to-Discover journey. Paths: `assets/js/start-daily-digest.js`, `scripts/tests/browser/run-front-door.mjs`, plus a focused deterministic regression test if practical. Acceptance: anonymous front-door visits do not call authenticated reflection/START data or emit the `User not authenticated` console error; authenticated Home and the front-door idea survive sign-in and open Discover once at phone and desktop widths; no auth, API, DB, consent, or member-data behavior changes. Status: implemented in PR #532; awaiting independent review.
