# HPOE consented experience data contract

**Status: AGREED v1 SCOPE (rows 1–3), with rows 4–5 DEFERRED and row 6 TARGET-ONLY.** Agreed with the schema owner (Work) in PR #412 ([answers to the eight questions](https://github.com/deckerd451/innovation-engine/pull/412#issuecomment-7243801765), [minimal-v1 decisions](https://github.com/deckerd451/innovation-engine/pull/412#issuecomment-7243892146)).

**Work's dormant database foundation for rows 1–3 merged in [#421](https://github.com/deckerd451/innovation-engine/pull/421).** It supports owner-only consent reads and withdrawal, nullable provenance fields, and database-owned first-transition timestamps. There is no enrolment, assignment, automatic strategy provenance or export in that foundation. The consumer adapter (`scripts/hpoe-learning/consented-adapter.js`) follows this contract and is tested on fixtures only. Research, exports, enrolment and evaluation arms all remain off.

## Principles

1. **Separate, explicit learning consent.** Opting in to collaboration (`hpoe_opt_in`) is not consent to learning. Learning consent is actor-owned, scoped, versioned and expiring, and it cascades from collaboration opt-out. No backdated consent, and no existing record is enrolled automatically.
2. **Pair consent.** A collaboration describes two people, so its episode exists only if both hold valid consent granted before the collaboration was created and still valid at the snapshot.
3. **Target-only follow-ons.** A follow-on episode carries only a coarse *authorized prior-outcome* indicator. It has no source IDs, labels, source episode facts or identity-linked joins. Source-pair consent alone does not make a converged target safely linkable to its sources.
4. **No content.** No descriptions, names, profile IDs, messages, free text or nested unknown content. The adapter rejects any such key at any depth.
5. **Strict pseudonyms, produced in the database.** These are operator-only, study-scoped, purpose-separated HMACs with a managed key (Vault). Neither the key nor raw UUIDs ever reach the adapter. A second HMAC in the adapter is allowed only with a separately managed study key.
6. **Server-assigned provenance.** `strategy_version` and `planner_version` are assigned by the server from an allowlisted immutable configuration or registered protocol at issuance. Client claims are never trusted, and nothing is inferred from a Pages deployment. When provenance cannot be established, the columns stay null.
7. **One snapshot time** per extract, distinct from consent and transition times. Designated synthetic accounts are excluded from real cohorts by the producer, and the adapter rejects them defensively.
8. **Release thresholds.** Ten per arm or cell is a minimum for releasing aggregates, not evidence of power. Small cells and complementary disclosures are suppressed. If counts cannot be released safely, there is no real pilot report.
9. **Proxies are named as proxies.** A direct developmental instrument is out of scope for this first study and needs separate review.

## Row decisions

| # | Item | Decision |
| --- | --- | --- |
| 1 | Separate scoped, versioned, expiring learning consent with cascade | **Agreed.** No activation or enrolment UI in the initial migration. |
| 2 | Nullable `strategy_version`, `planner_version` on collaborations | **Agreed.** Server-derived at issuance; null when provenance cannot be established. |
| 3 | Nullable, DB-owned first-transition UTC timestamps on collaboration, outcome and scoped transfer | **Agreed.** No backfill. A trigger preserves an existing timestamp on retry and does not create one for an unchanged flag. The foundation records the first transition per database row and preserves existing timestamps. A future producer must establish any proposal-revision boundary before exporting timed metrics. Legacy nulls are excluded from timed endpoints. |
| 4 | Withdrawal and assignment accounting | **Deferred.** The earlier row-ledger proposal is withdrawn: a no-person ledger with a nullable collaboration FK cannot count a revocation that happens before a proposal exists. Agreed semantics to implement later:<ul><li>the denominator is consented pre-composition assignments, including those with no proposal</li><li>expired, revoked or deleted consent counts as unavailable</li><li>each assignment is counted once</li><li>short-lived private linkage is kept only while active; on revocation, a coarse per-protocol and per-arm aggregate is atomically incremented and all person and collaboration linkage is erased</li><li>no granular withdrawal rows or timestamps are released</li></ul>Expiry, opt-out, account deletion and study-close semantics must be defined before that schema merges. No evaluation arms in the initial slice. |
| 5 | Operator-only pseudonymized snapshot RPC | **Approved in design, implementation deferred** until the study-scoped Vault key lifecycle and the pseudonym contract are verified. No exports open on initial merge. |
| 6 | Follow-on source facts | **Changed to target-only:** a coarse authorized prior-outcome indicator only. |

