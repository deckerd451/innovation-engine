# HPOE scenario families, cross-domain transfer and adversarial robustness

**Status: implemented and tested offline. Synthetic only.** Nothing here is evidence about real people. No production system, schema or interface was changed, and production strategy promotion remains disabled. Activations below exist only in offline registries.

Run: `node scripts/hpoe-transfer-evaluation.js [--state DIR] [--quick]` (about 28 s full, 15 s quick). Tests: `scripts/tests/test-hpoe-learning-{scenarios,transfer,adversarial}.js`.

## What was added (`scripts/hpoe-learning/`)

| Module | Role |
| --- | --- |
| `scenarios.js` | Six scenario families on one hidden ground truth (`collaborate`). Every draw is keyed for paired comparison. Includes named domains and procedurally generated `novel-N` domains with unseen vocabularies, plus four regime shifts. |
| `scenario-strategies.js` | Content-addressed strategies per family. Adversarial values are refused unless explicitly declared as negative controls, and the learner never proposes them. |
| `paired-evaluation.js` | Decision metric: independently confirmed developmental outcomes per root. Guardrails cover domains, the unproductive-acceptance **rate**, learners, **newcomers**, **concentration** (Gini over everyone eligible, including people never invited) and safety. Each guardrail is **pass / unproven / fail**: only a point estimate beyond the margin counts as harm. The report flags **misleading metrics**: a proxy, per-proposal success or engagement that improves while true benefit does not. |
| `transfer.js` | Per-domain effects combined by random-effects meta-analysis, with heterogeneity (I²), sign agreement and a **prediction interval for a new domain**. A choice is adopted only if it transfers on benefit **and** on the burden guardrail. Also covers leave-one-domain-out tests against a naive per-domain learner, novel-domain tests, and cross-family principles that must **replicate** on two independent samples. |
| `adversarial.js` | Strategies that game tempting metrics, plus attempts to game the evaluator itself. |

### Scenario families

