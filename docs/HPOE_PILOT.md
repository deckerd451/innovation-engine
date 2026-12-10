# Human Potential Orchestration Engine pilot

## Repository audit

Audited Innovation Engine at `8b5c5041`, after the HPE participation pilot shipped. The existing browser application and Supabase policies are the integration surface. No runtime dependency, model call, job, tracking event or external credential was added. The package audit reported zero known vulnerabilities in the lockfile. This check does not inventory hosted CDN or platform dependencies.

| Existing surface | Verified in this repository | Use in this slice |
|---|---|---|
| Home and HPE | Keyword finder, inbox priority, project recommendations, verified external opportunities and separate consent | Preserve all of them. Add one experimental disclosure in the existing Home search card. |
| Relationships | Accepted connection records and existing visibility fields | Limit suggestions to accepted connections with a collaboration opt-in. Exclude hidden and disabled profiles. |
| Messaging and projects | Maintained conversation entry point, enhanced project form, project tasks and assistance | Open the existing conversation after acceptance. Open an editable project draft after a member records that work started. The draft contains template text only. |
| Capability memory | Private attempts and verified evidence tied to project workflows | Preserve those permissions. Use only self-listed skills for this experiment. |
| Nearify | Existing encounter integration and optional public feed for discovery candidates | Independent of collaboration eligibility. No encounter or feed signal is used here. |
| CharlestonHacks and BUILDSPACE | Local community context and the existing Innovation Engine project experience | Use CharlestonHacks as the proposed validation community. Use the existing project workflow in this repository for execution. External participation agreements need confirmation. |
| ROOK | No orchestration or outcome API contract was verified in this checkout | Review aggregate pilot findings with a research steward. Assess a ROOK integration once interface and data-handling terms are available. |

## Architecture and data

The browser recognizes specific phrases for three proposal types. It looks for two complementary skills listed by the member and an eligible connection. It abstains on unsupported, ambiguous or clearly negated requests and when no complementary pair is available. It explains the match in terms of what each person listed. Every proposal includes an achievable first action and a reminder to verify missing prerequisites. Places, resources, expertise, eligibility, capacity and results remain unconfirmed until people establish them.

Supabase adds an operator-only audience table, one opt-in table and one participant-only collaboration table. Account-bound RPCs return up to 50 eligible connections and 20 collaboration summaries per page, with pending invitations shown first. Members can navigate to older records to act on or remove them. There is no free-text field or unrestricted record access. The draft stays in the browser. An explicit invite sends the recipient profile identifier and a generic proposal type. The recipient sees the proposal and can accept or decline before the introduction is available. Only a still-eligible accepted connection can use the conversation handoff. An incoming invitation changes the existing Home disclosure label. There is no push, email, count badge, or automatic message. The indicator refreshes on Home mount and when the window regains focus.

| Event | Evidence retained |
|---|---|
| A proposal appears | In the current browser tab |
| Sender invites | Participant-only pending record |
| Recipient accepts or declines | Recipient action, enforced by the database |
| A participant says work started | Member-reported start |
| Each participant confirms the first action | Independent confirmations, visibly distinguished from joint confirmation |

Open collaborations and recent declines suppress repeat suggestions for the same pair while those records exist. Leaving the experiment or deleting an account cascades shared collaboration records. Either participant can remove a collaboration for both members. Existing independent project and messaging records follow their existing privacy and deletion rules. No confirmation outcome is written to analytics or used to rank people. Nonresponse carries no negative interpretation.

The experimental panel offers an independent path to local assistance through the provider's official 211 page. The link is available before opting in and sends no request text. The platform does not infer a need or determine eligibility. [Trident United Way 211](https://www.tuw.org/211)

## What the tests establish

