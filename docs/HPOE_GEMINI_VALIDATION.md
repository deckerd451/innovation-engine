# Synthetic Gemini pilot validation

Draft backend and disabled-by-default synthetic UI. Production has received controlled backend deployments; do not enable the UI or broaden access before successful inference and review. No personal data may be sent to Gemini. Confirm the configured Google project is unpaid and the selected model supports free inference and structured output using current official documentation and account settings.

## Deployment sequence
1. Review the migration and run it against a disposable PostgreSQL/Supabase environment with the existing HPOE schema. Verify service-role-only RPC access, ineligible denial, two requests per account, twenty total, concurrent reservations, and UTC rollover.
2. Run Deno type checking on supabase/functions/hpoe-synthesize/index.ts. Test authentication failures, malformed requests, provider errors and invalid response shapes with mocked dependencies before deployment.
3. In the existing Supabase dashboard SQL editor, apply the reviewed migration from this branch only after confirming the prior HPOE migration exists. Do not modify audience or consent records.
4. In Edge Functions deploy hpoe-synthesize from the reviewed index.ts. Keep HPOE_SYNTHETIC_ENABLED unset or false. Reuse GEMINI_API_KEY; never retrieve or display it. Set HPOE_GEMINI_MODEL to the verified free model identifier. Do not enable billing.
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
- Supabase diagnostic logs showed upstream Gemini HTTP 503 on two attempts on November 28. No valid generated proposal has been observed. The cause of upstream unavailability is not independently established.
- Operator was instructed to disable HPOE_SYNTHETIC_ENABLED after testing; current secret value has not been independently verified.
- New UI is gated by HPOESyntheticPilot === true and existing collaboration consent; not released or browser-tested. Latest provider classification changes are not confirmed deployed.
- Concurrent quota reservations, UTC rollover and real developmental outcomes remain unverified.
- No paid fallback, personal data submission or quota bypass is authorized.
- Earlier Work results are not evidence for this branch.
