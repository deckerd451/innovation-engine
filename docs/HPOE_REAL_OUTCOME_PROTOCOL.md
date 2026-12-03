# HPOE real developmental outcome evaluation protocol

**Status: DRAFT, UNFROZEN.** Machine-readable plan: `PROTOCOL` in `scripts/hpoe-learning/real-outcome-protocol.js`. Its hash is the preregistration record. `assertFrozen()` refuses analysis until `status` is `frozen` and the hash matches the value recorded in the backlog *before* enrolment begins. Freezing it requires: the data contract agreed with Work (`docs/HPOE_EXPERIENCE_DATA_CONTRACT.md`), consent wording reviewed, the attribution columns deployed, and an operator able to hold the assignment key.

Synthetic benchmark results from #407 and #412 only qualify a candidate to enter this protocol. They are never evidence about people.

## 1. Question and estimand

Among consenting pilot members, does a single candidate orchestration strategy that passed offline validation increase **jointly reported reuse of an independently confirmed outcome within 30 days of acceptance**? The comparison is with the active strategy, without increasing declines or harming any recipe.

Estimand: intention-to-treat risk difference (candidate − control) over all randomized consented proposals, with declined proposals counted as non-success.

## 2. Population, unit and assignment

- **Eligible:** suggestion requests from members with valid learning consent. In **both** arms the candidate pool is restricted to consenting members *before* composition, so the arm cannot change who is eligible. Designated synthetic accounts are excluded.
- **Unit:** the suggestion request, clustered by initiator pseudonym. Every randomized request is analysed: if a strategy proposes nobody, or the invitation is declined, the request counts as a non-success.
- **Assignment:** 1:1 by keyed HMAC of the request reference (`assignArm`), computed before composition. The operator holds the key, so neither agents nor members can predict or choose arms. Each assignment is recorded in a non-cascading ledger (arm, recipe, time; no person) so withdrawals remain countable per arm.
- **Ethics of arms:** both arms use only behaviours already acceptable in production. They differ in composition and timing, never in consent, privacy or voluntariness. Every invitation remains voluntary, and declining has no consequence.

## 3. Endpoints

| Type | Endpoint |
| --- | --- |
| Primary (proxy) | Joint reuse of an independently confirmed outcome within 30 days of acceptance |
| Secondary | Independent outcome confirmation; joint action confirmation; follow-on reuse in a distinct collaboration within 60 days |
| Burden | Decline rate; confirmed-but-never-reused outcomes |
| Excluded from all decisions | Invitations, acceptances, sessions, clicks, proposal counts |

**Proxy safeguards.** In the #418 adversarial suite, choosing previously connected pairs inflated joint-reuse reports without improving development. So candidate strategies may not use prior-connection data to choose pairs unless preregistered. The share of previously connected pairs is reported per arm, and an arm difference above 0.10 makes the result inconclusive. Independent outcome confirmation is a sensitivity endpoint that must not move against the primary.

The primary endpoint shows that something a pair produced was used again by both of them. It is **not** a direct measure of skill, confidence, opportunity or wellbeing. Any report must say so. A direct consented developmental instrument is an open question in the data contract.

## 4. Sample size and timing

Enrolment is sized for **both** the primary endpoint and the burden guardrail (`requiredEnrolment`):

- **Primary:** control rate 0.10, minimum important difference 0.08, two-sided α 0.05, power 0.80, design effect 1.2 → 353 per arm.
- **Decline non-inferiority:** assumed decline rate 0.30, margin 0.08, same α, power and design effect → **619 per arm**. This is the binding requirement.

A first draft used a 0.05 decline margin and sized only for the primary endpoint. Simulated method validation showed that design could never pass its own burden guardrail even with no true difference, so it was corrected before freezing.

At pilot scale, 619 proposals per arm may take a long time to accrue. If enrolment cannot reach it, the protocol reports estimates with intervals and the decision is `inconclusive`. Nobody may lower the bar after seeing data.

There is one interim look at 50% enrolment, **for harm only**. Enrolment stops if the decline difference has a lower bound above 0.10, or the primary difference has an upper bound below 0 at α 0.001. There is no early stop for benefit.

## 5. Bias and uncertainty

- **Uncertainty:** Newcombe hybrid score interval and initiator-cluster bootstrap. For both the primary endpoint and declines, the reported interval is the wider of the two.
- **Recipe subgroups:** reported with intervals and never used to claim benefit. Any assessed recipe with a point estimate below −0.05, or an interval entirely below zero, blocks support. Suppressed recipes are reported as unassessed.
- **Fixed parameters:** analysis α and the minimum cell come only from the frozen plan; there are no caller overrides. The real decision function refuses to run unless the module's own plan is frozen and matches the recorded hash.
- **Selection bias:** randomization happens only after consent, so arms are comparable to each other. The results generalize only to people who consent to learning. Consent rate is reported as an aggregate, and no attempt is made to model non-consenters.
- **Confounding:** the primary analysis is randomized. Legacy, unattributed episodes may be analysed only with stratified IPW (`ipwRiskDifference`) and reported with E-values (`eValue`) and units lost to non-overlap, labelled hypothesis-generating.
- **Withdrawal:** a withdrawn member's units leave the snapshot. Per-arm withdrawn counts come from the assignment ledger and must reconcile with the snapshot, or the result is inconclusive. Counts are reported, suppressed below 10. Manski bounds treat withdrawn units as worst and best case. If the bounds include zero or harm, the result cannot support a candidate.
- **Multiplicity:** one candidate, one primary endpoint. Additional candidates need a new preregistration.
- **Analytic flexibility:** endpoints, windows, estimators, margins and decision rule are fixed in `PROTOCOL` and hashed. Deviations are reported as deviations.

## 6. Privacy

Data stays in the operator environment as an ephemeral, consent-filtered, pseudonymous snapshot with no descriptions or free text. `analyzeITT` output is **operator-only**. Only `exportableReport` output may leave that environment. It publishes a statistic only when every cell it depends on (successes and non-successes in both arms, per recipe, and withdrawn counts) is at least 10. Otherwise a published difference plus arm sizes could reconstruct a suppressed count. Nothing is sent to external inference. No paid infrastructure is needed.

## 7. Independent validation and decision

1. The operator records the snapshot hash and runs the frozen analysis code (by commit) to produce the report.
2. An independent validator, distinct from the proposer, operator and author, reruns the same commit on the same snapshot. The report hash must match.
3. No positive decision is possible before the preregistered enrolment is complete. Early looks can only stop for harm.
4. `decide()` checks that the module's own `PROTOCOL` is frozen and matches the recorded hash. It then returns `harm`, `inconclusive` or `candidate-supported-for-release-review`, never "promote". `applyDecisionRule()` exists only for method validation on simulated data.
5. Even a supported result goes into a separate, human-reviewed release PR under the existing release gate. Production strategy promotion remains disabled in code (the strategy registry refuses any production environment).

## 8. Method validation (simulated, not evidence)

`scripts/tests/test-hpoe-learning-protocol.js` checks that, on simulated units with known effects:

- the estimators recover the true difference
- the null is not falsely supported
- withdrawal bounds widen with withdrawal
- small cells are suppressed
- assignment is balanced, deterministic with the key and unpredictable without it
- E-values and sample sizes match published values
