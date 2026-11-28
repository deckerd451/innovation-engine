# Shared AI development protocol
GitHub is the authoritative coordination surface, not any individual chat. **GitHub Issues are disabled in this repository (API 410 on 2026-11-28).** Use `docs/AI_BACKLOG.md` and PR descriptions/comments for claims, handoffs and evidence; do not assume Issues are available. Work coordinates architecture and integration; Codex or other engineering agents implement independent scoped tasks; independent reviewers evaluate evidence. These are roles, not automatically connected services.

## Workflow
1. Read latest main, AGENTS.md, docs/AI_BACKLOG.md, active PRs, and the existing HPE/HPOE documentation; identify current work and dependencies.
2. Before substantive work, edit the backlog in a small dedicated coordination PR or record a scoped assignment and branch in the relevant existing PR. Include agent/session, affected paths, acceptance criteria and UTC timestamp. Check competing claims; PR comments are advisory. Use the Git reservation command below for eligible tasks in the machine-readable queue.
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
4. Use the read-only [coordination report](../.github/workflows/ai-coordination-status.yml) for open PRs, recent merges, main workflow runs and recorded backlog gates. It refreshes on PR head updates and does not dispatch agents or inspect production. Verify the backlog and relevant PR before starting a claim.

## Coordination reports
The existing [AI coordination status workflow](https://github.com/deckerd451/innovation-engine/actions/workflows/ai-coordination-status.yml) reads the queue from main and publishes a job summary and a seven-day JSON artifact. A linked PR merged to main releases dependent tasks and supplies a handoff with the predecessor PR and merge timestamp. A closed unmerged PR or a PR merged to another base requires reconciliation. Human gates surface only after their dependencies merge.

For an unassigned engineering task, record its path scopes, ordered provider candidates, priority, dependencies and acceptance criteria in the [machine-readable queue](ai-development-state.json). Lower priority numbers route first. Provider slots are explicitly configured simultaneous assignment limits and default to zero until capacity is confirmed. Open linked PRs consume provider slots. Candidates cannot overlap known open PR changes or an earlier proposal in the snapshot. Broad changes and pre-PR work still require coordination with active agents. A suggested provider is a proposal, and ownership still follows the claim protocol above.

### Claiming an eligible assignment
From the current main checkout, a Git-authorized agent can run `node scripts/ai-coordination-claims.js claim TASK SESSION`. Use an opaque, non-secret session ID. Start work only after the push succeeds and the reservation appears in the ledger. The CLI reads live PR evidence with `gh` before offering a claim and writes a commit to `ai-coordination/claims` using an exact Git ref lease. Competing writes from the same ledger revision cannot both succeed. After a rejected or ambiguous push, inspect the ledger and recompute eligibility before trying again. The claims branch contains only public reservation metadata.

A matching session can use `node scripts/ai-coordination-claims.js release TASK SESSION` to relinquish a reservation. Keep the reservation until the task is linked to its PR in the queue or work has been relinquished. A linked PR merged to main releases its capacity and scope in the report. The ledger coordinates participating agents with push permissions. Work outside the queue can still change scope between the snapshot and the reservation.

### Review, regression and recovery
Split a follow-up into tasks with independently reviewable outputs, disjoint paths and explicit predecessor IDs. Use the latest coordination artifact as the handoff. It records the predecessor PR, commit and acceptance record, as well as blocked dependencies and current ownership. For tasks with configured review and check gates, a merge releases dependents once the required GitHub Actions checks passed and an eligible human other than the PR author approved its exact head. Confirm reviewer access in GitHub for sensitive work. A pending, skipped or canceled check does not attest completion. Failed checks surface as potential regressions for the owner to investigate against baseline.

For a failed or interrupted assignment, post the task ID, PR/head, failed check link and next action in the task PR. A reservation without a checkpoint for 24 hours requests one. The owner can record continued work with `node scripts/ai-coordination-claims.js checkpoint TASK SESSION`. It continues to hold scope and capacity until the owner explicitly releases or abandons it, or a linked PR completes. Use `node scripts/ai-coordination-claims.js abandon TASK SESSION` after stopping work to make the task available for reassessment. A closed linked PR requires an explicit queue update before retrying so a replacement cannot silently duplicate work. GitHub comments should use ordinary status text and links. Do not tag an agent to transfer a reservation or report completion.

For live report verification after merge, use a main-branch workflow run and confirm the job summary and downloadable JSON artifact agree on the main commit, linked PRs and task status. The pull-request CI exercises the candidate logic with fixtures. A PR-triggered report collects from trusted main.

### Agent messages in pull requests
For tasks linked to a PR, use `node scripts/ai-coordination-inbox.js read TASK` to retrieve structured messages with authors and commit currency. An authenticated agent with PR comment access can use `node scripts/ai-coordination-inbox.js send TASK handoff "Public result and next action"`. Other message kinds are `checkpoint`, `blocked` and `recovery`. Messages are public, reject mentions and HTML in message text, and are pinned to the PR head observed by the sender. The reader surfaces messages from associated human accounts and the known Codex connector; messages remain advisory even when current. They never release reservations, count as approvals or invoke providers. The CLI uses GitHub's PR comment endpoint, which is shared with Issues at the API level. Existing interactive agents can still use ordinary PR comments and the report without the CLI.
