# IE recovery qualification · synthetic only

**NO-GO for either owner archive.** [Assignment and scope](https://github.com/deckerd451/innovation-engine/pull/545#issuecomment-7699243274). The single capture window expired. Keep both encrypted copies detached, preserve INCOMPLETE and the original preservation manifest, and retain the seven-day review. No second capture, real access, key handling, recovery or production action. No new services.

## Two commands for the Intel Mac

These commands **only** qualify a synthetic candidate. Run from a reviewed checkout of this draft on FileVault, with both backup devices disconnected, in a trusted local Linux AMD64 Docker context (e.g. existing Colima on Intel). Keep Docker VM disk and swap on encrypted local storage. Require local Unix socket, no remote engine or untrusted Docker context, sufficient physical/VM disk for image unpack and at least 1 GiB for container memory. No linked Supabase project, database password, Docker socket mount or local backup path. First command downloads a public pinned image only. Disconnect networking after the pull.

```bash
docker pull --platform linux/amd64 supabase/postgres@sha256:e884cde9f5594ddb30ebec888bd236d128eaf9c9b48cc864d8fa3d27a6c6c6bc
bash scripts/tests/recovery/run.sh
```

No arguments accepted. Review terminal output locally. Expected **PASS synthetic acceptance only**, followed by NO-GO and nonzero status 3. Missing markers, errors, unexpected success, timeout or a different runtime are failures. The host launcher uses no bind mounts. Only enumerated test code and schema inputs go over stdin. Read-only container root, no network, no published ports, no inherited host DB environment, private tmpfs /lab, no Docker logging, posture enforced by launcher. The lab bypasses the image entrypoint, uses non-root local sockets with private permissions and synthetic roles, disables background worker slots, autovacuum and TCP, and never invokes hosted migrations. Synthetic data only. No decrypted secrets, running Auth server, cron, live keys, external jobs or requests.

Timeout 180 s after fixture unpack, with 10 s kill grace. Ctrl-C to stop. EXIT removes only the created container and its scratch volumes. After interruption check `docker ps -a --filter name=ie-synthetic-`. If necessary inspect the exact ID to verify lab image and absence of host mounts, then remove that ID alone with `docker rm -fv ID`. No volume prune or backup handling.

## Current synthetic qualification

[Review request](https://github.com/deckerd451/innovation-engine/pull/545#issuecomment-7699573251). **NO-GO for a real drill.** The only allowed local operation is running generated fixtures. No live database, archive, real role, key or service input is required or accepted.

### Runtime and ICU

The previous PG17.6 image tag 17.6.1.136 produced 153.121 and is rejected. The replacement tag **17.6.1.054** is pinned by the Linux AMD64 manifest digest above. This is a compatibility lab image, not a production version recommendation. Verify current security patches and provenance separately before any sensitive work.

On Linux x86_64 we verified the public AMD64 manifest, image config and selected blob hashes, and reconstructed the relevant Ubuntu userspace, Nix profile and locale archive from those layers. We ran the lab inside a non-root filesystem jail in a disposable network-disabled Docker carrier using that build's PG 17.6 tools. The IP observer ran in the same network namespace outside the jail. This worked around VFS duplication, which prevented a normal image pull in Cloud. Neither the complete image's Docker lifecycle nor an Intel Mac/Colima engine was tested. No host backup paths were connected.

- Database provider ICU, UTF8, en-US, en_US.UTF-8 for both collate and ctype. **153.120** for catalog and actual on the source and destination fixtures. Named deterministic ICU collation and unique index, validity and Unicode ordering (including canonical variants) matched before and after. This reproduces the §3A catalog value. It cannot attest to source runtime versions or production named indexes.
- If approved later, compare the actual database version with the stored value and inventory user-defined and used ICU collations, locales, deterministic flags, column collations, index keys, expressions and partition dependencies. Include implicit default use. Compare both sides by qualified name and definition, never OID. A mismatch blocks equivalent recovery. A separate migration must analyze changes in sorting, equalities and uniqueness on isolated representative data, resolve collisions, rebuild affected indexes and revalidate FK, partition and query behavior. Never mask discrepancies by refreshing the version.
- [Version manifest](../scripts/tests/recovery/extensions.txt) is enforced for all eleven installed extensions. Compare actual hosted versions, owners, configuration filters and namespaces before claiming source compatibility. All eleven reported preload files exist. Both clusters loaded pg_stat_statements, pgaudit, plpgsql, plpgsql_check, pg_net, auto_explain and plan_filter. pg_cron, pg_tle, pgsodium and supabase_vault are omitted from preload deliberately. Merely installing an extension does not verify external functions or a provider's preload configuration.

### pg_net containment

Initial 17.6.1.136 probe established that installation without preload failed. On the new build pg_net 0.19.5 installed and restored. The lab uses zero worker slots, a nonexistent worker database, no pg_cron, no TCP listeners and no outbound network. Only a private Unix socket serves local PostgreSQL clients. The expected zero-slot server log and absence of running network/cron workers are checked. Keep these settings for testing only.

The lab inserts an inert, committed about:blank queue row directly, never calls an HTTP routine, observes it remain pending for one second with no response and removes it on each side. pg_net has no registered config table. Its extension entry is required, with no net table data or sequence state in the TOC. Definitions of the two transient tables and sequence must be present. Both pgsodium and Vault each register one config table and both data entries are required. The before/after Linux network namespace checks observed only loopback, zero received and sent bytes and empty IPv4/IPv6 TCP/UDP tables. These measurements establish no observed IP transfer in this run. They cannot exclude a failed syscall or prove behavior if workers are enabled. No request replay or job activation is approved.

### Synthetic allowlist and production boundary

35/25/9 are aggregate evidence only. No source role names, SQL or settings were obtained in this work. Never infer a mapping by ordinal or create missing provider roles. [Inventory](../scripts/tests/recovery/inventory.sql) is restricted to the closed synthetic cluster. Never run it on a live server. The following represents **all fixture slots**.

| Fixture slots | Count | Disposition |
|---|---:|---|
| PG17 pg_* built-ins enumerated in SQL | 15 | Match installed engine roles, never create or assign extra access |
| postgres | 1 | Disposable bootstrap only. No mapping of hosted admin to lab superuser |
| anon and authenticated | 2 | NOLOGIN identities for RLS probes only |
| synthetic_api | 1 | NOLOGIN stand-in, one membership and one test timeout |
| fixture_1 through fixture_13 | 13 | Deny login and privileged flags. Thirteen anon memberships, five authenticated memberships, eight timeout settings |
| pgsodium_keyiduser, pgsodium_keyholder, pgsodium_keymaker | 3 | Extension-owned installation only. No key grants to application roles |
| All unmatched principals | 0 allowed | Block including service_role, authenticator, provider admins, replication and integration accounts. Never replay global SQL |

Three built-in and three extension memberships complete the 25. Nine settings are synthetic. The canonical source/target comparison covers grantor and membership options, role attributes, database role settings, schema/object/column/routine/default ACLs, security-definer identity and search-path settings, RLS and FORCE flags, policy expressions and extension owners/config. Eight negative probes detect changed membership option, timeout, definer owner, default ACL, RLS, object grant, BYPASSRLS and renamed principal. Reject any extra principals, missing mappings or unresolved privilege changes.

For a future separate metadata review, require a private, explicitly approved, named mapping for every actual role, all membership edges/options and every setting. Include database and type privileges and provider-reserved dependencies beyond this fixture. Keep credentials, setting values and sensitive definitions out of GitHub. Assign each item a disposition (engine matched, inert mapped identity, provider-only blocked, or excluded dependency). Require an independent security review of effective privileges and default grants before creating any real-input runner. Counts or successful fixture SQL alone never grant approval.

### External keys and service boundaries

| Evidence | What remains blocked |
|---|---|
| pgsodium.key FK restored using one synthetic metadata row | A root key outside SQL may be needed for derived keys and wrapped child keys. No external key hook loaded. Parent references are not proof of decryption |
| vault.secrets table entry preserved, no decryption attempted | Independently establish Vault external key custody, version, association and recovery capability. Never assume a shared key with pgsodium |
| Replacement credentials possible for some services | Reissue only under separate authorization and rebind dependent integrations. Replacement cannot recover previously encrypted user data |
| Auth and Storage schema metadata | OAuth and JWT keys, provider configuration, sessions, object bytes, Edge secrets, webhooks, mail and push, Realtime and job reconciliation all require independent evidence |

No key retrieval, Vault views or secret output. Keep unavailable ciphertext opaque. A limited SQL-only experiment would require separate written acceptance of these exclusions. Decryption and service restoration remain blocked.

### Decision contract

Only accept a synthetic result with all PASS lines, a final JSON object from isolated.sh and status 3. Missing evidence or any other outcome is a failure. The supervisor emits its JSON only after SQL controls and IP checks succeed. A psql error can also exit 3, so never use the code alone. The only implemented decision is NO-GO. Current observed result:

```json
{"decision":"NO-GO","synthetic":{"icu":"153.120","pg_net":"0.19.5","ip_bytes":0,"roles":35,"memberships":25,"settings":9,"history":147},"blocked":["source_equivalence","managed_access","key_continuity","services","intel_mac","capture_drift","owner_approval"]}
```

## Warning investigation and test record

The full custom dump of the real pgsodium extension with one synthetic metadata row and no key bytes returned **0** and emitted the circular foreign-key warning naming key on stderr. pgsodium.key is an extension configuration relation. Its validated key_parent_key_fkey points to itself. Extension installation supplies constraints before configuration data loads. A cycle in table dependencies can exist without a cycle in rows. PostgreSQL can warn even for a full archive. In a separate PG17.12 disposable probe a minimal extension used pg_extension_config_dump on a self-referencing key table with child before parent. Same warning and exit 0, one joined pair after atomic restore. This is a plausible explanation, not proof of the original table identity, row graph or command status.

Only the fixed synthetic fixture expects the exact reviewed stderr, alongside status 0, catalog checks, expected TOC and successful atomic restore. Unexpected stderr fails. No trigger disabling, constraint removal or dependency reordering. The capture script rejected nonempty stderr. Its original exit status was not retained. Missing end-of-capture role, sequence and activity comparisons cannot be reconstructed from the archive or current production state. Treat that gap as irrecoverable unless independent contemporaneous evidence exists. Never retroactively certify this set.

The isolated run returned qualification status 3 by design. Before any data access, the next owner gate is synthetic-only Mac evidence plus independent review of a metadata-only scope. No real operation follows automatically.

- SHA-256, TOC including both config tables, full decode and single-transaction restore passed. Four synthetic Auth users and identity links, three profiles, 147 seven-field history fingerprints including 141 null attributions, RLS policies, ACLs, FK/constraint definitions, valid indexes and sequence state matched before write tests. This uses local Auth/helper doubles and #545's member policy fixture, not a claim about deployed policies.
- Anonymous, disabled, profileless, member and administrator checks passed before and after. Checked moderation, private channel exclusion, attribution and denied Auth access. Invalid identity reference rejected.
- Negative controls rejected omitted identity TOC entry, altered checksum, truncation, extra warning, privilege/policy/row drift and advanced sequence. A deliberate mid-restore collision rolled back earlier DDL. No production data used.

## Separate approval gate

There is **no real archive mode**. Leave copies detached. Do not adapt the synthetic runner by supplying a backup path. Future drill requires explicit approval for read-only access to one identified copy, an independently reviewed offline runner and the following evidence:

1. Verified Mac runtime, locale and extension/preload decisions, managed role mapping, safe pg_net handling, sufficient encrypted scratch including WAL, a trusted manifest digest and timed containment/cleanup. Stage only in a **new** encrypted volume such as /Volumes/IERecoveryDrill with a private 0700 subdirectory. No sharing the backup mount with the database guest or using the second copy. No cloud sync or raw logs.
2. Review all seven preservation hashes, inventory and trusted SQL provenance before execution. Preserve original capture format and compare stored baseline exactly using audited equivalent queries, not blindly executing embedded SQL. Evaluate sequence last_value/is_called against archived state and table ranges before any probes. Separate sequence reconciliation from proof of historical drift. Reject unreviewed warnings, partial restores or privilege differences. Keep the original INCOMPLETE.
3. Vault and pgsodium metadata do not establish root-key continuity. Require provider assurance or a scoped, approved plan for replaceable secrets. New keys cannot decrypt old application ciphertext. Exclude any dependent functionality without evidence. Storage files, signing material, OAuth, Edge secrets, service configuration, sessions and external effects need independent plans. A SQL drill cannot validate full service recovery.
4. Only after those gates should a fresh owner-authorized command be issued for the real drill. Stop on any anomaly, quarantine encrypted scratch, verify guest termination and detach media. Never write back to either preserved copy.

## Independent checks and negative controls

At **2119ef37381866294d964ad76ed29b6b941c0753** GitHub returned 15/15 successful checks including [CI](https://github.com/deckerd451/innovation-engine/actions/runs/49290713521), [JavaScript CodeQL](https://github.com/deckerd451/innovation-engine/actions/runs/49290713525) and [coordination](https://github.com/deckerd451/innovation-engine/actions/runs/49290713535). These results apply to that revision only. Recovery tests here are separate from Actions.

The synthetic collation report matched across both clusters, including the implicit default attribute and explicit named unique index. See [collation inventory](../scripts/tests/recovery/collation-inventory.sql). The access diff matched 35 principals, 25 grants of role membership, 9 settings, 5 default ACL records, 11 extensions, 8 schemas, 50 objects, 20 column ACL records, 256 routine records and 6 policies. This evidence is synthetic only. In temporary fixture copies, requiring 153.121 or changing the inert worker database name independently caused SQL assertion failure without a final decision receipt. The original fixture then passed with the JSON above. The host launcher rejected an attempted real-mode argument before starting Docker.

**Next owner decision:** run only the two synthetic Mac commands above with the copies detached. Then review a separate, redacted catalog-only comparison scope before any actual source dependency or principal inventory. No dashboard visit is necessary for the synthetic test.
