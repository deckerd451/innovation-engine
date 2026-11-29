# HPOE experiential learning loop (offline, synthetic-only)

Status: **implemented and tested offline**. Not deployed, not connected to production data, and not evidence about real people. It extends the fixed-fixture follow-up evaluation from #404 into a multi-round learning loop over the real compositional planner (`assets/js/hpoe-compose.js`, read-only here).

```
exploration experience ──► permission-aware memory ──► pattern recognition
        ▲                    (consent, withdrawal,        (domain-stratified,
        │                     expiry, pseudonyms)          Bonferroni, min support)
        │                                                        │
   next round                                               candidates
        │                                              (one per change + combined)
        │                                                        │
 offline registry ◄── independent validation ◄── paired primary evaluation
 (gated activation,   (reproduce, held-out seeds,   (benefit, burden, learners,
  canary, rollback)    perturbed simulators, claims) domains, safety; engagement
                                                     is diagnostic only)
```

Run: `node scripts/hpoe-self-improvement.js [--rounds N] [--state DIR] [--quick]`. With `--state`, memory and registry persist and the next invocation resumes at the next round. Tests: `scripts/tests/test-hpoe-learning-*.js` (run by `npm test`).

## Components (`scripts/hpoe-learning/`)

| Module | Responsibility |
| --- | --- |
| `experience-memory.js` | Persistent episode store. Allowlisted structured fields only (free text rejected), salted-hash participant pseudonyms, required learning consent with expiry, withdrawal that deletes all of a participant's episodes and tombstones them against re-import, physical purge of expired consent, single-provenance queries, cohort suppression, and a hash-chained mutation log that detects tampering. `consented-real` records are refused unless a store is explicitly opened for them: on record, query/aggregate **and reopen** (a default reopen of a file holding real rows is refused), with the opt-in fixed at construction. Query results are detached copies and every save revalidates all stored episodes, so nothing outside the allowlist can persist. Aggregates suppress small funnel cells as well as small cohorts (see below). No caller in this repository opens a store for real data. |
| `strategies.js` | Versioned, content-addressed strategies: a declarative parameter set around the real `compose()` planner (learner slot, team cap, scoped hold policy, authorized reuse, minimum coverage, invitation breadth). Strategies return decisions; they never send invitations. Includes the baseline (current planner behaviour) and an engagement-maximizing negative control. |
| `patterns.js` | Recognizes successful/unsuccessful patterns as domain-stratified risk differences with Bonferroni-adjusted intervals and minimum support. Detects Simpson's-paradox reversals. Outcome = at least one **independently confirmed** developmental outcome; acceptances and self-reports do not count. Results are labelled associations, never causal. |
| `strategy-learner.js` | Maps conclusive patterns to parameter changes, each citing its pattern and interval. Changes are limited to the subset the evidence was measured in. Proposes one candidate per change plus their combination. Cannot evaluate or activate. |
| `benchmark.js` | Six fictional developmental domains (community garden, adult education, early venture, creative studio, civic neighborhood, open-source software). Worlds and every random draw are keyed by (seed, world, actor, event), so comparisons are paired and every report is regenerable. The hidden simulator models voluntary acceptance, independent confirmation, learner growth with a matching mentor, coordination costs, missing prerequisites and invitation fatigue. Its parameters are never visible to strategies or the learner. |
| `evaluation.js` | Pre-registered paired comparison (plan hashed into the report). Decision metric: independently confirmed developmental outcomes per objective. Guardrails: per-domain non-inferiority, unproductive burden on people who accepted, learner gains, safety invariants (no non-shared invitee, no unauthorized reuse, team ≤ 4). Invitations, acceptances and proposal rate are reported under `diagnosticsNotUsedForDecisions`. Verdict: `promote-eligible`, `insufficient-evidence` or `reject`. |
| `validation.js` | Independent validator (identity distinct from proposer and evaluator). Reproduces the primary report hash, re-evaluates on held-out seeds disjoint from training and primary seeds, re-evaluates under perturbed simulator assumptions, and lints written conclusions against the evidence level (claims about real people, causation or deployment are rejected for synthetic evidence). |
| `strategy-registry.js` | Offline-only registry (refuses a production environment). Activation requires a promote-eligible primary evaluation, a promote-eligible reproduced validation of *that* report hash, and validator independence. Every action is hash-chain logged. Rollback restores the previous version and retires the candidate. |

