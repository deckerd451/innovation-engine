# Cross-collaboration propagation production validation

Scope this test to the existing Innovation Engine Supabase production project and designated synthetic accounts. Keep the public Home `HPOEOutcomeTransfer` flag off throughout the test. Leave private reusable outcomes enabled for the existing pilot and keep research off. No Gemini request or paid infrastructure is needed.

## Accounts and prerequisites

| Account | Role | Required setup |
|---|---|---|
| A | Participant in both collaborations | Signed in, opted into collaboration, visible and active. Use a designated account that can invite B and C. |
| B | Original collaborator | Signed in, opted in, visible and active, with an accepted A–B connection. Independently approves the transfer. |
| C | New follow-on collaborator | Third designated synthetic account, signed in, opted in, visible and active, with an accepted A–C connection. Cannot already be part of A–B's source collaboration. |

All three must be on the pilot audience list. If C is new, the operator adds only its designated auth UUID to the audience through the existing operator workflow, and C explicitly opts in through Home. Keep identifiers out of GitHub and shared evidence. Use separate browser profiles or otherwise isolated sessions and verify the displayed account in each. Two tabs sharing the same sign-in storage are insufficient.

Use supported objectives with complementary listed skills. For example, A can list Project management and JavaScript, B Gardening, and C Teaching. Start with the community garden objective and use a beginner coding session as the follow-on. Only adjust designated synthetic profiles. A needs no outstanding outgoing invitation, and A–C must be eligible under the existing open collaboration and recent decline rules. Use a fresh synthetic source or one that already belongs solely to A and B. Keep any existing test cleanup reversible through the app's scoped withdrawal controls.

## Migration preflight

On production, confirm the deployed Pages revision includes #409 and that the feature flag is absent or false. Confirm the base collaboration and reusable-outcomes migrations already exist. A missing prerequisite is a blocker to applying dependent SQL.

```sql
SELECT
  to_regclass('public.hpoe_collaboration') IS NOT NULL AS collaboration_exists,
  to_regclass('public.hpoe_reusable_outcome') IS NOT NULL AS outcomes_exist,
  to_regprocedure('public.hpoe_my_reusable_outcomes(uuid[])') IS NOT NULL AS outcome_read_exists,
  to_regclass('public.hpoe_outcome_transfer') IS NOT NULL AS transfer_exists,
  to_regprocedure('public.hpoe_invite_follow_on(uuid,uuid,uuid,text)') IS NOT NULL AS follow_on_exists;
```

The first three values must be true. If both P1 objects are absent, apply the complete reviewed files in order, one transaction per file, using the established production migration path. Each file includes its own transaction.

1. [20261202_hpoe_outcome_transfer.sql](../supabase/sql/migrations/20261202_hpoe_outcome_transfer.sql)
2. [20261203_hpoe_follow_on_invitation.sql](../supabase/sql/migrations/20261203_hpoe_follow_on_invitation.sql)

If only the transfer exists, verify its earlier read RPC and run only the follow-on file. If both exist, verify the catalog below and avoid reapplying either. If the catalog is inconsistent with those states, stop and reconcile the deployment. Do not reapply P0 or quota migrations.

## Read-only authorization gate

```sql
SELECT
  c.relrowsecurity AS rls_enabled,
  has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE') AS anon_direct_access,
  has_table_privilege('authenticated', c.oid, 'SELECT,INSERT,UPDATE,DELETE') AS authenticated_direct_access
FROM pg_class c
WHERE c.oid = 'public.hpoe_outcome_transfer'::regclass;

WITH expected(signature, client_callable) AS (VALUES
  ('public.hpoe_outcome_transfer_targets(uuid)', true),
  ('public.hpoe_my_outcome_transfers(uuid)', true),
  ('public.hpoe_propose_outcome_transfer(uuid,uuid,uuid)', true),
  ('public.hpoe_change_outcome_transfer(uuid,text)', true),
  ('public.hpoe_invite_follow_on(uuid,uuid,uuid,text)', true),
  ('public.hpoe_my_outcome_transfers_v1(uuid)', false),
  ('public.hpoe_outcome_transfer_eligible(public.hpoe_collaboration,public.hpoe_collaboration)', false)
)
SELECT e.signature, p.oid IS NOT NULL AS present,
  has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_execute,
  e.client_callable AS expected_authenticated
FROM expected e LEFT JOIN pg_proc p ON p.oid = to_regprocedure(e.signature);

SELECT 'target_accepted' = ANY(p.proargnames) AS presents_acceptance_state
FROM pg_proc p WHERE p.oid = 'public.hpoe_my_outcome_transfers(uuid)'::regprocedure;
```