- A synthetic garden scenario produces a new proposal and concrete first action from explicit complementary skills, even when the existing Home keyword finder finds no existing project or opportunity on the same fixture.
- The deterministic suite tests all three templates, unsupported and negated input, ambiguous input, duplicate skills, missing skills and the bounded candidate limit. Templates produce no invented participants or resource availability. The client uses zero model calls and the suite reports runtime for 1,000 local runs.
- Disposable PostgreSQL tests exercise anonymous and cross-account denial, consent and connection filtering, duplicate and invalid transitions, identity withholding before consent, independent outcome confirmation, withdrawal cascade and rollback.
- The two-account Chromium flow checks Home with the feature off, opt-in, support before opt-in, suggestion, invitation, acceptance, conversation and project-form handoffs, confirmation, opt-out, responsive layout and automated WCAG checks. It uses a synthetic database client. The separate PostgreSQL suite checks the actual policy and RPC enforcement.

A separate disposable local stack using GoTrue v2.177.0, PostgREST v12.2.12 and PostgreSQL 16 verified two genuine password sign-ins and their signed JWTs against the actual HPOE migration. The API smoke test covered default-deny audience, authenticated opt-in, actor mismatch, invitations, the private pending indicator, identity after acceptance, independent confirmation, audience removal and withdrawal cascades. It used the repository's minimal community and relationship fixtures. Hosted browser authentication, message delivery and project persistence on the full deployed schema still require a hosted staging run.

These tests establish behavior on synthetic evidence. They leave real-world usefulness, false-match rates, database latency at deployment scale, and comparative outcomes unmeasured.

## CharlestonHacks controlled pilot

Recruit 10–15 Charleston-area adults after the organizer and privacy steward approve the plan. Target 12 to balance the six possible sequences of three discovery methods. Recruitment is voluntary and participation remains independent of access to support. Use only shareable challenge briefs, explicitly offered capabilities and provider-confirmed resources. Agree on accessibility accommodations and compensation before recruitment.

Each adult uses conventional web search, AI-assisted discovery and HPOE once, against three matched Charleston briefs. Rotate both method order and which brief goes with which method. Allow the same preparation time and the same public fact packet. Give each method a fixed session length and the same ability to ask a facilitator for clarifications. Exclude real participant data and private needs from search queries and external AI prompts. Blind reviewers to the discovery method when they assess the proposed plan, feasibility and unsupported claims.

Run a separate voluntary action period. Participants select one proposal they are willing to pursue. Track denominator, invitation acceptance, a first action taken within 14 days and independent confirmation from both people where applicable. Ask each person separately whether they already intended to work with that collaborator and whether the action probably would have happened without the method. Report self-reported counterfactuals as perceptions. The selection step and small sample prevent causal attribution across conditions.

Keep proposal, acceptance, action started and jointly confirmed action distinct. Record declines only if voluntarily explained and leave nonresponse as missing. Do not use clicks or time on site as outcomes. For participant-reported belonging, autonomy or competence, use a separately consented and reviewed instrument. Set the deletion deadline and the date of aggregate publication before collecting research. Limit access to the approved steward and suppress small cells. Research collection stays off pending approvals and separate consent.

Each method receives the same minimum evidence rubric. Check complementary roles, current resource evidence, a specific achievable first action, non-coercive consent and clear unresolved prerequisites. Stop the pilot if participants report privacy breaches, pressure to participate or resource claims that cause harm. Only approved aggregates may leave the evaluation workspace.

## Compositional experiment

The separate `HPOECompositionalPilot` module takes permission-filtered structured facts for an existing project or organization objective. It combines shared capability gaps and needs, up to four explicitly opted-in prospective participants, and resource records with a verification reference and future availability cutoff. When there is room on the proposed team, the planner can suggest one additional person whose stated learning goal matches a supplied capability. Learning goals never count as capability coverage. It returns a proposal with coverage, remaining prerequisites and one first action. It does not claim global optimality, confirm commitments or book resources.

The compositional planner also accepts evidence of reusable assets from a trusted adapter. It only considers an asset when the adapter supplies confirmation, explicit authorization for the exact target objective, and current availability evidence. The output identifies the source outcome and explains each selected person's contribution and which stated learning goals another selected participant could support. The planner does not grant access, infer consent or widen the production audience. The private collaboration outcome records do not authorize cross-objective sharing by themselves.

Inputs must come from an authorized adapter. A verification reference by itself is not proof of a real resource, so the engine has no production data connector, UI action, or invitation path. Both experimental flags remain unset. Tests exercise project and organization objectives, multi-person composition, consent filtering, stale or unverifiable resources and abstention. The current production HPE catalog remains independent.

