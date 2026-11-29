# Shared AI development protocol
GitHub is the authoritative coordination surface, not any individual chat. **GitHub Issues are disabled in this repository (API 410 on 2026-11-28).** Use `docs/AI_BACKLOG.md` and PR descriptions/comments for claims, handoffs and evidence; do not assume Issues are available. Work coordinates architecture and integration; Codex or other engineering agents implement independent scoped tasks; independent reviewers evaluate evidence. These are roles, not automatically connected services.

## Workflow
1. Read latest main, AGENTS.md, docs/AI_BACKLOG.md, active PRs, and the existing HPE/HPOE documentation; identify current work and dependencies.
2. Before substantive work, edit the backlog in a small dedicated coordination PR or record a scoped assignment and branch in the relevant existing PR. Include agent/session, affected paths, acceptance criteria and UTC timestamp. Check competing claims; claims are advisory, not atomic locks.
3. Implement on an isolated branch; test; open a PR with a clear scope and verification evidence. Coordinate shared schema/interface changes before editing.
4. Require passing checks and independent review for sensitive changes; never bypass production release controls. Report deployed state separately from merged state.
5. Record merged changes, remaining gaps, dependencies and next eligible work in the backlog or PR discussion. Do not overwrite other agents' updates; rebase and resolve concurrent changes.
6. Continue eligible independent work until blocked or complete.

## Integration and release governance (single owner)
The repository has a single owner, who is also the account the agents' GitHub connectors post as. This section refines step 4 of the workflow. It applies to integration decisions and does not change any repository setting.

**Offline integration.** This covers changes that cannot affect production behaviour, real participant data, research enablement, agent dispatch or strategy promotion: synthetic modules, offline evaluation, tests and documentation. A PR in this category may be integrated when all four of the following hold:
1. **Commit-specific technical validation.** An AI agent independent of the PR's author validated the exact head commit, and the validation is recorded in the PR with that commit SHA. Validation of an earlier head does not carry forward: a new commit requires validation of the new head.
2. **Material findings resolved.** Every material finding is fixed and revalidated on the new head, or explicitly accepted by the owner with the reason recorded in the PR. A disclosed limitation is not a resolved finding unless the owner accepts it.
3. **Mandatory checks pass** on that exact head: the deterministic test suite, lint, migration hygiene and any required GitHub Actions checks. Pending, skipped or cancelled checks do not count.
4. **Explicit owner authorization** to integrate that head, recorded in the PR or given directly by the owner.

A formal non-author GitHub approval is **not** required for eligible offline-only integration. AI validation and owner authorization are recorded as PR comments, not as GitHub approvals.

**Sensitive releases.** This covers anything that can change production behaviour, touch real or consented participant data, alter privacy, consent or withdrawal handling in production, enable research, enable automated dispatch, or promote a strategy beyond offline evaluation. Each requires:
- qualified independent human review of the exact change
- a separate release authorization from the owner, given after that review

AI validation alone is not sufficient, and authorizing an offline integration does not authorize a release.

**Gates preserved.** This governance adds no exception to any existing gate. All of these remain in force:
- privacy, consent, withdrawal and small-cell disclosure controls
- the research-off default and research enablement gates
- production release, migration and feature-flag controls
- automated-dispatch defaults (provider capacity zero, dispatch disabled)
- strategy-promotion gates (production promotion disabled; offline activation only after independent evaluation)

Agents never merge, deploy or activate on their own initiative, whichever category applies.

**Classification.** If a PR's category is unclear, treat it as a sensitive release. If a PR mixes offline and sensitive changes, the sensitive requirements apply to the whole PR.

## Priorities
Close the generic developmental loop, then outcome-informed retrieval/evaluation, then controlled adaptive strategies and engineering automation. Avoid infrastructure rewrites. Reuse existing HPE/HPOE, project, capability and consent mechanisms. Keep synthetic inference separate from private data.

## Reporting
Report merged changes, active claims, failed checks, deployment evidence, blockers and next priorities. Distinguish proposed, implemented, tested, deployed and empirically demonstrated. Never publish credentials or private data.

## Current baseline (2026-11-28)
PR #398 merged with six passing checks; #395 superseded. PRs #399, #400, #401, #402 merged, adding private reusable outcomes and independent reuse reports, evidence-guided follow-up, scoped planner support and bounded local solver. The operator reported applying the reusable-outcomes migration and passing the designated-account production functional smoke. Production privileges were verified by the operator. The Home `HPOEReusableOutcomes` flag is enabled on main for the existing pilot audience, and was verified by the operator through authenticated Home without a console override. The withdrawn synthetic outcome remained absent. No demonstrated real cross-collaboration reuse or compounding human development.

## Next steps
1. Private reusable outcomes are live for the existing pilot audience. The migration, functional smoke, privilege checks and deployment verification were reported by the operator. No quota migration needs reapplying.
2. Develop explicit cross-objective outcome permissions, trusted production planner adapter and distinct follow-on collaboration provenance, in isolated branches.
3. Once verified, enable Home control to existing allowlist; keep research off.
4. Use the read-only [coordination report](../.github/workflows/ai-coordination-status.yml) for open PRs, recent merges, main workflow runs and recorded backlog gates. It refreshes on PR head updates and does not dispatch agents or inspect production. Verify the backlog and relevant PR before starting a claim.
