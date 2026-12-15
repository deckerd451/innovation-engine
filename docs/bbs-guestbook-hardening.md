# BBS history: the smallest safe server-side hardening (proposal, not applied)

Context: the Clubhouse Guestbook (charlestonhacks.github.io #590) reads and signs the BBS's
general board. It shows history only to active members and only the general board, but that is
a client-side choice. This note records the review of the outstanding BBS drafts and the
smallest server-side change that would make the server enforce the same rule.
**Nothing here has been applied, and historical access has not been changed.** That needs
separate approval.

## What the server allows today (production, read-only check, 15 Dec 2026)

| | Today |
|---|---|
| Read `bbs_messages` | `bbs_messages_member_read`: `TO authenticated USING (true)`. **Any signed-in account, including one with no member profile or a disabled one,** can read all history, including project and direct-message channel messages (0 exist today) |
| Visitors | table SELECT grant, but no anon policy, so nothing is returned |
| Post | `bbs_messages_active_member_insert`: you, your active (not disabled) community name, 1-500 characters; column INSERT only on `text, user_id, username` (no channel choice) |
| Delete | `bbs_messages_admin_delete`: `private.is_admin()` |
| Accounts | 8 auth accounts without a profile, 0 disabled, 24 active profiles, **15 of which are incomplete** (onboarding or profile not completed) |

## The drafts

- **#545 (Phase 1C) / first half of #548:** narrow the read policy to the general board and an active profile:
  `ALTER POLICY bbs_messages_member_read ... USING (channel_id IS NULL AND (SELECT private.current_active_community_id()) IS NOT NULL)`,
  behind a strict guard (expected policies, grants, helpers, no channel messages).
- **#548 (second half):** two RESTRICTIVE policies requiring completed onboarding, a completed profile and a non-blank name for reads *and* posts. **Today that would lock 15 of 24 active members out of the BBS and the Guestbook** until #547 (enrollment and same-session completion repair) brings them through. Its rollback script closes reads entirely (`USING (false)`) rather than restoring today's behaviour.
- **#546:** an emergency write pause (statement trigger) and resume, and a useful operator tool, independent of read access.
- **#547:** client-side enrollment repair, the prerequisite for any completion requirement.

## Smallest safe step

Apply **only the read-policy narrowing** (the #545 change, with #548's guard), and nothing else:

```sql
ALTER POLICY bbs_messages_member_read ON public.bbs_messages
  USING (channel_id IS NULL AND (SELECT private.current_active_community_id()) IS NOT NULL);
-- rollback (restores today exactly):
ALTER POLICY bbs_messages_member_read ON public.bbs_messages USING (true);
```

- **Who changes:** the 8 accounts without a profile (and any future disabled account) stop reading history through the API. All 24 active members keep reading and posting, on the BBS page and in the Guestbook. Visitors are unchanged.
- **What it closes:** the open read for accounts without an active profile, and reads of project and direct-message channel messages through this general policy (none exist yet).
- **Unchanged:** posting, moderation, grants, the BBS page (it reads the general board), and the Guestbook (it already reads only what this policy would allow).
- **Not included:** completion requirements (#548, after #547), a server-side post rate limit, and fixes to `bbs_channels` / `bbs_online` / `bbs_presence`. Those are separate steps.

## Evidence

`scripts/tests/clubhouse-guestbook/integration.mjs` rehearses this step on a throwaway local stack
loaded with production's `bbs_messages` policies, privileges and helpers. It applies the change,
shows that accounts with no profile and disabled accounts read nothing, that nobody reads channel
messages through it, and that visitors are unchanged, while the Guestbook still reads and posts
for active members. It then applies the rollback and shows today's behaviour is back. It never
touches a project.
