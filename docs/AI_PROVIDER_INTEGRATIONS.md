# GitHub provider integration

## Claude Code

The repository has an Anthropic GitHub Action configured to use its existing Claude Code OAuth secret. Use a PR comment, review comment, or review that begins with `@claude ` followed by the request. The workflow requires a human repository owner, member, or collaborator, and the upstream action checks the requester's repository write permission. Start one narrow request at a time. The job is serialized per PR and limited to eight model turns and ten minutes of runner time. These limits bound individual jobs and do not measure subscription quota.

The [public run history](https://github.com/deckerd451/innovation-engine/actions/workflows/claude.yml) confirms that PR activity has created workflow runs, including bot activity under the earlier event filters. The 25 most recent visible runs at inspection all had a skipped conclusion. A successful OAuth-backed invocation, remaining capacity, and write access remain unverified. The coordination report never posts agent commands.

## Codex and Work

The Codex GitHub connector completed reviews on [#407](https://github.com/deckerd451/innovation-engine/pull/407) and [#411](https://github.com/deckerd451/innovation-engine/pull/411). Its review comments document PR-scoped `@codex review` and follow-up requests. Review is an available GitHub integration. Arbitrary backlog task dispatch through that connector remains unverified.

The Codex CLI is installed in the onboarding machine and reports a ChatGPT login. Its read-only `codex cloud list` request failed from this environment, so subscription-backed programmatic task creation and polling remain unverified. The [Codex GitHub Action](https://github.com/openai/codex-action) documents an OpenAI API key for hosted inference. No such path was configured for this repository during onboarding. Git transport and GitHub PR activity provide evidence of repository work but no provider capacity signal.

The current task has no callable Work task or session integration. Use the shared repository handoffs as the integration contract. Keep automated dispatch disabled until the target provider can authenticate, accept a scoped assignment, report its terminal status, and enforce authorization and usage limits with existing entitlements.

### Verification and operating boundaries

The pinned Claude action's [entrypoint](https://github.com/anthropics/claude-code-action/blob/4411a9e9b0283becf4b924f7bce360fd7756c78c/src/entrypoints/run.ts) performs the repository permission check before executing the request. Its [permission code](https://github.com/anthropics/claude-code-action/blob/4411a9e9b0283becf4b924f7bce360fd7756c78c/src/github/validation/permissions.ts) calls GitHub's collaborator permission endpoint and accepts regular users with admin or write permission. The workflow also requires the event sender to match the GitHub actor, rejects reruns of the same event, and explicitly disables fork PR execution in the action. Submit a new explicit request for an intentional retry. The OAuth binding stays at the action step, and checkout does not persist the GitHub credential. The action may obtain its own GitHub App token at runtime, so the YAML job permissions alone do not establish that token's effective scope.

Treat completed Codex review status as review activity on a specific PR commit. It does not establish a general-purpose dispatch credential or an independent human approval. Treat Claude workflow conclusions of skipped, canceled, or failed as distinct from completed agent execution. Work currently exchanges evidence through the shared PR protocol. When an authorized live test becomes possible, record which repository and role can invoke it, how quota and concurrent jobs are bounded, and whether a terminal provider result can be correlated to the originating commit without retries invoking an agent twice.
