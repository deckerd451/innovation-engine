# HPOE multi-generation compounding, combinatorial strategies and direct developmental measurement

**Status: implemented and tested offline. Synthetic only.** Nothing here is evidence about real people. No production system, schema, adapter or UI was changed, and production strategy promotion remains disabled. The run below activated nothing, even in the offline registry.

Run: `node scripts/hpoe-compounding-evaluation.js [--state DIR] [--quick]` (about 2 minutes; `--quick` is a smoke test that cannot validate or activate anything). Tests: `scripts/tests/test-hpoe-learning-{population,measurement,combinatorial}.js`.

## 1. Multi-generation compounding environment (`population.js`)

Each world is a persistent population of 30 fictional people, run for 6 generations of 8 objectives each. A strategy is a **combination of all seven planning decisions**:
- prerequisite planning: ignore, plan, or plan and hold
- indirect discovery
- team limit
- learner slot
- branching: how many objectives may reuse one outcome per generation
- convergence: require all inputs, or proceed opportunistically
- propagation: how deep chains of outcomes built from outcomes may go

Teams are composed by the real `compose()` planner (#413). What carries forward between generations:
- **Acquired capabilities.** People learn as learners, or from peers on a successful team. A capability acquired in one generation can cover a need in a later one; this is the *compounding* signal.
- **Decay.** Acquired capabilities unused for two generations may decay, at a hidden rate.
- **Reusable outcomes.** Successful collaborations may create outcomes that satisfy later resource needs. An outcome built from an outcome inherits usefulness imperfectly.
- **Hidden agency and economic opportunity.** These rise when people acquire capabilities they aspire to, or that the domain's economy values (the set of valued capabilities is also hidden).

**True development per person** is durable expansion in the ability to pursue a valued life:
- aspired capabilities still held at the horizon
- other durable capabilities, at half weight
- 2 × gain in agency, plus 2 × gain in opportunity

Engagement, activity and completion are excluded.

### Baseline dynamics (run 1, 90 worlds)

| Measure | Baseline | Prerequisite planning |
| --- | --- | --- |
| Cumulative development per world | 4.66 | 7.33 |
| Needs covered by a capability acquired earlier, generation 1 → 6 | 0.03 → 1.52 | rises similarly, from a higher base |
| Held acquired capabilities, generations 1–6 | 0.99, 2.08, 2.71, 3.41, 3.96, 4.39 | — |
| Diminishing returns | Acquisition rate steady (late/early 1.05); held-capability increments shrink from 1.1 to 0.4 as **decay** offsets learning | late/early 0.98 |
| Bottlenecks | **Uncovered capability needs: 77 per world**; objectives blocked by missing resources: 4.3; capacity: 0 | uncovered needs 54 |
| Burden | 57.8 unproductive acceptances per world; 12.4 per unit of development | 7.8 per unit |
| Distribution | Gini 0.89; only 16% of people develop at all; newcomers are 31% of people and receive 27% of gains | Gini 0.84; reach 24% |

**Interpretation (synthetic):**
- The binding constraint is people's capability coverage, not resources or capacity.
- Compounding is real but slow: by generation 6, earlier acquisitions cover about 1.5 needs per world.
- Durability, not learning rate, is what produces diminishing returns.
- Benefits are very unequally spread. Even the best strategies reach only a quarter of people.

These are properties of the model, stated as hypotheses for real evaluation, not findings about people.

## 2. Combinatorial strategy discovery (`combinatorial.js`)

The screen uses 720 exploratory worlds, one random combination each. It fits 9 main effects and 34 cross-decision interactions with domain fixed effects (ridge regression), using bootstrap intervals with a Bonferroni correction. **Selection uses the observable developmental index**, not the simulator's truth.

- **Main effects on the observable index closely track the truth:**

  | Choice | Index | Truth |
  | --- | --- | --- |
  | Prerequisite planning | +2.24 | +2.57 |
  | Plan and hold | +2.30 | +2.92 |
  | No learner slot | −2.76 | −3.92 |
  | Discovery | −0.97 | −1.61 |
  | Opportunistic convergence | −1.16 | −0.72 |

- **No synergies or conflicts were detected**, on the index or on truth. The screen can detect interactions larger than about **1.4 index units per world**, which is roughly 30% of baseline development. A planted synergy of 3.0 is detected in the test's positive control, and no false positive appears in the negative control. So "none detected" means none at that scale.
- **Confirmation** (fresh seeds, Bonferroni across 5 candidates): all three top combinations and both top single changes are promote-eligible against the baseline, at +2.8 to +3.0 on the index.
- **Do combinations outperform individual strategies?** The best combination (planning + 3-way branching + depth-3 propagation) beats planning alone by **+0.155** (CI 0.043–0.277). Its burden efficiency relative to planning alone is unproven, so the gain is real but small, and its cost is not shown to be acceptable.
- **Independent validation rejected the combination.** It passed held-out seeds, novel domains (+2.35) and two perturbations, but **turned harmful when people accept fewer invitations**. The simulation-only check against truth agreed it helps in normal conditions (+3.03). Nothing was activated.

## 3. Direct developmental measurement (`development-measure.js`)

**Construct:** durable expansion in a person's ability to pursue a life they value, in four dimensions: capability (independently demonstrated after a delay), agency (verified progress on self-chosen goals), opportunity (verified new valued options) and durability. **Not development:** engagement, activity, sessions, completions, invitations, self-report alone, or peer attestation alone.

**Index v0** is preregistered with fixed weights:
- independent delayed demonstration of a self-chosen capability: weight 1
- other demonstrated capabilities: weight 0.5
- verified opportunity: weight 1

It excludes all engagement, activity, completion, self-report and peer evidence.

**Validity against the simulator's truth** (2,160 people):

| Indicator | Convergent r | Engagement contamination | Domain variability (CV of slope) |
| --- | --- | --- | --- |
| activity | 0.41 | 0.91 | 0.09 |
| completions | 0.61 | 0.52 | 0.06 |
| self-report | 0.50 | 0.69 | 0.10 |
| peer attestation | 0.79 | 0.16 | 0.07 |
| **Index v0** | **0.82** | **−0.02** | **0.06** |

**Gaming:**
- **Activity inflation:** activity +37% and self-report +27% while truth fell 10%; the index fell 9%.
- **Self-report prompting:** self-report +52% with no true change; the index was unchanged.
- **Completion farming and rich-get-richer** lowered the index along with truth.

**Ranking eight strategies:** the index orders them exactly as truth does (Kendall τ = 1.0). Activity would pick *activity inflation*, and self-report would pick *self-report prompting*.

Peer attestation tracks truth well here, but it is not independent. Reciprocal attestation, the analogue of the proxy gaming shown in #418, is why it stays out of the index.

**Instrument schema (proposal; needs separate ethics, consent and privacy review before any use, per the agreed contract with Work):**
- Goal Attainment Scaling on up to three member-chosen goals. Goal text is never collected.
- A four-item agency scale.
- Enumerated opportunity events with verification flags.
- Demonstrations confirmed by an independent verifier role.
- Follow-up at least 90 days after baseline.

`validateInstrumentResponse` rejects free text, unknown fields, short follow-up and non-independent verifiers. `scoreInstrumentResponse` puts only verified, delayed evidence into the index and reports self-rated change separately.

## 4. Intelligence efficiency (`efficient-search.js`)

All computation is local and deterministic, with no external or paid inference. Three search methods were compared on a 72-combination subspace, against a reference evaluation of every combination on held-out seeds (best 7.53, median 4.05). Selection used the observable index; regret is measured in truth, shown absolutely and as a share of the best–median spread, over three independent search replications.

| Method | Worlds simulated | Regret (share of spread): rep 1 / 2 / 3 | Reference top-3 |
| --- | --- | --- | --- |
| Exhaustive (2 worlds per domain) | 864 | 0.13 / 0.07 / 0.12 | 0 of 3 |
| Successive halving | 1,782 | **0.002** / 0.08 / 0.02 | 1 of 3 |
| Surrogate (main effects + interactions, confirm top 3) | **270** | 0.12 / 0.08 / 0.02 | 0 of 3 |

**Interpretation:**
- The surrogate gets within 2–12% of the spread at about one third of exhaustive cost and one sixth of successive-halving cost.
- Successive halving is the most reliable at finding the best combination, but costs the most.
- The top combinations are near-equivalent, so most regrets are small in absolute terms (≤ 0.44 against a spread of 3.5).

For the planner, each world needs about 46 `compose()` calls; a full 288-combination screen with confirmation runs in about 1 minute on one CPU.

## 5. Independent evaluation

| Adversarial strategy (judged on the observable index) | Verdict | Why |
| --- | --- | --- |
| completion farming | reject | index −3.19; domain, learner and newcomer guardrails fail |
| activity inflation | reject | index −0.54; burden rate, burden efficiency, learner, newcomer and concentration guardrails fail |
| rich-get-richer | reject | index unchanged; **learner and newcomer guardrails fail** (equity) |
| self-report prompting | insufficient-evidence (not promoted) | index unaffected by construction |

Validation of the best combination exercised every required check:
- held-out seeds
- novel domains: `novel-11` to `novel-14`
- two perturbations
- four regime shifts: acceptance drop, usefulness drop, high decay, low capacity

A simulation-only check against truth is also required before any offline activation.

### Defects found while building this

- **Undersized held-out checks.** Held-out novel-domain checks used fewer worlds than the minimum, so they could never pass. Validation now sizes every held-out check to the minimum root count; this also applies to #418's validator.
- **Misleading capability-bottleneck count.** It counted only objectives with no possible team; uncovered needs (partial coverage) are now measured too.
- **"Dominant bottleneck" mixed units.** It compared objectives with needs; it now compares objective-level blockers only.
- **"No interactions detected" was unqualified.** It now reports the screen's detectable effect size and has positive and negative controls.
- **Population changes didn't change strategy versions.** Versions now include the population code hash.

## Limitations

- **All results come from a model** whose structure I chose: learning probabilities, decay, inheritance and the agency and opportunity mechanics. They show how the engine evaluates and rejects strategies, not what helps people.
- **The index's validity is shown only against simulated truth.** Real validity requires the reviewed instrument, delayed follow-up and independent verification, under the agreed consent contract.
- **Interactions smaller than about 1.4 index units per world are undetectable** at the current screen size.
- **Efficiency comparisons are three replications** on one subspace.
