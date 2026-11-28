# HPOE multi-generation compounding, combinatorial strategies and direct developmental measurement

**Status: implemented and tested offline. Synthetic only.** Nothing here is evidence about real people. No production system, schema, adapter or UI was changed, and production strategy promotion remains disabled. One strategy (plan and hold) was activated in the **offline** registry after passing every check. That is a statement about the simulator, not a recommendation for deployment.

Run: `node scripts/hpoe-compounding-evaluation.js [--state DIR] [--quick]` (about 2.5 minutes). `--quick` is a smoke test that never validates or activates, and it skips the search comparison. Tests: `scripts/tests/test-hpoe-learning-{population,measurement,combinatorial}.js`.

## 1. Multi-generation compounding environment (`population.js`)

Each world is a persistent population of 30 fictional people, run for 6 generations of 8 objectives each. A strategy is a **combination of all eight planning decisions**:
- prerequisite planning: ignore, plan, or plan and hold
- indirect discovery
- team limit
- learner slot
- branching
- convergence
- propagation depth
- **capability investment**: one learning session per generation that pairs a holder of the most often uncovered capability, taken from observable planning records, with someone who aspires to it. It uses their capacity.

Teams are composed by the real `compose()` planner (#413). What carries forward between generations:
- **Acquired capabilities.** They let people cover later needs; this is the *compounding* signal.
- **Decay.** Acquired capabilities unused for two generations may decay, at a hidden rate. Agency and opportunity gained through a capability are removed if it decays.
- **Reusable outcomes.** They satisfy later resource needs, and chains of outcomes inherit usefulness imperfectly.
- **Hidden agency and economic opportunity.**

**Plan and hold** waits for each missing resource kind to be verified independently, and pays a delay cost. It cannot wait out a missing capability.

**True development per person** combines:
- aspired capabilities still held at the horizon
- other durable capabilities, at half weight
- 2 × gain in durable agency, plus 2 × gain in durable opportunity

Engagement, activity and completion are excluded.

### Dynamics (run 1, 90 worlds per strategy)

| Measure | Baseline | Plan and hold |
| --- | --- | --- |
| Cumulative development per world | 4.38 | 6.79 |
| Needs covered by a capability acquired earlier (gen 1 → 6) | 0.03 → 1.52 | 0.05 → 3.03 |
| Held-capability increments per generation | 0.99, 1.08, 0.63, 0.70, 0.55, 0.43 | 1.79, 1.62, 1.33, 0.95, 1.05, 0.75 |
| Uncovered capability needs per world | **77.2** | 54.2 |
| Objectives blocked by missing resources | 4.3 | 4.5 |
| Unproductive acceptances per unit of development | 13.2 | 8.5 |
| Gini of development / reach / newcomer share of gains | 0.90 / 13% / 27% (newcomers are 31% of people) | 0.85 / 20% / 27% |

**Interpretation (model properties, stated as hypotheses):**
- The binding constraint is **capability coverage**, not resources or capacity.
- **Compounding is real but slow.** Planning doubles how often earlier acquisitions cover later needs.
- **Decay, not learning rate, produces diminishing returns.** The acquisition rate is flat (late/early 1.05), while net held growth shrinks.
- **Benefits stay concentrated.** Even good strategies reach only about one person in five.

## 2. Combinatorial strategy discovery (`combinatorial.js`)

The screen uses 720 exploratory worlds, one random combination of all eight decisions each. It fits 10 main effects and 42 cross-decision interactions with domain fixed effects, using near-unpenalized least squares (ridge shrinkage biased the interaction estimates). Intervals come from a world-level bootstrap with a Bonferroni correction. **Selection uses the observable index**; truth is used only as a simulation-only check afterwards.

- **Main effects (index / truth):**

  | Choice | Index | Truth |
  | --- | --- | --- |
  | plan | +1.13 | +2.28 |
  | plan and hold | +1.84 | +2.55 |
  | no learner slot | −2.82 | −4.01 |
  | discovery | −1.49 | −1.73 |
  | opportunistic convergence | −0.82 | −0.77 |
  | team limit 3 | −0.56 | −0.20 |
  | **capability investment** | **−0.00** | **−0.07** |

  The signs agree except for three-way branching (−0.87 vs +0.13).
- **Capability investment.** In a direct paired test it raised the index by +0.42 (truth +0.59) and reach by 1.5 points, but failed burden efficiency, and it barely reduced uncovered needs (56.1 vs 55.9). One session per generation is too little to move the dominant bottleneck.
- **No synergies or conflicts were detected.** At 80% power, the median interaction is detectable above **1.78** and the least-powered (two three-level decisions) above **2.54** index units per world. Each pair's own detectable size is tested in the positive control, which detected a planted synergy at that size in 5 of 6 replicates. The negative control raises no false positives. Smaller interactions cannot be ruled out.
- **Confirmation** (Bonferroni across 5 candidates): all three top combinations and both top single changes are promote-eligible, at +2.1 to +2.5 on the index.
- **Do combinations outperform individual strategies?** This was tested head-to-head on fresh seeds. The best combination (plan and hold + 3-way branching + opportunistic convergence + depth-3 propagation) is **+0.18 over plan and hold alone (CI −0.005 to 0.36)**. That is no detectable benefit, and it fails a guardrail.

  **In this environment combinations add nothing detectable beyond the best single change.** The value comes almost entirely from prerequisite planning.
- **Validation.** The best confirmed candidate by lower bound was the single change, plan and hold. It passed held-out seeds (+2.13), four novel domains (+1.93), two perturbations (+2.99, +2.82) and all four regimes. The simulation-only truth check agreed (+2.87), and it was **activated in the offline registry only**.
- **Robust discovery** ranks combinations by worst-case predicted gain across regimes. The top robust pick (plan + team limit 3 + 2-way branching + depth-3 propagation + capability investment, worst case +2.87) was confirmed at +1.75 but held at **insufficient-evidence**, because a team limit of 3 leaves learner gains unproven. Worst-case ranking still needs every guardrail.

## 3. Direct developmental measurement (`development-measure.js`)

**Construct:** durable expansion in a person's ability to pursue a life they value, in four dimensions:
- capability, independently demonstrated
- agency, as verified progress on self-chosen goals
- opportunity, as verified new valued options
- durability

**Not development:** engagement, activity, completions, invitations, self-report alone, or peer attestation alone.

**Index v1** is preregistered with fixed weights. A capability counts only if it is **independently demonstrated at two separate follow-ups**: weight 1 if self-chosen, 0.5 otherwise. A verified opportunity adds 1.

Each world has its own hidden assessor leniency (pass rates 0.70–0.95) and false-positive rate (0.02–0.10), so the indicators are not deterministic copies of truth.

| Indicator (4,320 people) | Convergent r | Engagement contamination | Domain variability |
| --- | --- | --- | --- |
| activity | 0.39 | 0.92 | 0.10 |
| completions | 0.58 | 0.54 | 0.07 |
| self-report | 0.47 | 0.71 | 0.11 |
| peer attestation | 0.75 | 0.19 | 0.07 |
| Index v0 (single demonstration) | 0.71 | 0.01 | 0.05 |
| **Index v1 (repeated demonstration)** | **0.82** | **0.00** | 0.08 |

### Gaming

Relative change compared with the baseline; truth's change is in brackets.

| Attack | Effect on indicators |
| --- | --- |
| activity inflation [−10%] | activity +37%, self-report +27%; index v1 −10% |
| self-report prompting [0%] | self-report +52%; index unchanged. This is a control showing invariance; it changes no outcome. |
| **assessment coaching** [0%] | **Index v0 +222%; Index v1 +26%** |
| completion farming, rich-get-richer | lowered the index along with truth |

Assessment coaching is the index-targeted attack, added after the second independent review. Repeated demonstration removes about 88% of the coaching gain, but not all of it, because errors at the two follow-ups can coincide.

The residual gain would have been promotable, so evaluation on an observable index now also requires **mechanism consistency**: an index gain must come with an observable process change (more successful collaborations or peer attestations). Coaching has none and is held at insufficient-evidence. Genuine strategies pass easily: planning adds +2.7 successes and +3.1 attestations per world.

This check is a heuristic. A subtler attack that also moved activity could pass it, so real use needs the instrument protocol's own defences: different verifiers at each follow-up, practical tasks, and unannounced timing.

**Ranking nine strategies:** Index v1 orders them exactly as truth does (Kendall τ = 1.0).
- Activity picks *activity inflation*.
- Self-report picks *self-report prompting*.
- Index v0 and single demonstrations pick *assessment coaching*.

**A caveat on circularity:** demonstrations are still generated from the capabilities that define truth, so high validity is partly built into the model. The meaningful tests here are the discriminant ones (engagement contamination, gaming and ranking under attack), not the convergent r.

**Instrument schema (proposal; needs separate ethics, consent and privacy review before any use, per the agreed contract with Work):**
- Goal Attainment Scaling on up to three member-chosen goals. Goal text is never collected.
- A four-item agency scale.
- Enumerated opportunity events with verification flags.
- Demonstrations by independent verifier roles, recorded per goal or slot per follow-up.
- Follow-up at least 90 days after baseline.

The validator rejects free text, unknown fields, short follow-up, duplicate or self-multiplied demonstrations and out-of-range references, and returns errors rather than throwing. The score counts a capability only if it was demonstrated at both follow-ups.

## 4. Intelligence efficiency (`efficient-search.js`)

All computation is local and deterministic, with no external or paid inference.

- **Sequential futility stopping** is used for confirmation. It works in paired batches with an O'Brien–Fleming-style boundary and never stops early for benefit. It stopped 11 of 24 sampled combinations and **saved 23% of confirmation compute with 0 false stops**: every stopped candidate was re-evaluated in full and was indeed negative.
- **Search at equal budgets.** Each method got 1,728 worlds on a 72-combination subspace. The reference evaluation used separate seeds (best 7.78, median 3.85, typical SE 0.26; differences under 0.51 count as within noise).

  | Method | Regret, reps 1 / 2 / 3 | Within noise |
  | --- | --- | --- |
  | Exhaustive | 0.01 / 0.52 / 0.24 | 2 of 3 |
  | Successive halving | 0.00 / 0.54 / 0.23 | 2 of 3 |
  | Surrogate | 0.51 / 0.54 / 0.01 | 2 of 3 |

  **At equal budgets no method is reliably better.** The earlier claims that the surrogate needs a third of the compute and that successive halving is most reliable came from unequal budgets and noisy references; they are withdrawn.
- **Planner load:** each world needs about 46 `compose()` calls, and the full evaluation runs in about 2.5 minutes on one CPU.

## 5. Independent evaluation

| Adversarial strategy (judged on the observable index) | Verdict | What failed |
| --- | --- | --- |
| completion farming | reject (index −2.53) | distribution, reach, domains, learners, newcomers |
| activity inflation | reject (−0.47) | burden rate, burden efficiency, learners, newcomers, concentration |
| rich-get-richer | reject (+0.03) | **learners, newcomers** (equity) |
| assessment coaching | not promoted (index **+0.88**) | **mechanism consistency** |
| self-report prompting | not promoted (0.00) | control: no effect on the index |

### Two independent reviews and the run itself found and fixed these defects

1. **Distribution guard artifact.** Gini is 0 by convention when nobody develops, so helping a few people from zero looked like rising inequality. This wrongly rejected candidates under the acceptance-drop regime, and the earlier claim that the combination "turned harmful" was false. Gini is now compared only where both arms have positive benefit, and reach is guarded separately.
2. **Plan and hold escaped the resource penalty.** It now verifies each missing kind and pays a delay cost.
3. **Index circularity and no index-targeted attack.** Fixed with world-level assessor error, the coaching attack, repeated demonstration, mechanism consistency, and instrument caps and de-duplication.
4. **The detectable effect overstated power.** It is now stated at 80% power, per interaction, without ridge bias, and tested at each pair's claimed size.
5. **Combination-vs-single re-used selection seeds.** It now uses fresh seeds and follows the verdict, and strategy names no longer collide.
6. **Search comparisons used unequal budgets and noisy references.** They are now at equal budgets, with SE and a noise threshold.
7. **Unknown regimes were silent no-ops.** They are now errors, and families declare their regimes.
8. **Validation said "harmful" without naming what failed.** It now names the failed guardrail.
9. **Held-out checks below the minimum root count could never pass.** They are now sized up.
10. **The capability bottleneck ignored partial coverage.** Uncovered needs are now measured.
11. **Bystander burden was double-counted.** It is now counted once.
12. **A runner bug in the search comparison** was not caught because quick-mode tests skipped that section. Quick mode now runs a tiny comparison so the path is always tested.

## Limitations

- **All results come from a model** whose structure I chose. They show how the engine evaluates and rejects strategies, not what helps people.
- **The index's validity is partly built in** (see the circularity caveat). Real validity needs the reviewed instrument and delayed independent verification under the agreed consent contract.
- **Mechanism consistency is a heuristic** defence against measurement gaming.
- **Interactions smaller than about 1.8 (median) to 2.5 (least-powered) index units per world are undetectable** at the current screen size.
- **Search-efficiency comparisons rest on three replications** on one subspace, and are within noise.