Also agreed: there will be no per-proposal step or output counters in the initial migration. Any future counts need a consented, server-validated request with a versioned task definition, bounded buckets and separate review. Operational discovery storage does not populate these fields or enrol members.

## Pseudonym format (proposed for confirmation)

`hpv1_<purpose>_<64 lowercase hex>`, where `<purpose>` is `person` or `collab`. The version prefix allows key rotation or a format change without silent mixing. The adapter rejects any other format in real mode, as well as UUIDs in any notation.

## Snapshot shape (consumer contract, target-only)

```json
{
  "snapshotAt": "ISO (one per extract)",
  "rows": [{
    "collaborationRef": "hpv1_collab_…", "createdAt": "ISO", "acceptedAt": "ISO|null", "recipe": "garden|workshop|resource-guide",
    "phase": "invited|accepted|started|declined",
    "initiatorRef": "hpv1_person_…", "inviteeRef": "hpv1_person_…",
    "initiatorConfirmed": true, "inviteeConfirmed": true,
    "strategyVersion": "name@hash|null", "plannerVersion": "hash|null",
    "outcome": null | { "kind": "asset|capability", "confirmed": true, "proposerIsInitiator": true, "confirmedAt": "ISO|null",
                        "initiatorReportedReuse": true, "inviteeReportedReuse": false,
                        "initiatorReuseAt": "ISO|null", "inviteeReuseAt": "ISO|null" },
    "authorizedPredecessor": false,
    "consent": { "initiator": { "version": "v1", "grantedAt": "ISO", "expiresAt": "ISO" },
                 "invitee":   { "version": "v1", "grantedAt": "ISO", "expiresAt": "ISO" } }
  }]
}
```

`evaluationArm` and assignment aggregates are absent until row 4 is implemented.

## Mapping to learning episodes

| Episode field | Source |
| --- | --- |
| `domain` | `recipe` (garden → community-garden, workshop → coding-workshop, resource-guide → resource-guide) |
| `strategyVersion` | `strategyVersion`, else `unattributed@legacy` (excluded from strategy comparisons) |
| `stages.accepted` | `phase ∈ {accepted, started}` |
| `stages.jointActionConfirmed` | both confirmed and `phase = started` |
| `stages.outcomeConfirmed` | `outcome.confirmed` (confirmed by the non-proposer, so independent of the proposer) |
| participant `developmentalOutcome` | outcome confirmed **and** that participant reported reuse |
| participant `confirmation` | `independent` only when both participants reported reuse; `self` when only that participant did |
| `features.authorizedPredecessor` | `authorizedPredecessor` |
| `features.jointReuseWithin30Days` | both reuse reports with observed reuse times within 30 days of `acceptedAt`; omitted when any time is missing or outside the snapshot chronology |

## Endpoints: what these records can and cannot show

- **Primary proxy:** jointly reported reuse of an independently confirmed outcome within 30 days of acceptance. It is **not** a direct measure of skill, confidence, opportunity or wellbeing.
- **Secondary:** independent outcome confirmation; reuse within a target that has an authorized predecessor.
- **Excluded from decisions:** invitations, acceptances, sessions, clicks, proposal counts.

## Open items for Work

1. **Pseudonym format.** Confirm `hpv1_<purpose>_<64 hex>` or name the producer's format.
2. **Proxy safeguard.** The #418 adversarial suite showed that pairing previously connected members inflates the joint-reuse proxy. Can the snapshot carry a coarse boolean `previouslyConnected` (an accepted connection existed before the proposal) without exposing the connection itself? If not, the protocol needs another way to apply its proxy safeguard.
3. The release and privacy owner's review of consent language, purpose, retention and revocation must happen before activation.
