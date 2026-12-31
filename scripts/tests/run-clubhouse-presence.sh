# Clubhouse presence registry (20261215_clubhouse_presence_registry.sql).
# Sourced only by run-db-tests.sh inside its disposable cluster, from the
# repository root, with psql, pg_dump and pg_restore on PATH. Synthetic
# members only. The scheduled cleanup job (20261215b) needs pg_cron and is
# exercised against a local Supabase stack by
# .github/workflows/clubhouse-presence-integration.yml.
set -euo pipefail
[[ "${BASH_SOURCE[0]}" != "$0" ]] || { echo 'Use run-db-tests.sh'; exit 1; }
[[ "$PORT" =~ ^[0-9]+$ && -f "$WORK/data/postmaster.pid" ]]

echo 'Clubhouse presence registry (20261215)'
CP_M="$ROOT/supabase/sql/migrations/20261215_clubhouse_presence_registry.sql"
CP_R="$ROOT/supabase/sql/rollback/20261215_clubhouse_presence_registry_rollback.sql"
CP_FIX="$ROOT/scripts/tests/fixtures/clubhouse-presence-bootstrap.sql"
cp_fail() { echo "   FAIL: $*"; exit 1; }
cp_fresh() {
  "${PSQL[@]}" -d postgres -c "DROP DATABASE IF EXISTS $1" >/dev/null 2>&1
  "${PSQL[@]}" -d postgres -c "CREATE DATABASE $1" >/dev/null
  "${PSQL[@]}" -d "$1" -f "$CP_FIX" >/dev/null
}
# Everything a member or visitor could reach, except the objects this
# migration adds: relations, functions (bodies and grants), policies,
# publications, schema and default privileges.
cp_catalog() {
  "${PSQL[@]}" -d "$1" -At <<'SQL'
SELECT md5(string_agg(x, E'\n' ORDER BY x)) FROM (
  SELECT 'rel ' || c.oid::regclass || ' ' || c.relkind::text || c.relpersistence::text || ' ' || coalesce(c.relacl::text, '') || ' ' || c.relrowsecurity
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast') AND c.relname NOT LIKE 'clubhouse_presence%'
  UNION ALL
  SELECT 'fn ' || p.oid::regprocedure || ' ' || md5(p.prosrc) || ' ' || coalesce(p.proacl::text, '') || ' ' || p.prosecdef || ' ' || coalesce(p.proconfig::text, '')
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND p.proname NOT LIKE 'clubhouse_presence%'
  UNION ALL SELECT 'pol ' || polrelid::regclass || ' ' || polname || ' ' || pg_get_expr(polqual, polrelid) FROM pg_policy
  UNION ALL SELECT 'pub ' || p.pubname || ' ' || pr.prrelid::regclass FROM pg_publication p LEFT JOIN pg_publication_rel pr ON pr.prpubid = p.oid
  UNION ALL SELECT 'nsp ' || nspname || ' ' || coalesce(nspacl::text, '') FROM pg_namespace
  UNION ALL SELECT 'def ' || defaclrole::regrole || ' ' || defaclnamespace || ' ' || defaclobjtype::text || ' ' || defaclacl::text FROM pg_default_acl
) s(x);
SQL
}
cp_added() { "${PSQL[@]}" -d "$1" -At -c "SELECT (SELECT count(*) FROM pg_class WHERE relname LIKE 'clubhouse_presence%') + (SELECT count(*) FROM pg_proc WHERE proname LIKE 'clubhouse_presence%')"; }