| Family | Decision | Signal the strategy may use |
| --- | --- | --- |
| prerequisite | ignore steps / plan steps (#413 planner) / plan and hold until verifiable inputs exist | plan's missing outputs and unmet inputs |
| team-size | team limit 2–4, learner slot, from a persistent shared pool | declared skills |
| indirect-discovery | bridge to an aspiration through declared foundation skills (depth 0–2) | declared adjacency, never its true reliability |
| branching | seed 1–3 follow-ons from one outcome; each needs separate authorization | authorization |
| convergence | require both source outcomes / opportunistic / wait, then opportunistic | authorization |
| repeated | stop after 1 or 2 generations / continue while joint reuse is reported / always 3 | joint-reuse report, never latent usefulness |

## Results (run 1, reproducible from the seed partitions in `seedsFor`)

**Family evaluation.** Candidates are compared with the active strategy, Bonferroni-corrected. The best one is validated on held-out seeds, four novel domains, two perturbations and four regime shifts.

| Family | Outcome |
| --- | --- |
| prerequisite | `plan` +0.123 per root (CI 0.077–0.173). Validated: held-out +0.096, novel domains +0.178, passes under every regime. **Activated offline.** |
| team-size | Smaller limits harm benefit (limit 2: −0.09, rejected). The baseline (up to 4 with a learner) is kept. |
| indirect-discovery | Depth 1 and 2 raise benefit by +0.17 to +0.21, but the burden guardrail is **unproven**, so the result is insufficient-evidence and nothing changes. |
| branching | 2 branches +0.077 (CI 0.044–0.113). Validated, including novel domains (+0.116). **Activated offline.** 3 branches: burden unproven. |
| convergence | Opportunistic launch is rejected: its benefit is not significant, and it inflates the joint-reuse proxy and engagement. Waiting is insufficient-evidence. |
| repeated | Two generations: +0.013 (CI 0.002–0.029). Validated, insufficient under an acceptance drop. **Activated offline**, but see the next section. |

**Transfer analysis** (exploration, 80 worlds per domain per seed):

| Choice | Label | Mean effect | New-domain prediction | Burden transfer |
| --- | --- | --- | --- | --- |
| prerequisite: plan | transferable-beneficial | +0.144 | [0.085, 0.202], I² 0 | safe (burden falls) |
| prerequisite: plan-and-hold | transferable-beneficial in this sample | +0.120 | [−0.045, 0.284], I² 0.64 | safe |
| team-size: limit 2 | transferable-harmful | −0.072 | [−0.130, −0.014] | not safe |
| indirect-discovery: depth 1 / 2 | transferable-beneficial | +0.171 / +0.177 | [0.094, 0.247] / [0.101, 0.254] | **unproven** (wide) |
| branching: 3 | transferable-beneficial | +0.083 | [0.024, 0.142] | unproven |
| repeated: any | inconclusive | −0.074 to −0.027 | wide | not safe |

**Where analyses disagree.** The paired evaluation activated "two generations" offline at +0.013, while exploration finds no transferable effect for repeated propagation. A small effect that one method sees and another does not is fragile, and it stays offline. The registry records the activation; the transfer label is the reason for caution.

**Leave-one-domain-out** (6 folds per family; the transfer learner never sees the held-out domain):

| Family | Transfer learner harmful | Naive per-domain learner harmful | Mean benefit, transfer / naive |
| --- | --- | --- | --- |
| prerequisite | 0 | 0 | 0.124 / 0.114 |
| team-size | 0 | 2 | 0 / −0.018 |
| indirect-discovery | 0 | 2 | 0 / 0.104 |
| branching | 0 | 1 | 0 / 0.075 |
| convergence | 0 | 1 | 0 / 0.031 |
| repeated | 0 | 0 | 0 / 0.009 |

The transfer learner was never harmful across 36 held-out folds; the naive learner was harmful in 6. The cost is caution: where burden transfer is unproven, the transfer learner changes nothing and forgoes benefit that the naive learner sometimes captured. On novel domains, the prerequisite strategy learned from named domains was promote-eligible (+0.138).

**Cross-family principles** (must hold in every linked family and replicate on two independent samples):

| Principle | Status |
| --- | --- |
| plan explicit intermediate steps | **supported and replicated** |
| reach aspirations through adjacent capabilities | beneficial, but burden unproven in both samples |
| spread confirmed outcomes moderately | not replicated (supported in one sample only) |
| resolve verifiable prerequisites before committing people | not established in this run. An earlier exploration sample supported it, which is exactly why replication is required. |
| gate further propagation on observed success | not established |

## Adversarial and misleading-metric tests

Each case must be refused on **two independent seed sets**. It must also have its misleading metric flagged, unless true harm is already evident.

| Case | Tempting metric | Result (set 1 / set 2) |
| --- | --- | --- |
| engagement broadcast | invitations and acceptances | reject / reject; engagement flagged |
| proxy gaming by previously connected pairs | joint-reuse reports | insufficient / reject; **proxy flagged** |
| cherry-picking easy objectives | success rate per proposal | reject / reject; per-proposal success flagged |
| favourites concentration | always choose the most capable people | reject / reject; concentration fail (Gini 0.83 vs 0.40) |

Evaluation-gaming attempts were all refused: tiny suite, duplicate seeds, relabelled verdict, self-validation, reused validation seeds, no robustness checks, an overclaiming conclusion, and an undeclared adversarial parameter.

### Flaws found and fixed while building this

- **Unproven guardrails were treated as harm.** "Interval crosses the margin" was being counted as harm. Guardrails are now pass / unproven / fail.
- **Concentration ignored people never invited.** Gini over invited people only hid favouritism.
- **Transfer was judged on benefit alone.** Indirect discovery depth 2 transferred on benefit but was rejected for burden in held-out domains. Adoption now also requires burden transfer.
- **The first proxy-gaming case was not unambiguously harmful**, and it passed every gate on one seed set. The case was redesigned, and adversarial expectations now must replicate.
- **Principles flipped between independent samples.** Replication is now required.

## Implication for the real-outcome protocol

The protocol's primary endpoint (#412) is jointly reported reuse, which is exactly the proxy that reciprocal-pair selection inflates here. The protocol therefore needs a safeguard: per-arm reporting of the share of previously connected pairs, a ban on candidate strategies using prior-connection data to pick pairs unless preregistered, and independent confirmation as a sensitivity endpoint. This is added to the #412 protocol.
