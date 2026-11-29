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

**In review, PR #419 (2026-11-28, Claude Code session `session_01P7eC6Y7rZXQnDEfN7QGyJb`, branch `hpoe-compounding`, stacked on #418):** offline and synthetic only (`docs/HPOE_COMPOUNDING_AND_MEASUREMENT.md`).
- **Compounding environment:** a multi-generation population (capabilities, decay, reusable outcomes, hidden agency and opportunity). Capability coverage is the binding bottleneck, and decay produces the diminishing returns.
- **Combinatorial discovery:** combinations add nothing detectable over plan and hold alone (+0.18, CI −0.005 to 0.36). No synergy was detected; the 80%-power floor is 1.78 for the median interaction and 2.54 for the least-powered. Plan and hold passed every check and was activated in the offline registry only. Capability investment raises reach but fails burden efficiency.
- **Direct developmental measurement:** Index v1 counts a capability only if it is demonstrated at two separate follow-ups. It tracks truth at r 0.82 with no engagement contamination. Coaching inflates v0 by 222% and v1 by 26%, and the residual is caught by a new mechanism-consistency guardrail. The instrument schema is a proposal needing separate review.
- **Efficiency:** futility stopping saves 23% of confirmation compute with 0 false stops; search methods are equivalent at equal budgets.
- **Reviews:** two independent reviews, all findings fixed.

No production promotion.
**Active extension of #419 (2026-11-28T20:35Z, same session and branch, consolidated to avoid a new PR):** capability-generating intelligence, offline and synthetic only. The work:
- strategies that target constraining capability gaps, using observable frequency or same-generation leverage
- personalised voluntary learning pathways combining instruction, practice, mentorship, real-world application and spaced reinforcement
- retention and consolidation against decay
- apprentice placement, so new capabilities feed later opportunities
- learner selection that broadens benefit without forcing outcomes
- an invest-versus-match horizon analysis

These are compared against the plan-and-hold baseline at equal evaluation budgets, on held-out populations and under changed assumptions, with adversarial controls (agency violation, cream-skimming, credential mills). Paths: `scripts/hpoe-learning/{population,capability-generation}.js`, `scripts/hpoe-capability-evaluation.js`, `scripts/tests/test-hpoe-learning-capability.js`, `docs/HPOE_CAPABILITY_GENERATION.md`, this entry.

**Status (2026-11-28T23:00Z): implemented and independently reviewed.** See `docs/HPOE_CAPABILITY_GENERATION.md`. The review found 8 issues, all fixed:
- a free retention option
- a process signal that only pathway arms had
- a truth metric blind to matching cost
- undercounted burden

After the fixes, **no capability strategy beats plan-and-hold, and the baseline stays active.** Investment trades current collaborations for development. Over 10 generations, targeted instruction without retention adds development (+1.4 to +2.3) with no clear matching cost; this is a hypothesis. Mentor scarcity removes the gain, and retention results hinge on an unmeasured efficacy assumption. Paths in `paired-evaluation.js` (process keys) were also touched. Production promotion is still disabled.

**Preregistered confirmation (2026-11-29, concluded): NOT CONFIRMED.** See `docs/HPOE_CAPABILITY_CONFIRMATION.md`. The frozen protocol and raw results are under `docs/preregistrations/`.
- P1–P4 were met.
- P5 (independent validation, on burden per benefit) and P6 (acquisition ×0.67 successes) were not.
- Plan-and-hold remains the active offline baseline. An independent reviewer reproduced the run and concurred.

**Cycle concluded.** Per operator direction (2026-11-29), there are no further simulation experiments, strategy development or production changes in this cycle. The session remains available only to fix defects found in independent review.

**#407 privacy remediation (`14602b6`)** fixed two defects:
- the consented-real gate at reopen, query and aggregate
- detached query results, with allowlist revalidation on save and load

Per-cell small-count suppression was added. **Open real-data limitation:** differencing across overlapping queries is not prevented. This needs a fixed query set, release tracking and steward review before any real-mode use.

**Integration order (per Work):** #407, then #412, then #418, then #419. Each step needs approval from a qualified separate reviewer on the exact head, then restaging and repeated checks. Nothing is to be merged by Claude.

**Next eligible P2 work (not in this cycle):**
- counterfactual success attribution
- mentor capacity as the binding constraint
- a real-world measurement design for durable acquisition, which needs Work and ethics review
- an instrument-protocol design for different verifiers and practical tasks, for ethics review (coordinate with Work)
- a larger screen to bring the detectable interaction size below 1.0
- stronger capability-coverage interventions (single sessions are too weak to move the bottleneck)

## Agent claim format
Record agent/session identifier, UTC timestamp, branch, task, paths to be edited, dependencies, acceptance criteria and current status in the relevant PR, or propose a short backlog change PR. Claims are advisory, not mutual exclusion. Keep agent sessions from editing overlapping files. After merge, update backlog and remove stale claims. 