cp_fresh ie_presence
# The fixture's helper is production's, byte for byte (md5 read from the
# deployed function on 14 Dec 2026).
helper="$("${PSQL[@]}" -d ie_presence -At -c "SELECT md5(pg_get_functiondef('private.current_active_community_id()'::regprocedure))")"
[ "$helper" = "aba6fb8c4befb1e5c36b772f3e210cbd" ] || cp_fail "fixture helper is not production's ($helper)"
before="$(cp_catalog ie_presence)"
# Fails before the migration (proves the suite tests something).
if "${PSQL[@]}" -d ie_presence -f "$ROOT/scripts/tests/clubhouse-presence-db.sql" >/dev/null 2>&1; then cp_fail "suite passed without the migration"; fi
cp_fresh ie_presence
# The operator pre-check passes on the production-shaped fixture (pg_cron is
# absent from plain PostgreSQL, so row 10 is the only expected false).
DIAG="$ROOT/supabase/sql/diagnostics"; OPS="$ROOT/supabase/sql/ops"
pre="$("${PSQL[@]}" -d ie_presence -At -F '|' -f "$DIAG/clubhouse_presence_precheck.sql")"
[ "$(echo "$pre" | grep -c '|t|')" = "9" ] && echo "$pre" | grep -q '^pg_cron available.*|f|' || { echo "$pre"; cp_fail "pre-check did not pass on the fixture"; }
"${PSQL[@]}" -d ie_presence -f "$CP_M" >/dev/null 2>&1 || cp_fail "migration did not apply"
post="$("${PSQL[@]}" -d ie_presence -At -F '|' -f "$DIAG/clubhouse_presence_precheck.sql")"
echo "$post" | grep -q '^no clubhouse presence objects exist yet|f|' || cp_fail "pre-check did not notice an applied migration"
ver="$("${PSQL[@]}" -d ie_presence -At -F '|' -f "$DIAG/clubhouse_presence_verify.sql")"
[ "$(echo "$ver" | grep -c '|t|')" = "8" ] && echo "$ver" | grep -q '^cleanup job scheduled and active (20261215b)|f|pg_cron not installed' || { echo "$ver"; cp_fail "verification did not pass after the migration"; }
"${PSQL[@]}" -d ie_presence -f "$OPS/clubhouse_presence_pause.sql" >/dev/null || cp_fail "pause script"
[ "$("${PSQL[@]}" -d ie_presence -At -c 'SELECT enabled FROM private.clubhouse_presence_switch')" = "f" ] || cp_fail "pause did not pause"
"${PSQL[@]}" -d ie_presence -At -F '|' -f "$DIAG/clubhouse_presence_monitor.sql" | grep -q '^switch|PAUSED' || cp_fail "monitor did not report the pause"
"${PSQL[@]}" -d ie_presence -f "$OPS/clubhouse_presence_resume.sql" >/dev/null || cp_fail "resume script"
mon="$("${PSQL[@]}" -d ie_presence -At -F '|' -f "$DIAG/clubhouse_presence_monitor.sql")"
[ "$(echo "$mon" | wc -l)" = "8" ] && echo "$mon" | grep -q '^switch|enabled' || { echo "$mon"; cp_fail "monitor"; }
"${PSQL[@]}" -d ie_presence -f "$CP_M" >/dev/null 2>&1 || cp_fail "migration did not re-apply"
[ "$(cp_catalog ie_presence)" = "$before" ] || cp_fail "migration changed an existing object, grant, policy or publication"
[ "$(cp_added ie_presence)" = "11" ] || cp_fail "expected 2 tables, 2 keys, 2 indexes and 5 functions; got $(cp_added ie_presence) objects"
out="$("${PSQL[@]}" -d ie_presence -f "$ROOT/scripts/tests/clubhouse-presence-db.sql" 2>&1)" || { echo "$out" | grep -E 'FAIL|ERROR' | head -5; cp_fail "presence suite"; }
echo "$out" | grep -o 'response bytes, [^:]*: [0-9]*' | sed 's/^/   /'

# Parallel first syncs from one member never exceed five tabs.
cp_fresh ie_presence_race
"${PSQL[@]}" -d ie_presence_race -f "$CP_M" >/dev/null
pids=()
for i in 1 2 3 4 5 6 7 8 9 10; do
  "${PSQL[@]}" -d ie_presence_race -At -c "SELECT set_config('request.jwt.claims', '{\"sub\":\"10000000-0000-4000-8000-000000000001\",\"session_id\":\"10000000-0000-4000-8000-000000000001\"}', false), set_config('role', 'authenticated', false)" \
    -c "SELECT public.clubhouse_presence_sync('5e000000-0000-4000-8000-0000000000$(printf %02d "$i")', 'lobby')" >/dev/null &
  pids+=("$!")
done
for p in "${pids[@]}"; do wait "$p"; done
[ "$("${PSQL[@]}" -d ie_presence_race -At -c "SELECT count(*) FROM private.clubhouse_presence")" = "5" ] || cp_fail "parallel first syncs exceeded the five-tab cap"

