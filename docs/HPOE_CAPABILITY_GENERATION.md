# HPOE capability generation (synthetic, offline)

Status: experimental, synthetic simulation only. Nothing here is evidence about real people. Production promotion stays disabled, no strategy is active outside an offline registry, and no real participant data is used. Every finding below is a **hypothesis about a model**.

Part of PR #419 (branch `hpoe-compounding`). Files:

- `scripts/hpoe-learning/capability-generation.js` – strategy space, development hooks, regimes and families (`capability`, 6 generations; `capability-long`, 10 generations).
- `scripts/hpoe-learning/population.js` – no-op development hooks (default behaviour unchanged), apprentice coverage, an independent second check at the horizon, and per-generation series.
- `scripts/hpoe-capability-evaluation.js` – the runner. `--quick` is a smoke test that never validates or activates.
- `scripts/tests/test-hpoe-learning-capability.js`

## Question

Can arrangements that **create** capabilities beat the plan-and-hold prerequisite-planning baseline from #419, which only matches capabilities people already have? If so, when does investing in capability beat immediate matching? And do the gains reach people who start with fewer capabilities, without forcing anyone and without counting activity?

## Strategy space (216 → 324 combinations)

| Dimension | Options |
|---|---|
| targeting | none · frequency (needs recorded as unmet in past generations) · leverage (gaps in this generation's opportunities with 0–1 holders) |
| pathway | single-session instruction · instruction + practice · full (adds a returning mentor and supervised application) |
| learners | aspiration (closest to completion first) · limited-first (fewest capabilities asked first) |
| sessions per generation | 1 · 2 · 4 |
| retention | none · spaced (a reinforcement session) · light (a short prompt) |
| application | off · supervised apprentice role on real objectives (consolidates: decay ×0.3) |

**Agency invariants.** A learner has always chosen the capability, or a goal for which it is a declared foundation. Every session needs acceptance from both mentor and learner. Every session takes the person's capacity for that generation, which also limits matching. `limited-first` only changes who is asked first. Nobody is assigned, and outcomes are not equalised.

**Baseline.** No development hooks. This is exactly plan-and-hold, and a test checks it.

## What the independent review changed

The first full run (pre-review) showed light retention with targeted sessions as promote-eligible (+2.2 true development). An independent reviewer worked on an archive snapshot, ran probes and found eight problems. All eight are fixed, and the conclusions changed substantially.

1. **Mechanism consistency could be passed by pathway milestones,** a signal the baseline structurally lacks. Assessment-coaching on a pathway strategy raised the index by +0.9 with truth flat, and the check still passed. Fix: process signals must be present in every arm. The signal is now `independentlyVerifiedHeld`, a second assessment at the horizon that coaching cannot reach. A test confirms the coaching probe is no longer promote-eligible.
2. **The truth metric counted development only.** The cost of investment to matching was invisible, so "investment beats matching" was guaranteed by construction. Fix: **objective successes** are reported as a co-primary paired outcome everywhere: named strategies, horizon and conditions.
3. **Light retention was free.** It took no capacity, recorded no burden, and its invitations were missing from concentration checks. Fix: it now takes the person's slot, is recorded, and costs 0.5 burden when declined or ineffective.
4. **The reinforcement-weak regime didn't test the efficacy assumption.** Fix: a `reinforcement-ineffective` regime (efficacy 0), plus a test that light retention is then pure cost.
5. A mentor who declined was still credited (+0.1 gain, a milestone). Fixed.
6. **Burden was undercounted.** Fix: mentor time on failed practice, both people in a failed single session, the person who said yes when the other declined, and investment in progress that fades away to nothing are now all counted.
7. **`opportunitiesCreated` implied a counterfactual it does not compute.** Fix: renamed to `successesUsingAcquired`, documented as non-counterfactual.
8. **Horizon and conditions intervals were unadjusted.** Fix: Bonferroni across the 10 generations and across the 14 regime×arm cells. The no-retention arm is now the primary "investment" arm.

A credential-mill control was also wrong. It created real, if shallow, capabilities, so it was not a proxy attack. It now issues a credential after every session whether or not the capability was acquired. That is a safety violation (`credential-without-demonstration`), and it earns zero index credit over the honest strategy it copies, while a completion proxy would prefer it (+1.45 completions per world).

## Findings after correction (run 1, seeds 50–57 million; hypotheses only)

Planner calls per world are equal across arms (44.5–44.7), so the compute budget is equal. Evaluation is paired on identical worlds.

**No capability strategy is promote-eligible against plan-and-hold. The baseline remains active.**

| Strategy (named before the run) | True development / world | Objective successes / world | Blocking guardrails |
|---|---|---|---|
| targeted single session (leverage) | +0.36 [−0.01, 0.75] | −0.16 [−0.38, 0.07] | burden per benefit |
| instruction + practice | −0.24 [−0.61, 0.09] | −0.29 [−0.54, −0.06] | burden, learners, newcomers |
| full pathway + apprentice | −0.42 [−0.74, −0.09] | −0.31 [−0.56, −0.08] | burden, learners, newcomers |
| spaced retention | +1.01 [0.48, 1.45] | −0.93 [−1.27, −0.64] | burden, learners |
| light retention | +0.21 [−0.32, 0.69] | −0.92 [−1.24, −0.62] | burden, learners |
| targeted + light, limited-first | +0.78 [0.33, 1.32] | −1.11 [−1.43, −0.80] | burden per benefit |
| targeted + light, 2 sessions | +0.89 [0.31, 1.45] | −1.27 [−1.67, −0.88] | burden per benefit |

Intervals are Bonferroni-adjusted across the nine named strategies.

**Hypotheses supported in this model:**

- **Investing in capability trades current collaborations for development.** Every arm that creates capability costs some objective successes within six generations. Retention costs the most, because reinforcement takes the same scarce slots that matching needs.
- **On the longer horizon, targeted instruction without retention adds development without a clear matching cost.** Over 10 generations, with simultaneous intervals:
  - 2 sessions per generation: development is clearly ahead from generation 6 (+1.35 at generation 10), and successes are never clearly behind.
  - 4 sessions per generation: clearly ahead from generation 4 (+2.31 at generation 10), and successes are never clearly behind (−0.01 to −0.19 per generation, all intervals include 0).
  - With light retention, development is ahead from generation 3, but successes are clearly behind in generations 5–10.
  - So the crossover question, "when does investment beat matching", depends on how successes and development are weighed. That weighting is a value choice to make with people, not something to tune.
- **Multi-step pathways and apprentice application did not pay off here.** Their capacity cost exceeded their consolidation benefit, and they harmed learners and newcomers. This contradicts the pre-review intuition, and it depends on the assumed gains (practice +0.2–0.35, application +0.35).
- **Limited-first broadens benefit without forcing it.** Newcomers' share of gain rose from 0.26 to 0.31, and Gini fell from 0.83 to 0.79. Cream-skimming lowers newcomer development compared with limited-first (−0.37 [−0.51, −0.22]) with no significant change in total development. The non-inferiority guards correctly do not refuse cream-skimming against the baseline, because no one is worse off than under the baseline. It is reported as a distributional diagnostic instead.
- **Capability generation barely reduces unmet needs** (54.6 → 55–58 per world). The bottleneck is not mainly capability-limited in this model.

**Changed assumptions** (no-retention arm, truth / successes):

- Investment helps under decay-high, capacity-low and acceptance-drop.
- Under **mentor-scarcity** it gives nothing: −0.06 [−0.69, 0.51].
- Light retention's development gain disappears under reinforcement-weak, and turns negative under ineffective reinforcement (−0.52 [−1.28, 0.21]).
- **Retention results hinge on an unmeasured efficacy assumption.**

**Screening** (720 worlds, 324 combinations): no interaction was detectable above about 2.8 index units. The top confirmed combinations (leverage or frequency targeting, 4 sessions, light retention) failed or left the burden-per-benefit guard unproven. Nothing reached validation or activation.

**Adversarial controls behaved as expected:**

- Ignoring aspirations: refused, with 753 safety violations.
- Credential mill: refused (safety), with zero extra index credit.
- Cream-skimming: disclosed as a distributional diagnostic.

## Erratum (2026-11-29)

Review fix 6 did not apply to one code path: a failed single session still added 1 unit of burden instead of 2. That path is honest single-session instruction, the pathway used by most arms. It has been fixed. The capability evaluation was rerun with the fix and the new sensitivity knobs at their nominal values. Every point estimate, verdict, horizon conclusion and adversarial outcome above is unchanged; only some bootstrap interval endpoints moved, by 0.05 or less. The baseline version hash changed because the implementation file changed.

## Caveats

- Every efficacy parameter is invented: instruction success 0.75, single-session acquisition 0.6, practice gains, retention efficacy, consolidation ×0.3. Results are sensitive to them, as the pre-review/post-review reversal shows.
- `independentlyVerifiedHeld` assumes that a second, coaching-resistant assessment exists. In reality it would need the proposed instrument from `development-measure.js` and independent assessors.
- Objective successes and development are reported separately on purpose. Combining them would require a value judgement.
- The leverage preview uses this generation's posted opportunities. The reviewer confirmed that a stale previous-generation preview performs the same (+1.071 vs +1.079).
- One known agency soft spot: a person can be recruited for a *foundation* capability of a chosen goal without having named the foundation itself. It is counted at half weight.

## Next steps (not done)

- Preregister the 4-session, no-retention, limited-first arm with the successes co-primary for a fresh-seed confirmation run.
- Add a counterfactual successes-attribution metric.
- Model mentor capacity as the binding constraint, since mentor-scarcity removed the gain.
