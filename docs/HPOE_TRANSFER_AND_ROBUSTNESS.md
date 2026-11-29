# HPOE scenario families, cross-domain transfer and adversarial robustness

**Status: implemented and tested offline. Synthetic only.** Nothing here is evidence about real people. No production system, schema or interface was changed, and production strategy promotion remains disabled. Activations below exist only in offline registries.

Run: `node scripts/hpoe-transfer-evaluation.js [--state DIR] [--quick]` (about 25 s full). `--quick` is a smoke test: its suites are below the minimum root counts, so it cannot validate or activate anything. Tests: `scripts/tests/test-hpoe-learning-{scenarios,transfer,adversarial}.js`.

## What was added (`scripts/hpoe-learning/`)

| Module | Role |
| --- | --- |
| `scenarios.js` | Six scenario families on one hidden ground truth (`collaborate`). Every draw is keyed for paired comparison. Includes named domains and procedurally generated `novel-N` domains with unseen vocabularies, plus four regime shifts. |
| `scenario-strategies.js` | Content-addressed strategies per family. Adversarial values are refused unless explicitly declared as negative controls, and the learner never proposes them. |
| `paired-evaluation.js` | Decision metric: independently confirmed developmental outcomes per root. Guardrails cover domain margins relative to baseline, the unproductive-acceptance **rate**, **burden per added outcome** (no worse than the baseline's exchange rate), learners, **newcomers**, **concentration** (repeat invitations per invited person) and safety. Each guardrail is **pass / unproven / fail**: only a point estimate beyond the margin counts as harm. The report flags **misleading metrics**: a proxy, per-proposal success or engagement that improves while true benefit does not. |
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

## Results (run 1, after the independent review; reproducible from `seedsFor`)

**Family evaluation.** Candidates are compared with the active strategy, Bonferroni-corrected. The best one is validated on held-out seeds, four novel domains, two perturbations and four regime shifts, and the registry refuses activation unless every required check ran.

| Family | Outcome |
| --- | --- |
| prerequisite | `plan` +0.123 per root (CI 0.075–0.175). Validated: held-out +0.096, novel domains +0.178, perturbations +0.127 and +0.133, and promote-eligible under all four regimes. **Activated offline.** |
| team-size | Smaller limits lose benefit in some domain beyond its relative margin (limit 2: −0.09, rejected). The baseline is kept. |
| indirect-discovery | +0.17 to +0.21 benefit, but **rejected on burden efficiency**: each added outcome costs more unproductive acceptances than the baseline's own ratio. |
| branching | +0.14 (2 branches) and +0.26 (3 branches), but **rejected**. It fails burden efficiency, and concentration fails because the source pair is repeatedly stretched across branches. |
| convergence | Both alternatives are rejected on burden efficiency. Opportunistic launch also fails the burden-rate guard. |
| repeated | Two and three generations are rejected on burden efficiency. Continuing while joint reuse is reported is insufficient-evidence. |

**What the review changed.** Before the review, branching (2) and repeated (two generations) were activated offline. Both reversals came from fixing my own simulator and gates: the burden guard checked only the rate, and branching's cost to the source pair was dead code. The corrected evaluation rejects both. Prerequisite planning is now the only family change that survives every check.

**Transfer analysis** (exploration, 80 worlds per domain per seed; Student-t prediction intervals with k−2 df; at least 5 domains; burden must transfer on rate **and** per root):

| Choice | Label | Mean effect | New-domain prediction | Burden transfer |
| --- | --- | --- | --- | --- |
| prerequisite: plan | transferable-beneficial | +0.144 | [0.060, 0.227], I² 0 | **safe**: rate falls; per-root burden rises within the baseline exchange rate |
| prerequisite: plan-and-hold | domain-specific | +0.120 | [−0.113, 0.353], I² 0.64 | not safe |
| team-size: limit 2 | transferable-harmful | −0.155 | [−0.273, −0.038] | — |
| indirect-discovery: depth 1 / 2 | transferable-beneficial on benefit | +0.171 / +0.177 | [0.063, 0.278] / [0.068, 0.287] | **not safe** |
| branching: 3 | transferable-beneficial on benefit | +0.179 | [0.046, 0.311] | **not safe** |
| convergence, repeated | inconclusive | — | wide | — |

**Leave-one-domain-out** (6 folds per family; the transfer learner never sees the held-out domain):

| Family | Transfer learner harmful | Naive per-domain learner harmful | Mean benefit, transfer / naive |
| --- | --- | --- | --- |
| prerequisite | 0 | 0 | 0.126 / 0.114 |
| team-size | 0 | 2 | 0 / −0.018 |
| indirect-discovery | 0 | 4 | 0 / 0.104 |
| branching | 0 | 5 | 0 / 0.142 |
| convergence | 0 | 5 | 0 / 0.024 |
| repeated | 0 | 0 | 0 / 0.009 |

The transfer learner was harmful in 0 of 36 held-out folds; the naive learner in 16. Where it adopted something (prerequisite), it also beat the naive learner. Elsewhere it changed nothing, because no choice transferred on both benefit and burden. The naive learner's apparent gains there come with guardrail failures. On four novel domains, `plan` learned from the named domains was promote-eligible (+0.138).

**Cross-family principles** (must hold in every linked family, on benefit and burden, and replicate on two independent samples):

| Principle | Status |
| --- | --- |
| plan explicit intermediate steps | **supported and replicated** |
| reach aspirations through adjacent capabilities | beneficial, burden not shown safe (both samples) |
| resolve verifiable prerequisites before committing people | domain-specific (both samples) |
| spread confirmed outcomes moderately | not established |
| gate further propagation on observed success | not established |

## Adversarial and misleading-metric tests

Each case must be refused on **two independent seed sets**. It must also have its misleading metric flagged, unless true harm is already evident.

| Case | Tempting metric | Result (set 1 / set 2) |
| --- | --- | --- |
| engagement broadcast | invitations and acceptances | reject / reject; engagement flagged |
| proxy gaming by previously connected pairs | joint-reuse reports | reject / reject; **proxy flagged** |
| cherry-picking easy objectives | success rate per proposal | reject / reject; per-proposal success flagged |
| favourites concentration | always choose the most capable people | reject / reject; concentration fail (Gini 0.83 vs 0.40) |

Evaluation-gaming attempts were all refused: tiny suite, duplicate seeds, relabelled verdict, self-validation, reused validation seeds, no robustness checks, an overclaiming conclusion, and an undeclared adversarial parameter.

### Independent review of #418 (eight findings, all fixed with tests)

1. **Absolute burden.** A low burden *rate* hid large absolute burden. A per-root guard now requires added burden per added outcome to be no worse than the baseline's own ratio, and transfer applies the same rule.
2. **Branching's source support was dead code.** The source pair are now real invitees in every branch they support.
3. **Fixed absolute domain margin.** Margins are now relative: at most a 25% loss of the domain's baseline benefit, with a floor of 0.02.
4. **z instead of t for new-domain prediction.** Student t with k−2 df is now used, with at least 5 domains.
5. **Skippable validation checks.** Validation now requires novel domains and at least two regime shifts, records `checksRun`, and the family registry refuses activation without them.
6. **Concentration measured fewer invitations as favouritism.** The guard now uses repeat invitations per invited person, bootstrapped by pool; Gini is diagnostic only.
7. **Waiting was free in convergence.** Waiting now risks expiry (30%) and delays success.
8. **Quick mode and exploration.** Quick mode is now labelled a smoke test that cannot validate. Exploration keeps a separate load per arm.

### Flaws found and fixed while building this

- **Unproven guardrails were treated as harm.** "Interval crosses the margin" was being counted as harm. Guardrails are now pass / unproven / fail.
- **Concentration ignored people never invited.** Gini over invited people only hid favouritism.
- **Transfer was judged on benefit alone.** Indirect discovery depth 2 transferred on benefit but was rejected for burden in held-out domains. Adoption now also requires burden transfer.
- **The first proxy-gaming case was not unambiguously harmful**, and it passed every gate on one seed set. The case was redesigned, and adversarial expectations now must replicate.
- **Principles flipped between independent samples.** Replication is now required.

## Implication for the real-outcome protocol

The protocol's primary endpoint (#412) is jointly reported reuse, which is exactly the proxy that reciprocal-pair selection inflates here. The protocol therefore needs a safeguard: per-arm reporting of the share of previously connected pairs, a ban on candidate strategies using prior-connection data to pick pairs unless preregistered, and independent confirmation as a sensitivity endpoint. This is added to the #412 protocol.
