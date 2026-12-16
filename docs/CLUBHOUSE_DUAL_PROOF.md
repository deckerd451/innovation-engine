# Clubhouse dual-session proof — security review draft

Companion [Nearify #825](https://github.com/deckerd451/nearify-ios/pull/825) at d7e3456af1934ae1138fb3f1984d2bf29609e27d. No client, activation or production changes. Existing links and snapshots remain usable only under their existing product rules. The new path ignores uploaded context.

## Trust boundary

An explicit first-party action would submit the current IE bearer in Authorization and current Nearify bearer in X-Nearify-Authorization over TLS to the IE function. Both tokens are sensitive. Never persist, log, forward across redirects or instrument them. Use the existing IE service role only inside the function. NEARIFY_PUBLISHABLE_KEY is the existing Nearify public client key. No new signing key. Keep platform JWT verification enabled.

POST a JSON object with only intent, then repeat it with the returned ticket. Each call rechecks both exact tokens via their own fixed Auth service and checks current database sessions. Both accounts must be controlled simultaneously. This proves session possession, not legal identity or protection against theft of both credentials. A ticket binds both sessions, the derived member, Nearify profile incarnation and operation for 60 seconds. Only the latest outstanding ticket per member works. Consume atomically. A stolen pair of still-valid bearer tokens can obtain a fresh challenge. Never present this as device-bound authentication.

- confirm requires the server-derived profile to match the current mapping. It resets both choices to off. Mismatches require normal unlink and relink. Never auto-reassign.
- enable_view requires a separate affirmative choice to see private Clubhouse labels and existing context consent.
- enable_appearance requires a separate affirmative choice to appear to eligible accepted contacts and current discoverability.
- read requires both verified bindings, respective choices, visible active accounts, accepted relationships in both projects and no conflicting or blocked relationships. Return IE community IDs only. No history or analytics.
- withdraw_clubhouse_nearify() needs IE auth alone. It erases both permissions, confirmation and pending challenges. Mapping and Nearify permission updates also invalidate the binding, including benign edits. Reconfirmation is intentionally conservative.

A future consumer must drop pending results and clear rendered state on switch, logout, withdrawal or failure. Never reuse a result across requests. No UI or consumer is supplied here.

## Rehearsal and limits

Use sibling innovation-engine and nearify-ios checkouts at the reviewed heads. In a disposable IE checkout install @electric-sql/pglite@0.6.3 with npm install --no-save --ignore-scripts --package-lock=false. Run node scripts/tests/clubhouse-dual-proof.mjs. The synthetic fixture executes both migrations, verifier and rollbacks with two independent in-memory PostgreSQL databases and mocked HTTP Auth. No live JWT signing, Supabase gateway, production policies, concurrent load or deployed Deno validation. Test positive visibility flags are synthetic.

Before release verify actual Nearify profile visibility semantics. Missing is_hidden or is_disabled denies all. Validate authoritative block sources, profile assignment and bilateral connection write policies, session deletion and expiry, private schema grants, trigger lock impact and direct Nearify RPC privacy. Peer digests use a fresh server nonce and random order per snapshot. Known underlying stamps still permit comparison and list length remains observable. Cross-project reads have a revocation race between snapshots. No distributed atomicity is claimed. Confirm gateway redaction of both authorization headers and test real signature rejection in isolated staging. No release until these risks are resolved or reviewed explicitly.

## Change control

Require passing repository checks, independent qualified human security review of both exact revisions, separate subsequent owner release authorization and explicit approval for database and function changes. Rehearse using synthetic accounts first. Apply Nearify 20261218000000_clubhouse_session_proof.sql then IE 20261218_clubhouse_dual_proof.sql manually. Verify grants, deny cases and existing app regressions before any function activation. Keep Yarn Wall disabled.

To revert, stop the function first. Run IE supabase/sql/rollback/20261218_clubhouse_dual_proof_rollback.sql then Nearify supabase/rollback/20261218000000_clubhouse_session_proof_rollback.sql. Verify RPC and trigger removal and legacy app operation. Rollback discards draft permissions and versions. Never restore them from legacy mappings.

## Qualification evidence and open gates

- CodeQL alert 68 concerned the test transport. Use full URL equality and reject lookalike origins. The verifier still pins both production origins.
- The original synthetic read produced one stale result when a block landed after the Nearify snapshot. A consuming read now requires membership in two independently salted snapshots. A block between them yields no result. The final snapshot still precedes the IE decision. Revocations after the last check can race the response.
- Local rehearsal used two private PostgreSQL 17 fixtures with GoTrue v2.199.0, Kong 3.9 and PostgREST v14.18. Four synthetic users signed up and logged in. The verifier ran in memory with only the two origins substituted for loopback. Signed sessions, altered signatures, wrong project, account mismatch, peer withdrawal via PostgREST between reads, a concurrent block, and global sign-out with a pending ticket on each side passed. No raw access, refresh or service token matched the eight container logs. No deployed function, ingress telemetry or real client was exercised.
- Nearify Web schema 56209990 lists profiles.user_id as unique and owner-bound. It lacks the two assumed visibility flags. Event-scoped connections allow multiple rows per pair, which the draft denies. Participant update policies alone do not establish independent acceptance or durable blocking. Obtain schema-only confirmation of current constraints, triggers, grants, RLS, block sources and discoverability semantics. Never treat signal preferences as Clubhouse consent.
- Require independent human review of both revised heads, CI, and subsequent owner authorization. No activation.
