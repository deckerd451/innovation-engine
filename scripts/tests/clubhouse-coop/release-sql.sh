#!/usr/bin/env bash
# Lantern Hour multiplayer: the PRODUCTION RELEASE SQL, exercised in order on a THROWAWAY LOCAL STACK
# (DB_URL must be local). Run after the migration has been rolled back once:
#   verify_rollback -> precheck -> apply -> verify -> pilot add / pilot on (refusals and success)
#   -> monitor -> off -> pilot remove -> rollback -> verify_rollback.
# Fails on any row that doesn't say pass = true. Synthetic accounts only (example.test).
set -euo pipefail
case "$DB_URL" in *127.0.0.1*|*localhost*) ;; *) echo "refusing non-local DB_URL"; exit 1;; esac
P() { psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 "$@"; }
allpass() { local f="$1"; local out; out="$(P -At -F'|' -f "$f")"; echo "$out"; if echo "$out" | awk -F'|' '$2 != "t" {bad=1} END {exit !bad}'; then echo "FAIL: $f has a failing row"; exit 1; fi; }
sub() { sed "s/pilot@example.org/$1/" "$2"; }
D=supabase/sql/diagnostics; O=supabase/sql/ops

echo '## verify_rollback (before)'; allpass $D/clubhouse_coop_verify_rollback.sql
echo '## precheck'; allpass $D/clubhouse_coop_precheck.sql
echo '## apply'; P -f supabase/sql/migrations/20261217_clubhouse_coop.sql >/dev/null
echo '## verify'; allpass $D/clubhouse_coop_verify.sql
echo '## apply away hold (20261222)'; P -f supabase/sql/migrations/20261222_clubhouse_coop_away.sql >/dev/null
echo '## verify away hold'; allpass $D/clubhouse_coop_away_verify.sql
fp="$(P -At -c "SELECT md5(string_agg(p.proname || ':' || md5(p.prosrc), ',' ORDER BY p.proname)) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname IN ('public', 'private') AND p.proname LIKE 'clubhouse_coop%'")"
echo "FINGERPRINT $fp"
[ -n "${GITHUB_STEP_SUMMARY:-}" ] && echo "Lantern Hour multiplayer function fingerprint: \`$fp\`" >> "$GITHUB_STEP_SUMMARY"

echo '## synthetic pilot members'
mk() { # email name hidden
  local uid; uid="$(P -At -c "INSERT INTO auth.users (id, email, aud, role, instance_id) VALUES (gen_random_uuid(), '$1', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000') RETURNING id")"
  P -c "INSERT INTO public.community (user_id, name, onboarding_completed, profile_completed, is_hidden) VALUES ('$uid', '$2', true, true, $3)" >/dev/null
}
mk pilot-one@example.test 'Pilot One' false; mk pilot-two@example.test 'Pilot Two' false; mk pilot-hid@example.test 'Pilot Hidden' true
if sub pilot-hid@example.test $O/clubhouse_coop_pilot_add.sql | P >/dev/null 2>&1; then echo "FAIL: a hidden profile was added"; exit 1; fi; echo 'ok: hidden profile refused'
if sub nobody@example.test $O/clubhouse_coop_pilot_add.sql | P >/dev/null 2>&1; then echo "FAIL: an unknown email was added"; exit 1; fi; echo 'ok: unknown email refused'
sub pilot-one@example.test $O/clubhouse_coop_pilot_add.sql | P >/dev/null
if P -f $O/clubhouse_coop_pilot_on.sql >/dev/null 2>&1; then echo "FAIL: switched on with one pilot member"; exit 1; fi; echo 'ok: pilot on refused with one member'
sub pilot-two@example.test $O/clubhouse_coop_pilot_add.sql | P >/dev/null
sub pilot-two@example.test $O/clubhouse_coop_pilot_add.sql | P >/dev/null   # idempotent
test "$(P -At -c 'SELECT count(*) FROM private.clubhouse_coop_pilot')" = 2
P -f $O/clubhouse_coop_pilot_on.sql >/dev/null
test "$(P -At -c "SELECT enabled::text || pilot_only::text FROM private.clubhouse_coop_switch")" = truetrue; echo 'ok: on, pilot only'
test "$(P -At -c "SELECT enabled::text FROM private.clubhouse_social_switch")" = false; echo 'ok: room talk still paused'
P -At -F'|' -f $D/clubhouse_coop_monitor.sql
P -c "INSERT INTO private.clubhouse_coop_rounds (room, rules, seed, host) SELECT 'lounge', 2, 1, c.id FROM public.community c WHERE c.name = 'Pilot One'" >/dev/null
P -f $O/clubhouse_coop_off.sql >/dev/null
test "$(P -At -c "SELECT enabled::text || pilot_only::text || (SELECT count(*) FROM private.clubhouse_coop_rounds)::text FROM private.clubhouse_coop_switch")" = falsetrue0; echo 'ok: off deletes rounds at once'
sub pilot-one@example.test $O/clubhouse_coop_pilot_remove.sql | P >/dev/null; sub pilot-two@example.test $O/clubhouse_coop_pilot_remove.sql | P >/dev/null
test "$(P -At -c 'SELECT count(*) FROM private.clubhouse_coop_pilot')" = 0; echo 'ok: pilot list emptied'
echo '## rollback away hold'; P -f supabase/sql/rollback/20261222_clubhouse_coop_away_rollback.sql >/dev/null
echo '## verify (20261217 alone again)'; allpass $D/clubhouse_coop_verify.sql
echo '## rollback'; P -f supabase/sql/rollback/20261217_clubhouse_coop_rollback.sql >/dev/null
echo '## verify_rollback (after)'; allpass $D/clubhouse_coop_verify_rollback.sql
P -c "DELETE FROM public.community WHERE name LIKE 'Pilot %'; DELETE FROM auth.users WHERE email LIKE 'pilot-%@example.test'" >/dev/null
echo 'release SQL ok'
