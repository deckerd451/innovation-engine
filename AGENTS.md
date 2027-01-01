# Innovation Engine agent instructions
Mission: build a self-improving engine for compounding human potential. Close the loop: aspiration → intelligent orchestration → voluntary collaboration → confirmed developmental outcome → authorized reuse → further opportunities. Learn from outcomes and independently evaluate improvements.
Read docs/AI_ORCHESTRATION.md and existing HPE/HPOE documentation before changes. Use GitHub issues and PRs for coordination. Check active PRs and claimed work before editing. Use isolated branches; do not overwrite another agent's work. Continue eligible work without routine approvals, within available permissions. Preserve free-tier constraints, consent, privacy, withdrawal and release gates. Never send private member data to synthetic-only inference. No secrets or member data in this public repository. Do not claim deployment or real outcomes without evidence.

## Lessons from past failures
Each of these has already caused failed checks or review findings here. Apply them before opening a PR.
- **Every check must be green before asking to merge, including the browser `journeys` and `unified-ui` jobs.** A merge button that GitHub leaves enabled is not proof that everything passed. PR #561 merged with its own new browser test failing, and the same failure then hit #562, #563, #566, #567 and #568. If a failure was there before your change, say so in the PR and fix it first.
- **Tests must not expire.** Use dates relative to now, never a fixed calendar date that has to stay recent or in the future (#567, #568).
- **Test setup must match production.** Copy the real columns, grants and policies (#551, #552). For browser tests that use Messages, call `appHarness({ messagingOrigin: true })`; on localhost, a development guard blocks realtime (#571).
- **Use `node:crypto`, not `Math.random()`, in new test code, and compare full URL origins, not parts of a URL.** CodeQL flags both (#550, #555).
- **When you change a script or stylesheet, update its `?v=` value in `index.html`.** Keep the existing text and add to the end, because some tests look for the older text (#567, #572).
- **Ignore late results.** Before an async result changes the screen or a draft, check that the member, conversation and session are still the ones it started with. Prevent double sends (#559, #571, #572).
