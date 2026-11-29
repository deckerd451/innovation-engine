# HPOE capability-generation confirmation (preregistered, synthetic)

Status: **preregistered and frozen.** The canonical protocol is `docs/preregistrations/hpoe-capability-confirmation-v1.json`. This page summarises it; if the two differ, the JSON wins. The experiment is a synthetic simulation of fictional people. It is not evidence about real people, it changes no production behaviour, and production promotion stays disabled.

Runner: `scripts/hpoe-capability-confirmation.js`. Modes:
- `--pilot`: exploratory pilot seeds only
- `--smoke`: seed block 64 only
- `--confirm`: the single preregistered analysis
- `--hashes`: prints the current file hashes

The runner reads the candidate, sample, seeds, endpoints, margins and rules from the JSON. Before using any confirmation seed it checks the frozen hashes of itself and of every model and evaluation file, and it stops if any of them differ (rule S3). It never activates a strategy.

## Hypothesis

**Candidate** (fixed by the operator, selected from the #419 exploratory horizon analysis):
- targeted (leverage) single-session instruction
- 4 sessions per generation
- no retention
- fewest-capabilities-first ordering

The hypothesis is that, over 10 generations, the candidate:
- raises the observable developmental index per world compared with plan-and-hold
- does not cut successful collaborations by more than the margin
- fails no guardrail

## Endpoints and margins

| | Measure | Test | Rule (two-sided 95% paired bootstrap) |
|---|---|---|---|
| E1 | Developmental index per world at generation 10 (repeated independent demonstrations) | superiority | lower bound > 0 |
| E2 | Successful collaborations per world over 10 generations | non-inferiority | lower bound > −0.89 |

**Successes margin: 0.89.** This is 5% of the pilot baseline mean (17.89), the same 5% relative tolerance the existing burden-rate guardrail uses. It was set from the baseline level, not from the candidate's difference. It equals about 0.46 development units at the baseline's exchange rate (0.52 development per collaboration). That is below the smallest development gain used for planning.

**Development margin: 0.34.** This is 5% of the baseline index. It is used for the adverse-condition non-inferiority checks.

**Multiplicity:** the two co-primaries form an intersection-union test, so each is tested at one-sided 0.025 with no adjustment.

## Sample size

Plan-and-hold is compared on identical paired worlds. The sample is sized from pilot paired SDs, using exploratory seeds only:

| Endpoint | Planning assumption | n required |
|---|---|---|
| E1 | half the pilot gain: 0.85 index units, SD 3.13 | 143 for 90% power |
| E2 | a true loss of half the margin: 0.445, SD 2.75 | 401 for 90% power |

**Chosen: 432 worlds (6 domains × 4 seeds × 18).** This is the smallest balanced layout of at least 401. Each arm-world costs about 8 ms, so the full confirmation runs in minutes on one CPU with no paid services.

## Decision rule

Every requirement must be met:

| Requirement | Condition |
|---|---|
| P1 | E1 superior |
| P2 | E2 non-inferior |
| P3 | every guardrail passes and there are zero safety violations. Guardrails: burden rate, burden per benefit, learners, newcomers, concentration, distribution, reach, domains, mechanism consistency |
| P4 | oracle true development is superior |
| P5 | independent validation is promote-eligible: reproduction, held-out seeds, novel domains, two perturbations, and regimes acceptance-drop, decay-high, capacity-low and mentor-scarcity (no rejection) |
| P6 | under mentor scarcity and under capability acquisition scaled ×0.67, both co-primaries are non-inferior |
| P7 | an independent reviewer concurs |

Meeting all of them makes the candidate eligible for **offline** activation only. Otherwise plan-and-hold remains the active offline baseline.

**Classification of every comparison:**

| Label | Condition |
|---|---|
| superior | lower bound > 0 |
| non-inferior | lower bound > −margin |
| inconclusive | the interval includes −margin |
| inferior | upper bound < −margin |

For guardrails:

| State | Meaning |
|---|---|
| pass | evidence of non-inferiority |
| unproven | inconclusive |
| fail | evidence of harm |

**Absence of evidence of harm is never reported as non-inferiority.**

## Stopping rules

- **S1:** one fixed-sample analysis, with no interim looks, no extension and no reruns.
- **S2:** no tuning after any confirmation output is seen. A revision needs v2 with fresh seed blocks, and v1 is reported regardless.
- **S3:** integrity abort.
- **S4:** a defect found later is disclosed, not used to reopen v1.
- **S5:** tests use seed block 64 only.

## Expectations recorded before running (pilot, n = 360)

| Item | Expectation |
|---|---|
| E1 | likely met (+1.71) |
| E2 | probably **not** demonstrated: the pilot loss of −0.85 is almost at the margin, so power is about 5.5% if the pilot is right |
| P6 | acquisition-low successes likely fail (−0.95); mentor-scarcity successes borderline (−0.64) |
| Burden per benefit | unproven in the pilot |

## Amendment A1 (before running; methodology unchanged)

An independent methodology review of commit `2cda42a` was made on a snapshot, without the reviewer using any confirmation seed. It confirmed that the runner matches the preregistration and that the pilot reproduces exactly. It raised one blocking issue: the planner (`assets/js/hpoe-compose.js`), `validation.js` and `evaluation.js` affect results but were not frozen.

Changes:
- The freeze now covers the full closure of repository modules the runner loads, 16 files, computed at run time. Any unfrozen dependency aborts the run.
- Guardrail "fail" is labelled "point estimate beyond margin", because that is what the evaluator implements.
- An expectation was added: P3 and P5 are likely to fail on burden-per-benefit.

Disclosures:
- Validation does not test E2.
- The sensitivity knobs stress only the candidate's development pathway.
- The margin was set after the pilot.
- Domains are fixed strata.

The details are in `amendments` in the JSON. The preregistration hash and commit are anchored in a PR comment before running.

## Results (the single analysis, run 2026-11-29 ~01:50Z at frozen commit `2fdf71b`)

The raw output is `docs/preregistrations/results/hpoe-capability-confirmation-v1.json`, committed unedited. It took about 3 CPU-minutes. To reproduce it, check out `2fdf71b` and run `--confirm`. Later commits change the runner, so the integrity check correctly refuses to rerun v1 at a later head.

**Outcome: not confirmed. Plan-and-hold remains the active offline baseline.** P1–P4 were met. P5 (independent validation) and P6 (adverse-condition non-inferiority) were not met.

**Post-run defect, disclosed under S4.** The runner passed interval summaries to the classifier in the wrong shape, so every *label* in the raw output reads "inconclusive (absence of evidence…)". The decision logic (P1–P6) reads the intervals directly and is unaffected. The labels below are the preregistered classification rules applied to the reported intervals; no data was re-analysed. The classifier is fixed, with a regression test.

### Co-primary endpoints (432 paired worlds, 10 generations)

| | Difference per world (95% CI) | Classification | Requirement |
|---|---|---|---|
| E1 developmental index | **+1.78** [1.50, 2.07] | superior | P1 met |
| E2 successful collaborations | **−0.56** [−0.79, −0.32] | non-inferior (margin −0.89); still a real loss of about 3% of baseline | P2 met |
| Oracle true development | +2.66 [2.35, 2.98] | superior | P4 met |

The pre-run expectation for E2 was "probably inconclusive", based on the pilot's −0.85. The confirmation estimate was smaller. **Non-inferiority means the loss is shown to be smaller than the margin, not that there is no loss.** The candidate costs successful collaborations, and that loss is statistically clear (upper bound −0.32). Per generation, successes are never clearly behind except in generation 2 (Bonferroni-adjusted). Development is clearly ahead from generation 2 and keeps growing, reaching +2.66 at generation 10.

### Guardrails (P3 met)

All ten guardrails passed with zero safety violations. Burden per benefit was unexpectedly a pass, against the pre-run expectation.

| Measure | Candidate | Baseline |
|---|---|---|
| Burden per world | +19.5 versus baseline (more unproductive participant time in total) | — |
| Burden per outcome | 9.77 | 10.48 |
| Gini | 0.76 | 0.82 |
| Reach | 0.32 | 0.24 |
| Newcomer share of gain | 0.36 | 0.28 (newcomers are 0.30 of people) |
| Durable capabilities held | +2.74 versus baseline | — |
| Unmet needs | +1.67 versus baseline (slightly more) | — |
| Planner calls | equal (−0.09) | — |

### Independent validation (P5 not met; verdict reject)

| Check | Result |
|---|---|
| Reproduction | bit-for-bit |
| Perturbations | both promote-eligible |
| Held-out seeds | E1 +1.83 [1.54, 2.13], insufficient evidence: burden-per-benefit unproven |
| Novel domains | E1 +1.88 [1.53, 2.23], insufficient evidence: burden-per-benefit unproven |
| Regime acceptance-drop | promote-eligible |
| Regime decay-high | insufficient evidence |
| Regime capacity-low | rejected: burden-per-benefit point estimate beyond margin; E1 +1.63 |
| Regime mentor-scarcity | rejected: burden-per-benefit point estimate beyond margin; E1 +0.77 |

So validation failed only on burden per benefit. The development gain replicated everywhere.

The raw output lists only guardrails in the "fail" state. The statement that the held-out and decay-high checks were insufficient solely because burden per benefit was "unproven" comes from an independent recomputation of those checks. That recomputation used the validation seeds to reproduce the result, not to re-analyse it.

### Adverse conditions (P6 not met)

| Condition | Development index | Successes | Required |
|---|---|---|---|
| Mentor scarcity | +0.64 [0.37, 0.91]: superior | −0.58 [−0.81, −0.33]: non-inferior | yes, met on the co-primaries |
| Acquisition ×0.67 | +0.40 [0.09, 0.69]: superior | −0.96 [−1.23, −0.70]: **inconclusive** (worse than baseline, not shown beyond margin; the point estimate is already beyond −0.89, as the pre-run expectation predicted) | yes, **not met** |
| Both | +0.13 [−0.11, 0.37]: non-inferior | −0.59 [−0.83, −0.36]: non-inferior | no |

Burden per benefit was a point-estimate "fail" in all three conditions, including mentor scarcity. P6 covers only the co-primaries, so this does not change P6, but it shows that the burden concern seen in validation recurs under adverse conditions.

### Condition map (exploratory, 120 worlds per cell, unadjusted, descriptive only)

| Mentor availability \ acquisition | 0.5 | 0.75 | 1.0 | 1.25 |
|---|---|---|---|---|
| 0.25 | uncertain | uncertain | uncertain | uncertain |
| 0.5 | uncertain | uncertain | beneficial | beneficial |
| 0.75 | uncertain | beneficial | beneficial | beneficial |
| 1.0 | uncertain† | uncertain† | uncertain† | beneficial |

† The successes interval extends below −0.89, so non-inferiority cannot be shown in that cell.

No cell was counterproductive by the preregistered labels. These are 16 unadjusted exploratory cells, so the pattern is suggestive, not established.

- **Development:** the gain rises with both acquisition and mentor availability, from −0.09 to +2.77 index units (up to +3.99 in truth).
- **Successes:** the cost ranges from −0.08 to −0.64, largest at full mentor availability. In four cells the successes interval lies entirely below zero: (0.75, 0.5), (1.0, 0.5), (1.0, 0.75) and (1.0, 1.0). That is a clear loss, though not shown to be beyond the margin.
- **Nominal conditions:** the cell at nominal mentor availability and acquisition (1.0, 1.0) is "uncertain" on successes, so the trade-off is not resolved even there.
- **Interpretation, not a finding:** a plausible reading is that more accepted sessions take capacity that matching would otherwise use.

In this model:
- Investment looked beneficial where acquisition is at least nominal and mentors are moderately available (0.5–0.75).
- Elsewhere the cells are uncertain, which is not the same as harmless.
- The binding uncertainties are how often instruction produces a durable capability, and how much collaboration capacity it displaces.

### Independent validation of the results

An independent reviewer reproduced the run byte-for-byte from `2fdf71b`, with integrity passing. The reviewer concurred that:
- the analysis followed the preregistration
- the P1–P6 decision follows from the numbers
- the corrected labels apply the preregistered rules correctly
- the outcome ("not confirmed") is correct

This wording was revised in response to the reviewer's comments. P7 is defined as concurring that P1–P6 were met. They were not, so P7 cannot be satisfied and is recorded as not applicable.

### Remaining caveats

- Validation does not test E2.
- The margin is a 5% convention fixed after the pilot.
- The sensitivity knobs stress only the candidate's development pathway, not learning on the job.
- Inference covers six fictional domain parameterizations.
- All of this is a simulation. Nothing here is evidence about people.

## Integration note (2026-11-29, after #418 merged)

When #419 was reconciled with `main`, it took in #418's activation safeguards. Activation now requires:
- distinct, supported regimes, which for this family means the base regimes plus the regimes this family explicitly registers and declares
- raw adversarial evidence, gated inside the registry itself

The compounding and capability runners do not produce that evidence, so they cannot activate anything offline. This is stricter than before, and it changes no finding.

The v1 confirmation is preserved as recorded at frozen commit `2fdf71b`, along with its decision: **not confirmed; plan-and-hold remains the active offline baseline**. It was not rerun. Because the reconciliation changed frozen modules, the runner's integrity check now refuses `--confirm` at the reconciled head, which is the intended behaviour under rule S3.
