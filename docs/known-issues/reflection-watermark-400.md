# Known issue: recurring 400 on `community.reflection_last_visited_at`

Status: open; owner decision needed. Recorded 2026-11-30. No code or schema has been changed.

## Summary

Every signed-in page load makes one request that fails with **HTTP 400**:

```
GET /rest/v1/community?select=reflection_last_visited_at&id=eq.<own profile id>
```

The column doesn't exist in production. Migration `supabase/sql/migrations/20260818_reflection_watermark.sql` adds `community.reflection_last_visited_at` and `reflection_previous_visited_at`, but it has never been applied, and it has no rollback file.

## Evidence (read-only, 2026-11-30)

- **Production:** `public.community` has no column named `reflection_*`.
- **Request logs, last ~3 hours:** this request returned 400 six times, once per page load of the one active signed-in account. The referrer is `deckerd451.github.io`.
- **Caller:** `assets/js/start-daily-digest.js`, the "reflection watermark" (around line 1585). It reads the column, then would write it.

## Impact

- **Members:** nothing visible breaks. The client catches the error, sets `_reflectionWatermarkSchemaUnavailable`, and skips the write for the rest of the page load. The Next steps panel and the Daily Brief render normally.
- **Cost:** one failed request and one console warning per page load, plus noise in the error logs.
- **Data:** nothing is recorded. The planned "since you were here" comparison has no data.

## Options (owner decision; nothing has been changed)

1. **Apply the migration.**
   - It needs a project guard, preconditions and a rollback file to meet the current migration rules, then the usual separate review and approval.
   - It adds two member-writable timestamps to `community`. Check them against the column-privilege plan in `docs/SECURITY_MEMBER_EMAIL_PRIVACY.md`.
2. **Remove the client read and write.**
   - A small client-only PR; the migration file would be deleted.
   - Removes the failed request, with no schema change.
3. **Leave it as is.** Harmless, but noisy.

Found during the #427–431 visibility investigation. Kept separate from the Home visibility change, which makes no schema change.