Verified interfaces are the existing Innovation Engine profile and connection schema, project-creation and messaging entry points, and the Nearify feed and identity-bound presence paths described in the repository. The checkout does not establish independent CharlestonHacks or ROOK APIs or a separate BUILDSPACE project API. Treat CharlestonHacks as the proposed human partner, use the existing project tools, and defer other dependencies until interface ownership and data-sharing terms are verified.

## Release and rollback

1. Preserve `window.HPOECollaborationPilot = true` on `main`, as intentionally enabled for the production allowlist by the recorded pilot decision. HPE participation has independent consent and tables. Do not unset either pilot merely to satisfy outdated documentation; research remains off.
2. Prefer applying `supabase/sql/migrations/20261128_hpoe_collaboration.sql` and exercising real sign-in, opt-in, invitation, messaging and project handoffs, both confirmations, visibility controls and deletion in an isolated staging Supabase project. If staging is unavailable and the release owner accepts the residual risk, first verify production schema compatibility read-only, then validate only with designated synthetic test accounts and clearly labeled test projects. Do not copy member data, change other members' records or send unsolicited invitations. Repository browser and disposable-database tests are synthetic and are not authenticated production validation.
3. Before a production pilot, obtain release approval for audience, retention, withdrawal handling and abuse response. The database audience defaults to empty. After approval, an operator adds only the approved test account UUIDs to `public.hpoe_audience`. Remove a UUID to block new invitations and progression while retaining the member’s ability to withdraw. The client flag and database audience must both permit new participation. Keep research off.
   Use the supported operator migration connection to add or remove approved auth UUIDs. Treat the values as private operational data and do not commit them. For example, use `INSERT INTO public.hpoe_audience(user_id) VALUES ('<approved-auth-uuid>') ON CONFLICT DO NOTHING` to allow one test account. For suspension, use `DELETE FROM public.hpoe_audience WHERE user_id = '<approved-auth-uuid>'`.

4. The production flag is already enabled on `main`; preserve it and deploy the reviewed shell through the normal release process only after the required checks and compatibility review. Apply schema changes only when separately authorized and only after confirming the intended project. Monitor availability and test opt-out regularly.
5. For a release regression, revert the release commit while preserving consent, allowlist state and withdrawal access. Pause the pilot only for a specific privacy or security incident, and coordinate a withdrawal route for members with stored records during the pause. For removal, the matching rollback drops the HPOE functions and tables, including all HPOE records. Rehearse on staging and approve data handling before dropping the tables. Existing HPE consent, opportunity inventory, conversations and projects have separate storage.

## Remaining objectives

The connected workflow supports two members and three curated templates. The isolated compositional planner combines multiple structured inputs but does not yet feed production invitations or verify resource records itself. Long-term development and real-world outcomes remain unmeasured. Structured resource and organization consent, invitation discoverability beyond opening Home, accessibility of the downstream project form, comparison with external baselines and an approved evaluation are the next release milestones.

## Reusable outcomes

After both collaborators confirm the first action, either may propose one short description of a reusable asset or practiced capability. The other collaborator must confirm that exact proposal and agree to reuse it within the pair. The report is private to those two accounts. A new proposal receives a new identifier, so a confirmation from an old screen cannot approve a replacement. Either participant may withdraw the report, including after audience removal. Leaving the pilot or deleting the collaboration cascades to the outcome.

A jointly confirmed outcome changes the suggested next action and its editable project draft. The private description is excluded from project drafts and external inference. This records the pair's attestation and reuse permission. Each participant can independently report that they reused the outcome in a follow-up action. The UI distinguishes a single report from two reports. These are attestations, and the release does not link them to a separate project or collaboration record. Cross-team reuse and third-party sharing are outside this release.

Apply `20261201_hpoe_reusable_outcomes.sql` after the collaboration migration. The Home flag `HPOEReusableOutcomes` defaults to off. After database authorization checks and a designated-account browser smoke test, enable the flag in the site shell for the existing audience. Keep research off. To pause, remove the flag and redeploy. Preserve stored records during a pause. The matching rollback removes the new functions and outcome table and deletes its records, so use it only after agreeing how to handle those records.

