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

## Results

Not yet run. The results will be added below, unedited, after the single analysis.