Require the table row to be `true, false, false`. Require every RPC to be present, every anonymous execute value false, and authenticated execute to match the expected value. Require the acceptance-state check to be true.

## Three-account authenticated smoke

1. In A, use the Home aspiration field to explore a community garden. Verify the proposed A–B pairing and send the invitation. B accepts. A or B starts the action and A and B each confirm it. A proposes a plainly fictional reusable asset, such as `[TEST] Fictional one-bed checklist`. B independently confirms it and authorizes reuse within the source pair.
2. In each designated browser tab, set `window.HPOEOutcomeTransfer = true` in DevTools solely for this smoke. Open the collaboration from **Your collaborations** in You (close and reopen it if it is already open), then **More**. Keep every other flag as deployed. Verify a normal signed-in reload without the override does not show cross-collaboration reuse. Reapply the tab override for the test.
3. In A's source, open **Reuse across collaborations**. Choose **Explore a beginner coding session** as the new objective and click **Plan a distinct follow-on collaboration**. Verify that the plan names C, explains the complementary skills, and leaves practical prerequisites to verify. Verify plan preview alone does not send anything. Click **Send this follow-on invitation** once.
4. As C, verify a distinct objective-only invitation appears. Source participants, descriptions and source IDs must be absent. Before accepting, C must see no grant for that target through the read RPC. As B, the source shows a grant waiting for target acceptance and no authorization button.
5. C accepts. C still must see no transfer until B approves. B reopens the source panel and confirms **Authorize reuse in this collaboration** for the exact follow-on. A must not see a control to approve its own proposal.
6. As C, reopen the accepted target. Verify the authorized description appears in the private panel, without B's identity or the source collaboration ID. Verify the same outcome is absent when C requests the source collaboration and when B requests the target collaboration. In A, an editable project draft must exclude the private asset description. No call to `hpoe-synthesize` should occur from planning, sending, reviewing or recording reuse.
7. Start the target action. Verify transfer reuse cannot be recorded until A and C independently confirm the target's first action. Then have C report reuse and verify the status is only their own report. A independently reports reuse and both see the joint status after reopening.
8. As A or B, withdraw the original outcome. As C, reopen the target and reload with the test flag to confirm its grant and outcome are absent, while the accepted follow-on remains. Clean up only the synthetic test records created for this run, according to the operator's existing test-data procedure. Restore any temporary profile edits and remove tab overrides.

For the read checks, use the signed-in tab's existing client, substituting the exact synthetic source or target ID locally. Obtain those IDs from the designated test account's own collaboration list and keep them out of the evidence record. Return only a count.

```js
await (async () => {
  const { data, error } = await window.supabase.rpc("hpoe_my_outcome_transfers", {
    p_collaboration: "<local synthetic collaboration UUID>"
  });
  return error ? { errorCode: error.code } : { visibleCount: data.length };
})();
```

For an additional authenticated negative check, B can attempt to record reuse against the exact synthetic transfer ID while outside the target. Expect SQLSTATE `42501`. Use only the ID from B's own source-side view, and verify the target's report state stays unchanged. The disposable database authorization tests separately cover an unrelated member, expired and withdrawn grants, and anonymous denial. The multi-cycle fixture also checks that approving or withdrawing one branch does not change another, that two grants can converge on one follow-on, and that its jointly confirmed output can start a new cycle.

## Release decision and rollback

- Record only the tested Pages revision, migration filenames, catalog booleans, named checks with pass/fail and time, and synthetic cleanup result. Keep credentials, identifiers and descriptions in the operator's browser. These are functional and authorization tests, not evidence of real human development.
- Require all catalog and smoke checks, clean withdrawal, passing CI and independent review. Keep the flag off if any item fails or the third designated account is unavailable.
- After passing, enable `HPOEOutcomeTransfer` in a separate reviewed release PR for the existing pilot mechanism. Verify normal Home in a designated eligible account without the override and confirm an account outside the audience still cannot access the workflow. Do not broaden the rollout audience beyond designated accounts without separate authorization.
- To pause the interface, unset the flag and redeploy. This preserves stored records. An active API path remains limited by the server authorization checks. Coordinate removal of designated audience entries if access must be suspended. Use [the follow-on rollback](../supabase/sql/rollback/20261203_hpoe_follow_on_invitation_rollback.sql) before [the transfer rollback](../supabase/sql/rollback/20261202_hpoe_outcome_transfer_rollback.sql) only if necessary. The second rollback deletes scoped grants and reuse reports. Keep P0 and its records intact.