After both reuse reports, the next-step suggestion changes from trying the outcome to documenting what made it useful or recording a practice exercise. Missing reports and one-sided reports leave the trial suggestion in place. This is a reversible planning rule evaluated against fixed test cases, with no cross-account learning or automatic promotions. Its usefulness to real collaborators remains to be evaluated separately.

Run `node scripts/benchmark-hpoe-compose.js` for synthetic coverage and latency results. Supply a path to a previous planner module as an optional argument to compare versions. The bounded solver runs locally, keeps the four-person limit and uses the existing permission-filtered inputs. It searches only when the greedy plan leaves gaps and the coverage upper bound permits improvement. Coverage measures explicitly listed gaps filled. It does not measure commitment, collaboration success or human development.

## Cross-collaboration reuse experiment

`HPOEOutcomeTransfer` is off by default. A participant in both an original and a later accepted collaboration can propose sharing a jointly confirmed outcome with that specific follow-on collaboration. The other original participant must authorize the transfer. The target sees the outcome only after both approvals and does not receive source participant identities. The target participants independently report reuse after confirming their action. Permission expires after 30 days, and withdrawal of the outcome or either collaboration removes the scoped grant. The transferred description stays in the private panel, outside project drafts and model calls.

Apply `20261202_hpoe_outcome_transfer.sql` after the reusable-outcomes migration only for a reviewed deployment. Run designated-account tests across the source and target pairs before enabling the flag. Turning the flag off hides the panel while preserving records. The matching rollback removes grants and their reuse reports, so coordinate data handling before running it. Research remains off.

### Planner-driven follow-on release

The gated planner uses the signed-in member's listed skills and the existing authorized candidate RPC. It suggests a complementary pair for a different supported objective. The member chooses whether to send the invitation. The server rechecks the source outcome and exact proposal, excludes the original partner, and atomically creates a distinct invitation and a pending grant. The invitee receives the selected objective. The target can read the source outcome only after accepting and after the other source collaborator approves that exact grant.

For an accepted target, the adapter uses the private transfer RPC and passes the planner only an authorized reference, its kind, exact objective scope and expiry. The description, source identities and source collaboration ID do not enter planner input, drafts or external inference. Reuse permission is distinct from verified availability. The invited collaboration can continue if the source outcome is withdrawn.

Before production activation, confirm the two prerequisite migrations on the Innovation Engine project and apply `20261202_hpoe_outcome_transfer.sql` and then `20261203_hpoe_follow_on_invitation.sql` where absent. Verify transfer table RLS, lack of direct client writes or reads, and no anonymous RPC execution. Use three designated synthetic accounts: A and B share the source, A and C form the follow-on. Confirm the existing A–C connection and independent opt-in before starting. Verify objective-only invitation, no source disclosure before acceptance or before B approves, independent target reuse, withdrawal and refresh. An unrelated synthetic account or the disposable database suite should verify unrelated-account denial. Leave the feature flag off until signed-in validation passes. The browser can set `window.HPOEOutcomeTransfer = true` for the test tab only; the fourth account need not join the production pilot. Keep research off and exclude synthetic test activity from developmental evidence.

To pause rollout, remove the flag from the app shell. If database rollback is necessary, roll back the follow-on invitation migration first. It removes the new RPC and preserves existing grants and collaborations. The earlier transfer rollback deletes transfer grants and reuse reports; coordinate data handling before using it.

## Structured discovery experiment

The optional Home planner in **Collaboration settings** accepts an idea, explicitly listed capabilities and resources to check. It uses only the current authorized connection RPC and the member's listed skills. The idea and requirements stay in the tab and the preview does not send invitations or create records. **Plan a new idea** is gated by `HPOEStructuredDiscovery`, collaboration opt-in and the existing audience.

The local composer also accepts a structured aspiration with requested outputs and explicitly shared `developmentSteps`. Each step has an objective ID, action, required resource kinds, required capabilities and one proposed output. The planner can consider up to four requested outputs, 24 scoped steps and four actions in a proposed chain. It abstains on an objective above the output limit. It uses only current, in-scope verified resource availability and reuse-authorized outcomes. Time and cost ceilings require estimates. Participant limits and explicit unavailability constrain composition. New outputs remain proposed, and neither authorization nor a feasible plan establishes commitment or availability of a future output.