# Backups: logical dumps include unlogged table data unless excluded. The
# documented commands exclude it; a dump made without them restores only
# rows that are expired by then and therefore never listed.
"${PSQL[@]}" -d ie_presence_race -c "SELECT 1" >/dev/null
local_pg=(-h 127.0.0.1 -p "$PORT" -U postgres)
pg_dump "${local_pg[@]}" -f "$WORK/presence-default.sql" ie_presence_race
grep -q '^5e000000-0000-4000-8000-0000000000' "$WORK/presence-default.sql" || cp_fail "expected a plain pg_dump to include unlogged rows (exclusion would be untested)"
pg_dump "${local_pg[@]}" --exclude-table-data=private.clubhouse_presence -f "$WORK/presence-excluded.sql" ie_presence_race
pg_dump "${local_pg[@]}" --no-unlogged-table-data -f "$WORK/presence-unlogged.sql" ie_presence_race
for f in presence-excluded presence-unlogged; do
  ! grep -q '^5e000000-0000-4000-8000-' "$WORK/$f.sql" || cp_fail "$f dump contains presence rows"
  grep -q 'CREATE UNLOGGED TABLE private.clubhouse_presence' "$WORK/$f.sql" || cp_fail "$f dump lost the table definition"
done
pg_dump "${local_pg[@]}" -Fc -f "$WORK/presence.dump" ie_presence_race
"${PSQL[@]}" -d ie_presence_race -c "UPDATE private.clubhouse_presence SET expires_at = now() - interval '1 second'" >/dev/null
"${PSQL[@]}" -d postgres -c "CREATE DATABASE ie_presence_restore" >/dev/null
pg_restore "${local_pg[@]}" --exit-on-error -d ie_presence_restore "$WORK/presence.dump"
"${PSQL[@]}" -d ie_presence_restore -c "UPDATE private.clubhouse_presence SET expires_at = now() - interval '1 second'" >/dev/null
restored="$("${PSQL[@]}" -d ie_presence_restore -At -c "SELECT set_config('request.jwt.claims', '{\"sub\":\"10000000-0000-4000-8000-000000000002\",\"session_id\":\"10000000-0000-4000-8000-000000000002\"}', false), set_config('role', 'authenticated', false)" \
  -c "SELECT public.clubhouse_presence_sync('5e000000-0000-4000-8000-0000000000ff', 'lobby')::text")"
case "$restored" in *Ada*) cp_fail "a restored, expired row was listed" ;; esac

# Rollback removes everything and restores the catalog exactly; reapply works.
cp_fresh ie_presence_rb
"${PSQL[@]}" -d ie_presence_rb -f "$CP_M" >/dev/null 2>&1 || cp_fail "migration did not apply"
"${PSQL[@]}" -d ie_presence_rb -c "INSERT INTO private.clubhouse_presence (session_id, community_id, room, expires_at) VALUES (gen_random_uuid(), 'c0000000-0000-4000-8000-000000000001', 'lobby', now() + interval '90 seconds')" >/dev/null
"${PSQL[@]}" -d ie_presence_rb -f "$CP_R" >/dev/null 2>&1 || cp_fail "rollback did not apply"
"${PSQL[@]}" -d ie_presence_rb -f "$CP_R" >/dev/null 2>&1 || cp_fail "rollback did not re-apply"
[ "$(cp_added ie_presence_rb)" = "0" ] || cp_fail "rollback left objects"
[ "$(cp_catalog ie_presence_rb)" = "$before" ] || cp_fail "rollback changed the catalog"
"${PSQL[@]}" -d ie_presence_rb -f "$CP_M" >/dev/null 2>&1 || cp_fail "migration did not apply after rollback"
echo "   ok (fails before; production helper; catalog unchanged; unlogged, no names or history, no publication; members only, invisible see nothing; hidden, incomplete, blank and disabled refused; no impersonation by session id; one request with unchanged tags; names only in the caller's room, counts elsewhere; writes skipped inside 30 s; 90 s lease; one member once across tabs, in the room entered last; 5-tab cap also in parallel; 50-tab capacity, refused see nothing; expiry without the cleanup job; cleanup function; disabled, hidden, renamed and deleted members; sign-out and account switching; live Auth session required (ended, foreign, expired); operator pause and resume; pre-check, verification, pause, resume and monitor scripts; dump exclusion and expired restore; rollback exact and reapply)"