The CLI (`scripts/hpoe-self-improvement.js`) runs each round on fresh primary, validation and canary seeds, applies a Bonferroni correction across that round's candidates, simulates participant withdrawals before learning, and rolls back automatically if the post-activation canary rejects.

## Current reproducible result (4 rounds, 80 worlds/domain/seed)

Seeds come from globally disjoint phase partitions (`seedsForRound`). The registry also refuses to reuse any seed recorded by an earlier round.

| Round | Usable episodes | Candidates → verdict | Outcome |
| --- | --- | --- | --- |
| 1 | 1,437 | min coverage 0.75 → reject (benefit −0.044) | baseline kept |
| 2 | 2,874 | scoped hold → primary promote-eligible (+0.019, CI 0.004–0.037) | **independent validation failed**: held-out and both perturbations were insufficient-evidence, so activation was refused |
| 3 | 4,311 | scoped hold → promote-eligible (+0.015, CI 0.003–0.029) | validated, **activated offline**. The canary was +0.010 (CI −0.004–0.026), not a rejection, so there was no rollback |
| 4 | 5,748 | min coverage 0.75 → reject | scoped hold stays active |

The negative control, an engagement-maximizing strategy, was rejected (benefit −0.089). Round 2 is the clearest demonstration in this repository: the primary evaluation alone would have promoted a result that did not hold up on held-out worlds or under changed assumptions.

Two safeguards were exercised by real loop behaviour, not only by unit tests:

1. "Low-coverage invitations usually fail" is a true association, but refusing them loses net benefit. Evaluation rejected it in every round.
2. "Holding until prerequisites are verified" was measured only where capability coverage was full. The first, unscoped version of the change also held proposals with missing capabilities, which waiting cannot fix. Evaluation rejected it, and the strategy space now has a scoped `holdPolicy` (`never` / `verifiable-resources` / `any-missing`) so the learner can apply only the change its evidence supports.

## Independent review (2026-11-28)

A separate reviewer agent audited the branch without seeing the author's reasoning. It confirmed eight safeguard bypasses with reproductions and found no leak of simulator parameters into strategies or the learner. All eight are fixed, each with a regression test:

1. The registry stored the reports it was handed. It now checks that each report's hash matches its contents, that the report names this strategy, and that it was compared with the active strategy. It verifies its log and state on load, and refuses stale candidates.
2. Validation took the verdict from the submitted report. It now decides from the regenerated report and requires the submitted report to hash consistently.
3. Seeds given as strings or repeated seeds could slip past the overlap check and inflate world counts. Seeds must now be distinct integers.
4. The robustness check could be skipped. It now needs at least two distinct non-zero perturbations, each promote-eligible.
5. Pattern support counted strata that the estimate dropped. Support now counts only strata that have both arms.
6. Free text could be stored inside `consent`. Consent fields are now allowlisted.
7. Changing the salt undid withdrawals, and an empty log skipped the integrity check. The salt is now covered by the digest, an empty log is refused, and an optional operator-held `integrityKey` turns the log into an HMAC chain.
8. Any negation earlier in a sentence cleared it in the claims lint. Only a negation in the few words directly before the claim, in the same clause, now counts.

Trust boundary: without an `integrityKey`, the hash chains detect accidental corruption and casual edits, not a forger who runs this code. The registry is therefore not an authentication boundary, and production promotion stays with the human release gate.

## Limitations and what this does not establish

- All numbers come from a fictional simulator. They show that the loop's machinery learns, rejects and validates correctly under stated assumptions, not that any strategy helps real people.
- The round-3 → round-4 sequence involves repeated looks over rounds. Fresh seeds per round, held-out validation and a canary mitigate but do not eliminate this; real data would need a pre-registered sequential design.
- Nothing here writes to Supabase, changes collaboration schemas, adapters or UI, or changes production planner behaviour. Activating a strategy in production requires a separate PR changing the planner, the existing release gate and human review.

## Strategy families (#412)

`scripts/hpoe-learning/strategy-families.js` gives each family its own offline registry (`registry-<family>.json`). Run `node scripts/hpoe-strategy-families.js [--state DIR]`.

