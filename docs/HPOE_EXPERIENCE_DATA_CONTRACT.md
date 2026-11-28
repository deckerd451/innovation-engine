# HPOE consented experience data contract

**Status: PROPOSED. Not agreed, not implemented in the database.** This document proposes how existing collaboration records could become de-identified learning episodes for the offline loop (#407). No migration, RPC or interface change may be written from it until Work (cross-collaboration owner) records agreement or changes in PR #412. The adapter in `scripts/hpoe-learning/consented-adapter.js` implements the consumer side against fixtures only.

## Principles

1. **Separate, explicit learning consent.** Opting in to collaboration (`hpoe_opt_in`) is not consent to learning. Learning consent is its own revocable record, with a scope, a version and an expiry.
2. **Pair consent.** A collaboration describes two people. Its episode is produced only if both have valid learning consent. For a follow-on, the source pair's facts are included only if both source participants also consent; otherwise the follow-on episode records only that an authorized prior outcome existed.
3. **No content.** Descriptions, names, profile IDs, messages and free text never leave the database. The adapter rejects any row containing a `description` key at any depth.
4. **Pseudonymous and ephemeral.** User and collaboration UUIDs are replaced by keyed HMACs (key held by the operator, ideally in Supabase Vault). Real episodes are rebuilt from a fresh consent-filtered snapshot for each analysis and discarded afterwards; only cohort-suppressed aggregates are kept. Withdrawal therefore takes effect at the next snapshot with no stored tombstone of a real person.
5. **Operator-only, read-only.** Extraction runs as an operator function not callable by `anon` or `authenticated`. No paid service, no external inference, no Gemini request.
6. **Proxies are named as proxies.** The current schema does not measure human development directly; see "Endpoints" below.

## Proposed new objects (for agreement, not implementation)

```sql
-- Learning consent: one row per consenting member; delete = withdraw.
CREATE TABLE public.hpoe_learning_consent (
  user_id uuid PRIMARY KEY REFERENCES public.hpoe_opt_in(user_id) ON DELETE CASCADE,
  scope text NOT NULL CHECK (scope = 'aggregate-evaluation'),
  consent_version text NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  CHECK (expires_at > granted_at AND expires_at <= granted_at + interval '365 days')
);
-- RLS on; members may insert/delete only their own row; no direct reads by others.

-- Attribution: which strategy produced a proposal, and the randomized arm.
ALTER TABLE public.hpoe_collaboration
  ADD COLUMN strategy_version text,            -- e.g. compose-baseline@b1b17e39968f
  ADD COLUMN evaluation_arm text CHECK (evaluation_arm IN ('control', 'candidate'));

-- Transition times, so consent can be checked at event time and outcomes timed.
ALTER TABLE public.hpoe_collaboration
  ADD COLUMN accepted_at timestamptz, ADD COLUMN started_at timestamptz, ADD COLUMN jointly_confirmed_at timestamptz;

-- Outcome and reuse times: the primary endpoint is "within 30 days of acceptance".
ALTER TABLE public.hpoe_reusable_outcome
  ADD COLUMN confirmed_at timestamptz, ADD COLUMN initiator_reuse_at timestamptz, ADD COLUMN invitee_reuse_at timestamptz;
ALTER TABLE public.hpoe_outcome_transfer
  ADD COLUMN target_initiator_reuse_at timestamptz, ADD COLUMN target_invitee_reuse_at timestamptz;

-- Assignment ledger. Collaborations cascade-delete on opt-out, so withdrawals
-- would otherwise vanish and could not be counted per arm. The ledger holds
-- no person: arm, recipe and time only; the link is nulled on deletion.
CREATE TABLE public.hpoe_evaluation_assignment (
  request_ref text PRIMARY KEY,                -- keyed HMAC of the suggestion request
  protocol_hash text NOT NULL,
  arm text NOT NULL CHECK (arm IN ('control', 'candidate')),
  recipe text NOT NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  collaboration_id uuid REFERENCES public.hpoe_collaboration(id) ON DELETE SET NULL,
  withdrawn boolean NOT NULL DEFAULT false     -- set when the linked collaboration or a member's consent is removed
);
```

**Randomization happens before composition (from the #412 review).** If arms were assigned after a strategy chose an invitee, a strategy that tends to pick consenting members would change who is analysed. So, during an evaluation, the candidate query used by *both* arms (`hpoe_candidates` or its successor) must be restricted to members holding valid learning consent. The arm is drawn per suggestion request, before composition. Requests where a strategy proposes nobody still count, as non-success.

Operator-only extraction (shape only): `hpoe_learning_snapshot(p_key_id uuid)` returns per-arm ledger totals (`assigned`, `withdrawn`) and the rows below for collaborations whose participants both hold unexpired consent with `granted_at <= created_at`. It returns nothing else.

## Snapshot row shape (consumer contract)

```json
{
  "collaborationRef": "hmac", "createdAt": "ISO", "acceptedAt": "ISO|null", "recipe": "garden|workshop|resource-guide",
  "phase": "invited|accepted|started|declined",
  "initiatorRef": "hmac", "inviteeRef": "hmac",
  "initiatorConfirmed": true, "inviteeConfirmed": true,
  "strategyVersion": "name@hash|null", "evaluationArm": "control|candidate|null",
  "outcome": null | { "kind": "asset|capability", "confirmed": true, "proposerIsInitiator": true, "confirmedAt": "ISO",
                      "initiatorReportedReuse": true, "inviteeReportedReuse": false,
                      "initiatorReuseAt": "ISO|null", "inviteeReuseAt": "ISO|null" },
  "previouslyConnected": true,
  "followOnOf": null | { "sourceIncluded": true, "sourceConfirmed": true,
                         "targetInitiatorReuse": false, "targetInviteeReuse": false, "expired": false },
  "consent": { "initiator": { "version": "v1", "grantedAt": "ISO", "expiresAt": "ISO" },
               "invitee":   { "version": "v1", "grantedAt": "ISO", "expiresAt": "ISO" } }
}
```

## Mapping to learning episodes

| Episode field | Source |
| --- | --- |
| `domain` | `recipe` (garden → community-garden, workshop → coding-workshop, resource-guide → resource-guide) |
| `strategyVersion` | `strategyVersion`, else `unattributed@legacy` (excluded from strategy comparisons) |
| `stages.proposed/invited` | always true for a collaboration row |
| `stages.accepted` | `phase ∈ {accepted, started}` |
| `stages.jointActionConfirmed` | `initiatorConfirmed && inviteeConfirmed` |
| `stages.outcomeConfirmed` | `outcome.confirmed` (confirmation is by the non-proposer, so it is independent of the proposer) |
| `stages.reuseReported` | either reuse report |
| participant `developmentalOutcome` | outcome confirmed **and** that participant reported reuse |
| participant `confirmation` | `independent` only when the outcome was confirmed and **both** participants reported reuse (each corroborates the other); `self` when only that participant reported; else `none` |
| `features.followOn` / `features.followOnSourceConfirmed` | `followOnOf` |
| `features.jointReuseWithin30Days` | both reuse times within 30 days of `acceptedAt` (only when timestamps exist) |

The participant `developmentalOutcome` ignores the outcome `kind`, so an asset and a capability count the same.

## Endpoints: what these records can and cannot show

- **Primary proxy endpoint:** jointly reported reuse of an independently confirmed outcome within the collaboration. This is evidence that something the pair produced was used again, by both. It is **not** a direct measure of skill growth, confidence, opportunity or wellbeing.
- **Secondary:** independent outcome confirmation; follow-on reuse in a distinct collaboration (propagation); declines and non-confirmation as burden.
- **Excluded from decisions:** invitations, acceptances, sessions, clicks, proposal counts.
- A direct developmental measure (for example, a consented goal-attainment self-rating at start and after the action, with optional peer attestation) would need a new instrument, its own consent text and ethics review. It is listed as an open question.

## Open questions for Work

1. Do you agree that learning consent is a separate table, rather than a column on `hpoe_opt_in`, and that it cascades from opt-out?
2. Can `strategy_version`, `evaluation_arm` and transition timestamps be added to `hpoe_collaboration` without conflicting with propagation work? Should follow-on invitations (`hpoe_invite_follow_on`) record the propagation strategy version too?
3. Should transfer episodes include source facts only under source-pair consent (proposed), or never?
4. HMAC in the database through Vault (preferred) or in the operator's environment through this adapter?
5. Is the minimum reporting cohort of 10 per cell acceptable for the pilot scale, or should reports wait for larger cells?
6. Who reviews consent wording, and is a direct developmental instrument in scope for the pilot?
7. Can the candidate query be restricted to consenting members during an evaluation, and can the assignment ledger mark withdrawals through a trigger on collaboration deletion and consent deletion?
8. References must already be pseudonymized in the database. The adapter rejects any UUID-shaped reference in any format.
9. Can the snapshot include a boolean `previouslyConnected` (an accepted connection existed before the proposal) without exposing the connection itself? The protocol needs it as a proxy-gaming safeguard.