The Home form currently uses capability composition and resource checklists. The step graph requires a trusted structured input adapter and has no production source for proposed actions or verified real-world constraints. The synthetic comparison exercises five domains in two input orders. It checks requested-output reachability and abstention. It does not evaluate participant outcomes or change Claude's strategy-evaluation work. Keep the new flag off pending the existing production validation and a separate release decision.

### Shared discovery inputs

The operational migration `20261204_hpoe_discovery_inputs.sql` adds one explicitly shared, expiring plan per accepted collaboration. The author publishes a bounded structured plan. The other participant may approve that exact revision or withdraw it. Edits invalidate approval, and either member can withdraw. Audience removal and expiry hide the plan contents. Only revision metadata remains visible to the pair for targeted withdrawal. The plan cascades when the collaboration or its author opts out.

A plan can label a previously granted asset or documented capability as an input. The lookup rechecks the active incoming grant for the exact collaboration and yields only its alias, kind, opaque transfer reference and expiry. The snapshot includes listed skills of the current pair under the existing visibility and connection checks. A capability outcome is evidence the pair may consult. It does not certify that any particular person possesses or offers that capability. Its private source description and participant identities are excluded. A matching grant is permission to consider reuse. Treat availability as the pair's current attestation after approval. Proposed outputs never establish that a resource exists. This is separate from learning consent or research.

Apply the migration only in a reviewed rollout after the transfer and follow-on migrations. The matching rollback removes scoped discovery plans. Keep the operational feature flag off until designated-account validation.

**Status (2026-12-09).** The migration was applied to production on 2026-12-08, after the transfer and follow-on migrations. A stability audit wrongly reported that the shared-plan panel was failing for pilot members; in fact `HPOESharedDiscovery` is unset, so no client calls these functions. The owner chose to keep it applied rather than roll it back. Production state: `hpoe_discovery_input` has row-level security on, no grants to `anon` or `authenticated`, and 0 rows; `hpoe_change_discovery_input` and `hpoe_get_discovery_input` are executable by `authenticated` only; the two validators by neither; all four function bodies match the repository after collapsing whitespace. The feature flag stays off until designated-account validation, as above.

The gated Home panel uses `HPOESharedDiscovery`. It recomputes a single open plan after a plan change, on a local profile event or when the tab regains focus. Reads on repeated events are throttled. Other participants’ changes are checked on the next foreground refresh. There are no background jobs, invitations or external model calls. The planner reports a possible sequence, missing prerequisites and an achievable first action. Both members must approve any availability assertions before those assertions can satisfy a prerequisite.

## Open release (2026-12-10)

**Owner decision (2026-12-10):** HPOE opens beyond the 3-account pilot to every member with an account. Members still opt in themselves under **You → Your work → Collaboration settings**, and can invite only accepted connections who have also opted in.

**Release policy,** approved by the owner for the wider audience. These are the current rules:
- **Retention:** records are kept until either participant removes the collaboration, or leaves HPOE, which deletes their records.
- **Declines:** a decline suppresses repeat suggestions for that pair.
- **Abuse:** the owner removes anyone misusing HPOE from the audience.
- **AI limits:** Gemini stays at 4 requests per person and 20 per day in total.
- **Research:** stays off.

**Migration `20261210b_hpoe_open_audience.sql`:**
- Adds `hpoe_audience.added_by` (`operator` or `open_release`) and keeps the pilot rows as `operator`.
- Adds every account that has a community profile.
- Adds a trigger so a new or newly claimed profile joins the audience automatically.

The backfill runs only on the first application, and the trigger fires only when a profile first gets an account. So `DELETE FROM public.hpoe_audience WHERE user_id = '<uuid>'` removes someone for good. The rollback removes only `open_release` rows, the trigger and the column. Removed members keep their records and can still withdraw.

**Scope:** the collaboration templates are unchanged (garden, workshop, resource guide). Reusable outcomes stay on. Outcome transfer, structured discovery and shared discovery stay off.
