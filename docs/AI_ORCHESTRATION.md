# Shared AI development protocol
GitHub is the authoritative coordination surface, not any individual chat. **GitHub Issues are disabled in this repository (API 410 on 2026-11-28).** Use `docs/AI_BACKLOG.md` and PR descriptions/comments for claims, handoffs and evidence; do not assume Issues are available. Work coordinates architecture and integration; Codex or other engineering agents implement independent scoped tasks; independent reviewers evaluate evidence. These are roles, not automatically connected services.

## Workflow
1. Read latest main, AGENTS.md, docs/AI_BACKLOG.md, active PRs, and the existing HPE/HPOE documentation; identify current work and dependencies.
2. Before substantive work, edit the backlog in a small dedicated coordination PR or record a scoped assignment and branch in the relevant existing PR. Include agent/session, affected paths, acceptance criteria and UTC timestamp. Check competing claims; claims are advisory, not atomic locks.
3. Implement on an isolated branch; test; open a PR with a clear scope and verification evidence. Coordinate shared schema/interface changes before editing.
4. Require passing checks and independent review for sensitive changes; never bypass production release controls. Report deployed state separately from merged state.
5. Record merged changes, remaining gaps, dependencies and next eligible work in the backlog or PR discussion. Do not overwrite other agents' updates; rebase and resolve concurrent changes.
6. Continue eligible independent work until blocked or complete.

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
4. Introduce Codex on disjoint assignments and automate status reporting before exploring programmatic agent dispatch.

## Coordination reports
The existing [AI coordination status workflow](https://github.com/deckerd451/innovation-engine/actions/workflows/ai-coordination-status.yml) reads the queue from main and publishes a job summary and a seven-day JSON artifact. A linked PR merged to main releases dependent tasks and supplies a handoff with the predecessor PR and merge timestamp. A closed unmerged PR or a PR merged to another base requires reconciliation. Human gates surface only after their dependencies merge.

For an unassigned engineering task, record its path scopes, ordered provider candidates, priority, dependencies and acceptance criteria in the [machine-readable queue](ai-development-state.json). Lower priority numbers route first. Provider slots are explicitly configured simultaneous assignment limits and default to zero until capacity is confirmed. Open linked PRs consume provider slots. Candidates cannot overlap known open PR changes or an earlier proposal in the snapshot. Broad changes and pre-PR work still require coordination with active agents. A suggested provider is a proposal, and ownership still follows the claim protocol above.
