# Synthetic Gemini pilot validation

The fictional generation pilot is approved for the two existing allowlisted accounts. Access requires collaboration opt-in and an enabled server switch. No personal data may be sent to Gemini. Confirm the configured Google project is unpaid and the selected model supports free inference and structured output using current official documentation and account settings.

## Deployment sequence
1. Review the migration and run it against a disposable PostgreSQL/Supabase environment with the existing HPOE schema. Verify service-role-only RPC access, ineligible denial, two requests per account, twenty total, concurrent reservations, and UTC rollover.
2. Run Deno type checking on supabase/functions/hpoe-synthesize/index.ts. Test authentication failures, malformed requests, provider errors and invalid response shapes with mocked dependencies before deployment.
3. In the existing Supabase dashboard SQL editor, apply the reviewed migration from this branch only after confirming the prior HPOE migration exists. Do not modify audience or consent records.
4. Deploy the reviewed hpoe-synthesize function directory with both index.ts and handler.ts using the project’s normal Supabase deployment path. Keep HPOE_SYNTHETIC_ENABLED unset or false. Reuse GEMINI_API_KEY; never retrieve or display it. Set HPOE_GEMINI_MODEL to the verified free model identifier. Do not enable billing.
5. Verify the disabled endpoint returns 503. Set HPOE_SYNTHETIC_ENABLED=true only for the bounded test window. Existing HPOE audience and opt-in gate access.
6. From an authenticated eligible account, POST {"operation":"synthetic"} to the function with its current access token and project publishable/anon key. Never share the token. Verify HTTP 200, synthetic=true, verified=false, and proposal fields. Check that outputAsset equals nextInputAsset and capability equals nextUsesCapability. Evaluate substantive feasibility separately; matching strings alone do not prove meaningful propagation.
7. Disable HPOE_SYNTHETIC_ENABLED immediately after testing. Record sanitized output and status, not credentials. No frontend or participant rollout is authorized by this test.

## Rollback
Disable the server switch first. Remove the deployed function if necessary. If removing the database objects, run in SQL editor:
```sql
BEGIN;
DROP FUNCTION IF EXISTS public.hpoe_reserve_generation(uuid);
DROP TABLE IF EXISTS public.hpoe_generation_usage;
COMMIT;
```
This removes only the new quota objects. Do not remove existing HPOE consent or collaboration tables. Keep the Gemini secret unless independently deciding to revoke it.

## Evidence
As of 2026-11-28:
- Earlier revisions passed CI database authorization, migration hygiene, unit and security checks. Latest revision must pass independently.
- Operator reported successful production migration and Edge Function deployment. Screenshots confirmed disabled 503, unauthenticated rejection, browser OPTIONS 204, and generation POST 502.
- Supabase diagnostic logs showed upstream Gemini HTTP 503 on two attempts on November 28. Subsequent controlled tests generated a schema-valid fictional proposal through the production endpoint and rendered a fictional pantry example on Home. The cause of upstream unavailability is not independently established.
- The operator reported disabling HPOE_SYNTHETIC_ENABLED after the endpoint test. Confirm the switch before the rollout.
- The UI stays gated by HPOESyntheticPilot and collaboration consent. Local Chromium verifies fictional success and provider-error rendering at phone and desktop widths. This uses a fixture response and does not establish live inference.
- Disposable PostgreSQL tests now check 33 reservation attempts from 11 accounts, the 20 total and two-per-account limits, prior UTC day cleanup with a different session time zone, and rollback. Real developmental outcomes remain unverified.
- No paid fallback, personal data submission or quota bypass is authorized.
- Earlier Work results are not evidence for this branch.

## Provider recovery

Google documents upstream HTTP 503 as a retryable availability response. The two observed errors do not establish which upstream condition caused them. `gemini-3.1-flash-lite` is documented for free-tier standard text generation and structured outputs. This confirms the published model terms. Actual enablement and remaining quota depend on the configured Google project.

- [Troubleshooting](https://ai.google.dev/gemini-api/docs/troubleshooting)
- [Gemini 3.1 Flash-Lite model capabilities](https://ai.google.dev/gemini-api/docs/models/gemini-3.1-flash-lite)
- [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing)

Confirm the existing key belongs to a Free Tier project in Google AI Studio. Use the supported model setting in the existing Supabase project. Keep one upstream call per reservation. Failed upstream calls still count, and the function does not switch providers, retry automatically or return upstream bodies. The logs record the configured model ID and an HTTP status or coarse failure category. Keep private member data, API credentials and session tokens out of diagnostics.

## Evidence for a second real opportunity

Use the fictional result only to assess whether the proposed chain is coherent. For a real collaboration, use the existing private invitation and independent confirmation workflow. Agree beforehand on the first action, the artifact that can be shared and how participants will demonstrate the capability. Confirm that the artifact exists, the capability was exercised and the intended recipient has agreed to its reuse. Check whether the next collaboration actually used either. Record only voluntarily confirmed evidence under the applicable consent and retention rules. Research stays off.

## Limited production rollout

Keep the two existing allowlist entries and collaboration opt-in. Confirm that both Edge Function files are deployed and that the quota migration is recorded in the repository and applied in production. After GitHub Pages deploys the Home flag, set `HPOE_SYNTHETIC_ENABLED=true` and verify access from a normal signed-in tab. Research remains disabled.

To pause generation, set `HPOE_SYNTHETIC_ENABLED=false`. To remove the Home control, revert the `HPOESyntheticPilot` flag and redeploy Pages. Both actions preserve the quota ledger and existing consent.

## Pilot quota change

The follow-up migration raises the per-account limit to four and retains the 20-attempt daily global cap, existing usage, UTC rollover, allowlist, and consent checks. Apply `20261130_hpoe_pilot_quota_headroom.sql` after the original quota migration. The rollback restores the reservation cap of two while keeping any usage above two in the ledger. Keep the synthetic feature off outside a controlled test window and the existing Google project on Free tier.