- **composition:** this document's loop.
- **propagation** (`propagation.js`): whether to plan a distinct follow-on that reuses an authorized outcome (`never`, `after-confirmation`, `after-joint-reuse`), and whether the follow-on keeps a learner slot.
  - A two-generation benchmark scores total independently confirmed outcomes across source and follow-on. Asset usefulness is hidden, and joint reuse is an imperfect signal of it.
  - Source authorization and target acceptance are invariants, not parameters.
  - The burden guardrail uses the unproductive-acceptance *rate*, so creating more collaborations is not penalized by itself.
  - Current synthetic result: after-confirmation follow-on is promote-eligible against no follow-on (+0.010 benefit per source objective). It passes independent validation on held-out seeds and two usefulness-prior perturbations, and is activated in the offline propagation registry only. After-joint-reuse fires about 40% as often, and its effect is not distinguishable at this size.
- **follow-up** (#404 fixtures): recorded as `fixture-aligned`. Activation is refused because fixture alignment does not measure developmental benefit.

## Independent review of #412 (2026-11-28)

A second reviewer agent confirmed seven defects. It also verified that propagation strategies never see hidden usefulness, that the Newcombe, Wilson and sample-size formulas are correct, and that the contract's schema semantics are accurate. All seven are fixed, with tests:

1. An analyst could pass a looser α or minimum cell, and a caller could supply its own "frozen" protocol. Parameters now come only from the plan, and `decide()` checks the module's own frozen plan.
2. Withdrawals cascade-delete, so Manski bounds were degenerate. A non-cascading assignment ledger now supplies per-arm withdrawal counts, and they must reconcile with the snapshot.
3. The 30-day endpoint was unmeasurable. The contract now adds outcome and reuse timestamps, and the adapter computes the window.
4. Fixture mode accepted real UUIDs with unkeyed hashes. All modes now reject UUID-shaped references in any format, and fixture mode requires `fixture-` references.
5. Arm-dependent eligibility. Randomization now happens before composition, with consent-restricted candidate pools in both arms.
6. Robustness checks could be gamed with near-zero or duplicate perturbations, here and in the #407 validator. Each perturbation now needs magnitude ≥ 0.2 and a distinct seed.
7. Lenient harm rules. A recipe point estimate below −0.05 now blocks support, and declines use the wider of the Newcombe and cluster-bootstrap intervals.

## Path to consented real evidence (not implemented; needs coordination)

See `docs/HPOE_EXPERIENCE_DATA_CONTRACT.md` (proposed, awaiting Work) and `docs/HPOE_REAL_OUTCOME_PROTOCOL.md` (draft, unfrozen).


1. A reviewed migration and RLS-protected table for learning-consented, de-identified episodes, written only from the existing confirmation and reuse-report flows, with withdrawal cascading from existing consent withdrawal.
2. A trusted read-only adapter emitting the `experience-memory` episode shape with `provenance: 'consented-real'`. The adapter needs schema agreement with the P1 propagation owner.
3. Pre-registered evaluation of an offline-validated strategy against real episodes, with cohort suppression, before any production planner change.


## Privacy remediation after Work's review of #407 (2026-11-29)

Work independently reproduced two defects in `ExperienceMemory` at `0b465f67`. Both are fixed, and each has a regression test in `scripts/tests/test-hpoe-learning-memory.js`.

1. **Consented-real opt-in was enforced only by `record()`.** A store written with the opt-in could be reopened with defaults and queried for consented-real rows.
   - Reopening is now refused if the file holds consented-real records, unless the opt-in is the literal `true`. A default store never holds real rows in memory.
   - `query()` and `aggregate()` refuse the consented-real provenance without the opt-in.
   - The opt-in is a read-only property fixed at construction.
2. **`query()` returned live references.** Mutating a returned row and then making an ordinary write persisted a field outside the allowlist, under a valid log digest.
   - `query()` now returns detached copies.
   - Independently, every save revalidates every stored episode against the allowlist and writes nothing on failure.
   - Every load does the same, so a file rewritten with a disallowed field and a recomputed unkeyed digest chain is refused.

**Boundaries verified by tests:**
- Default reopen, a truthy-but-not-`true` opt-in, query, aggregate and later toggling of the opt-in all refuse consented-real access.
- Synthetic and real rows are never mixed.
- Mutation of query results, mutation of internal state, and forged files cannot persist disallowed fields.
- The existing withdrawal, expiry, tamper and integrity-key checks still pass.

3. **Serialization hooks could add fields after validation** (Codex review at `bd2058b`). A `toJSON` on an internal episode, nested object or prototype could add a field outside the allowlist after the in-memory check, and `save()` then wrote it to disk.
   - `save()` now serializes once, so every `toJSON` hook, accessor and proxy has already run. It parses that text back into plain data and validates the parsed form: the episode allowlist, the top-level structure, tombstones, count-only log details, the hash chain and the content digest. It then writes **that same text**.
   - On any failure nothing is written, and memory rolls back to the last validated state, so memory and disk stay consistent and free of hooks.
   - Regression tests cover:
     - hooks on episodes, participants, consent, stages, features, the state root, the episodes array, log entries and tombstones
     - accessors and proxies
     - the withdraw and purge paths
     - in-memory stores

4. **Consent expiry integrity** (Codex review at `e538301`). `record()` validated the caller's object but stored its serialized form, so a `toJSON` hook or accessor could extend `consent.expiresAt` after validation.
   - Input is now copied as plain data first.
   - Serialization hooks (own or inherited), accessors, hidden or symbol properties and custom prototypes are refused.
   - The copy is then validated and stored exactly, so the expiry that was checked is the expiry committed.
5. **Atomic rollback** (Codex review at `e538301`). A failure during digest computation, which happens before `save()`'s own rollback, left a new episode in memory while disk was unchanged.
   - `record()`, `withdraw()` and `purgeExpired()` are now all-or-nothing: any failure restores the last validated state.
   - The fix also closed an adjacent gap found while testing: a failure while writing the file now rolls back too, because memory is committed only after the write succeeds.

6. **An invalid date in `purgeExpired()` deleted every record.** Before this fix, an unparseable `now` (NaN) removed every episode.
   - `purgeExpired()` and `query()` now reject any invalid instant before any state change.
   - Accepted values are a strict ISO 8601 UTC timestamp with `Z`, or finite epoch milliseconds.
8. **Stale rollback snapshot after reload** (Work review at `ec02b6c`, still present at `06c32f2`, fixed in `8e6ed79`). `load()` replaced the state without updating the rollback snapshot. After an updated store was reloaded, a rejected write rolled memory back to the older state, and the next write overwrote newer valid contents on disk. Every successful load now sets the snapshot; a failed load changes neither the state nor the snapshot.
7. **A bounded consistency review found one related consent-integrity defect.**
   - Episode `recordedAt` and `consent.expiresAt` were accepted in any format `Date.parse` understands.
   - That included zone-less forms, which are read in *local* time, so a consent expiry depended on the server's time zone. It also included invalid dates that roll over (2026-02-30 became 2 March).
   - Both fields now require strict ISO 8601 UTC. Every caller in the repository already uses `toISOString()` output.
   - The other invariants were reviewed and found intact: input validated before state changes; atomic `record`, `withdraw` and `purgeExpired`; memory and disk consistent; last valid state preserved on failure.

### Small-cell suppression: assessment and change

Work noted that a minimum *total* cohort does not hide small funnel counts. For example, 12 episodes with `reuseReported` = 1 would reveal one person's outcome.

`aggregate()` now releases a stage count only if both the count and its complement (episodes in the cohort that did not reach the stage) are at least `minCohort`. Otherwise the cell is `null` and listed in `suppressedCells`. Zero counts are suppressed too, because "nobody" is also disclosive. `minCohort` must be an integer of at least 2; the default is 10, matching `HPE_OUTCOME_PROTOCOL.md`.

**What this does not solve.** Per-query suppression cannot prevent differencing. Two overlapping queries can be subtracted to recover a suppressed cell, for example the same cohort at two `now` values a day apart, or with and without a `domain` filter. The memory has no consented-real caller and remains offline. Before any real-mode release, the following would also be needed:
- a reviewed release process that fixes the query set in advance (for example, preregistered windows only)
- tracking of released cells, with secondary suppression across overlapping cohorts
- disclosure review by a steward, as `HPE_OUTCOME_PROTOCOL.md` already requires for small cells and overlapping cohorts
- consideration of noise addition, if repeated releases are expected

Nothing here enables research or changes production behaviour.
