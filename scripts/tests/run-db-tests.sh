#!/usr/bin/env bash
# Database permission suites against a throwaway local PostgreSQL cluster.
# Never touches a Supabase project: it creates its own cluster in a fresh
# temporary directory, listens on 127.0.0.1 only, and removes the directory
# on exit. CI runs this on every pull request.
#
#   scripts/tests/run-db-tests.sh            # needs initdb/pg_ctl/psql on PATH
#
# Suites:
#   - Assistance permission boundary (docs/VALIDATION.md).
#   - Claiming an older profile by email on the server
#     (claim_community_profile_by_email as deployed), which sign-in relies on.
#   - Member email privacy (scripts/tests/run-email-privacy-db.sh): members
#     and visitors can't read other members' emails; admins can, through
#     admin-only functions; sign-in and claiming keep working.
#   - Clubhouse presence registry (scripts/tests/run-clubhouse-presence.sh).
#   - scripts/tests/run-authz-db.sh, when present: notification, connection,
#     membership and proximity authorization, with its own negative controls.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PORT="${DB_TESTS_PG_PORT:-54332}"

WORK="$(mktemp -d "${TMPDIR:-/tmp}/ie-dbtests-XXXXXX")"
cleanup() {
  pg_ctl -D "$WORK/data" -m fast stop >/dev/null 2>&1 || true
  case "$WORK" in */ie-dbtests-*) rm -rf "$WORK" ;; esac
}
trap cleanup EXIT

# Superuser named postgres, as in Supabase, so function owners match.
initdb -D "$WORK/data" -U postgres -A trust >/dev/null
pg_ctl -D "$WORK/data" -l "$WORK/log" -w \
  -o "-p $PORT -c listen_addresses=127.0.0.1 -c unix_socket_directories=''" start >/dev/null

PSQL=(psql -h 127.0.0.1 -p "$PORT" -U postgres -X -q -v ON_ERROR_STOP=1)

# Keep the fixture variables local to this suite.
( source "$ROOT/scripts/tests/run-bbs-history.sh" )
( source "$ROOT/scripts/tests/run-clubhouse-presence.sh" )

echo "1. Assistance permission boundary"
"${PSQL[@]}" -d postgres -c "CREATE DATABASE ie_assistance" >/dev/null
for f in \
  scripts/tests/fixtures/supabase-minimal-bootstrap.sql \
  supabase/sql/tables/PROJECT_TASKS_SCHEMA.sql \
  supabase/sql/migrations/20261011_capability_memory.sql \
  scripts/tests/assistance-rls-db.sql; do
  if ! out="$("${PSQL[@]}" -d ie_assistance -f "$ROOT/$f" 2>&1)"; then
    echo "   FAILED in $f:"
    echo "$out" | tail -5 | sed 's/^/     /'
    exit 1
  fi
done
echo "   ok"

echo "2. Claiming an older profile (claim_community_profile_by_email)"
"${PSQL[@]}" -d postgres -c "CREATE DATABASE ie_claim" >/dev/null
# A model of the function as deployed (not the repository's older version).
for step in fixture function test; do
  case "$step" in
    fixture) out="$("${PSQL[@]}" -d ie_claim -f "$ROOT/scripts/tests/fixtures/claim-profile-bootstrap.sql" 2>&1)" ;;
    function) out="$("${PSQL[@]}" -d ie_claim -f "$ROOT/scripts/tests/fixtures/claim-profile-production-model.sql" 2>&1)" ;;
    test) out="$("${PSQL[@]}" -d ie_claim -f "$ROOT/scripts/tests/claim-profile-db.sql" 2>&1)" ;;
  esac || { echo "   FAILED ($step):"; echo "$out" | tail -5 | sed 's/^/     /'; exit 1; }
done
echo "   $out"

echo "3. Member email privacy (scripts/tests/run-email-privacy-db.sh)"
bash "$ROOT/scripts/tests/run-email-privacy-db.sh" | sed 's/^/   /'

if [ -f "$ROOT/scripts/tests/run-authz-db.sh" ]; then
  echo "4. Authorization suite (scripts/tests/run-authz-db.sh)"
  bash "$ROOT/scripts/tests/run-authz-db.sh"
else
  echo "4. Authorization suite: scripts/tests/run-authz-db.sh not in this tree"
fi


echo "Visitor recording and admin reporting permissions"
"${PSQL[@]}" -d postgres -c "CREATE DATABASE ie_site_visits" >/dev/null
for f in \
  scripts/tests/fixtures/site-visits-bootstrap.sql \
  supabase/sql/migrations/20261112_site_visits.sql \
  scripts/tests/site-visits-db.sql \
  supabase/sql/migrations/20261114_admin_visit_separation.sql \
  scripts/tests/admin-visit-separation-db.sql \
  supabase/sql/migrations/20261114b_visitor_report_views.sql \
  scripts/tests/visitor-report-views-db.sql \
  supabase/sql/migrations/20261114c_admin_overview_daily_visits.sql \
  scripts/tests/admin-overview-daily-db.sql \
  supabase/sql/rollback/20261114c_admin_overview_daily_visits_rollback.sql \
  supabase/sql/rollback/20261114b_visitor_report_views_rollback.sql \
  supabase/sql/rollback/20261112_site_visits_rollback.sql; do
  "${PSQL[@]}" -d ie_site_visits -f "$ROOT/$f" >/dev/null
done
echo "   ok (including rollback)"

echo "Admin unconnected-member review permissions and pagination"
"${PSQL[@]}" -d postgres -c "CREATE DATABASE ie_unconnected" >/dev/null
for f in \
  scripts/tests/fixtures/site-visits-bootstrap.sql \
  scripts/tests/fixtures/admin-unconnected-bootstrap.sql \
  supabase/sql/migrations/20261113_admin_unconnected_review.sql \
  scripts/tests/admin-unconnected-db.sql \
  supabase/sql/rollback/20261113_admin_unconnected_review_rollback.sql; do
  "${PSQL[@]}" -d ie_unconnected -f "$ROOT/$f" >/dev/null
done
echo "   ok (including rollback)"
echo "Claim-email authorization, eligibility, throttling and rollback"
"${PSQL[@]}" -d postgres -c "CREATE DATABASE ie_claim_email" >/dev/null
for f in \
  scripts/tests/fixtures/site-visits-bootstrap.sql \
  scripts/tests/fixtures/admin-claim-email-bootstrap.sql \
  supabase/sql/migrations/20261113b_admin_claim_email.sql \
  scripts/tests/admin-claim-email-db.sql \
  supabase/sql/rollback/20261113b_admin_claim_email_rollback.sql; do
  "${PSQL[@]}" -d ie_claim_email -f "$ROOT/$f" >/dev/null
done
echo "   ok (including rollback)"
echo "Email campaign audiences, queue, suppressions and member Pulse"
"${PSQL[@]}" -d postgres -c "CREATE DATABASE ie_campaigns" >/dev/null
for f in \
  scripts/tests/fixtures/site-visits-bootstrap.sql \
  scripts/tests/fixtures/admin-claim-email-bootstrap.sql \
  scripts/tests/fixtures/campaigns-bootstrap.sql \
  supabase/sql/migrations/20261114d_email_campaigns.sql \
  supabase/sql/migrations/20261114e_member_community_pulse.sql \
  scripts/tests/email-campaigns-db.sql \
  scripts/tests/community-pulse-db.sql \
  supabase/sql/rollback/20261114e_member_community_pulse_rollback.sql \
  supabase/sql/rollback/20261114d_email_campaigns_rollback.sql \
  scripts/tests/campaigns-rollback-db.sql; do
  "${PSQL[@]}" -d ie_campaigns -f "$ROOT/$f" >/dev/null
done
echo "   ok (suppression records retained on rollback)"
echo "Signed-out access to member data"
"${PSQL[@]}" -d postgres -c "CREATE DATABASE ie_signed_out" >/dev/null
for f in \
  scripts/tests/fixtures/signed-out-member-data-bootstrap.sql \
  supabase/sql/migrations/20261124_restrict_signed_out_member_data.sql \
  scripts/tests/signed-out-member-data-db.sql \
  supabase/sql/rollback/20261124_restrict_signed_out_member_data_rollback.sql; do
  "${PSQL[@]}" -d ie_signed_out -f "$ROOT/$f" >/dev/null
done
echo "   ok (including rollback)"
echo "Signed-out access to community content"
"${PSQL[@]}" -d postgres -c "CREATE DATABASE ie_signed_out_content" >/dev/null
for f in \
  scripts/tests/fixtures/signed-out-community-content-bootstrap.sql \
  supabase/sql/migrations/20261124b_restrict_signed_out_community_content.sql \
  scripts/tests/signed-out-community-content-db.sql \
  supabase/sql/rollback/20261124b_restrict_signed_out_community_content_rollback.sql; do
  "${PSQL[@]}" -d ie_signed_out_content -f "$ROOT/$f" >/dev/null
done
echo "   ok (including rollback)"
echo "Guest Zork saves"
"${PSQL[@]}" -d postgres -c "CREATE DATABASE ie_zork_saves" >/dev/null
for f in \
  scripts/tests/fixtures/zork-saves-bootstrap.sql \
  supabase/sql/migrations/20261124c_zork_saves_private_keys.sql \
  supabase/sql/migrations/20261124d_zork_saves_close_public_access.sql \
  scripts/tests/zork-saves-db.sql \
  supabase/sql/rollback/20261124d_zork_saves_close_public_access_rollback.sql \
  supabase/sql/rollback/20261124c_zork_saves_private_keys_rollback.sql; do
  "${PSQL[@]}" -d ie_zork_saves -f "$ROOT/$f" >/dev/null
done
echo "   ok (including rollbacks)"
echo "Zork event logs"
"${PSQL[@]}" -d postgres -c "CREATE DATABASE ie_zork_events" >/dev/null
for f in \
  scripts/tests/fixtures/zork-events-bootstrap.sql \
  supabase/sql/migrations/20261124e_zork_events_service_only.sql \
  scripts/tests/zork-events-db.sql \
  supabase/sql/rollback/20261124e_zork_events_service_only_rollback.sql; do
  "${PSQL[@]}" -d ie_zork_events -f "$ROOT/$f" >/dev/null
done
echo "   ok (including rollback)"
echo "collaboration_outcome_recorded in product_events (no pointer)"
"${PSQL[@]}" -d postgres -c "CREATE DATABASE ie_collab_outcome" >/dev/null
CO=("${PSQL[@]}" -d ie_collab_outcome)
co_checks() { "${CO[@]}" -At -c "SELECT string_agg(conname || ' ' || convalidated || ' ' || pg_get_constraintdef(oid), E'\n' ORDER BY conname) FROM pg_constraint WHERE conrelid = 'public.product_events'::regclass AND contype = 'c'"; }
co_as_ana() { "${CO[@]}" -At -c "BEGIN; SET LOCAL request.jwt.claim.sub='aaaaaaaa-0000-4000-8000-00000000000a'; SET LOCAL ROLE authenticated; $1; ROLLBACK;" >/dev/null 2>&1; }
OTHERS_CONN="INSERT INTO product_events (user_id, event_type, entity_type, entity_id) VALUES ('aaaaaaaa-0000-4000-8000-00000000000a', 'collaboration_outcome_recorded', 'connection', 'bc000000-0000-4000-8000-0000000000bc')"
"${CO[@]}" -f "$ROOT/scripts/tests/fixtures/collaboration-outcome-event-bootstrap.sql" >/dev/null
co_as_ana "INSERT INTO product_events (user_id, event_type) VALUES ('aaaaaaaa-0000-4000-8000-00000000000a', 'collaboration_outcome_recorded')" \
  && { echo "   FAIL: fixture accepts collaboration_outcome_recorded before the migration"; exit 1; }
if out="$("${CO[@]}" -f "$ROOT/scripts/tests/collaboration-outcome-event-db.sql" 2>&1)"; then
  echo "   FAIL: collaboration-outcome-event-db.sql passed before the migration"; exit 1; fi
echo "   expected failure before the migration: $(grep -m1 -oE 'FAIL: [^(]*' <<<"$out")"
checks_before="$(co_checks)"
"${CO[@]}" -f "$ROOT/supabase/sql/migrations/20261129i_collaboration_outcome_event_type.sql" >/dev/null
"${CO[@]}" -f "$ROOT/supabase/sql/migrations/20261129i_collaboration_outcome_event_type.sql" >/dev/null
"${CO[@]}" -f "$ROOT/scripts/tests/collaboration-outcome-event-db.sql" >/dev/null
# Can a member point the event at another member's connection? With only the
# allow-list change, yes: the insert rule checks the row's owner, not the
# pointer. That is why the event carries none and the database refuses one.
"${CO[@]}" -c "ALTER TABLE product_events DROP CONSTRAINT product_events_collaboration_outcome_no_entity" >/dev/null
co_as_ana "$OTHERS_CONN" || { echo "   FAIL: expected the allow-list alone to accept a pointer to another member's connection"; exit 1; }
"${CO[@]}" -f "$ROOT/supabase/sql/migrations/20261129i_collaboration_outcome_event_type.sql" >/dev/null
co_as_ana "$OTHERS_CONN" && { echo "   FAIL: a pointer to another member's connection was accepted"; exit 1; }
# Unexpected states stop the migration with nothing changed.
"${CO[@]}" -f "$ROOT/supabase/sql/rollback/20261129i_collaboration_outcome_event_type_rollback.sql" >/dev/null
[ "$(co_checks)" = "$checks_before" ] || { echo "   FAIL: rollback did not restore the constraints exactly"; echo "   before: $checks_before"; echo "   after:  $(co_checks)"; exit 1; }
"${CO[@]}" -c "ALTER TABLE product_events ADD CONSTRAINT extra_check CHECK (true)" >/dev/null
if "${CO[@]}" -f "$ROOT/supabase/sql/migrations/20261129i_collaboration_outcome_event_type.sql" >/dev/null 2>&1; then
  echo "   FAIL: migration applied over an unexpected check constraint"; exit 1; fi
"${CO[@]}" -c "ALTER TABLE product_events DROP CONSTRAINT extra_check" >/dev/null
[ "$(co_checks)" = "$checks_before" ] || { echo "   FAIL: a refused migration changed constraints"; exit 1; }
# Rollback with recorded events keeps them and refuses new ones.
"${CO[@]}" -f "$ROOT/supabase/sql/migrations/20261129i_collaboration_outcome_event_type.sql" >/dev/null
"${CO[@]}" -c "INSERT INTO product_events (user_id, event_type) VALUES ('aaaaaaaa-0000-4000-8000-00000000000a', 'collaboration_outcome_recorded')" >/dev/null
"${CO[@]}" -f "$ROOT/supabase/sql/rollback/20261129i_collaboration_outcome_event_type_rollback.sql" >/dev/null
[ "$("${CO[@]}" -At -c "SELECT count(*) FROM product_events WHERE event_type = 'collaboration_outcome_recorded'")" = "1" ] || { echo "   FAIL: rollback removed a recorded event"; exit 1; }
if "${CO[@]}" -c "INSERT INTO product_events (user_id, event_type) VALUES ('aaaaaaaa-0000-4000-8000-00000000000a', 'collaboration_outcome_recorded')" >/dev/null 2>&1; then
  echo "   FAIL: rollback still accepts new collaboration_outcome_recorded rows"; exit 1; fi
echo "   ok (event stored without pointer; pointers to any connection refused; allow-list-only variant shown to accept another member's connection; other 13 types unchanged; idempotent; unexpected state refused; rollback exact, and keeps recorded rows)"
echo "Capability Journey steps in product_events"
"${PSQL[@]}" -d postgres -c "CREATE DATABASE ie_capability_journey" >/dev/null
CJ=("${PSQL[@]}" -d ie_capability_journey)
"${CJ[@]}" -f "$ROOT/scripts/tests/fixtures/capability-journey-events-bootstrap.sql" >/dev/null
if "${CJ[@]}" -c "INSERT INTO product_events (user_id, event_type) VALUES ('aaaaaaaa-0000-4000-8000-00000000000a','capability_saved')" >/dev/null 2>&1; then
  echo "   FAIL: fixture accepts capability_saved before the migration"; exit 1; fi
"${CJ[@]}" -f "$ROOT/supabase/sql/migrations/20261129c_capability_journey_event_types.sql" >/dev/null
"${CJ[@]}" -f "$ROOT/supabase/sql/migrations/20261129c_capability_journey_event_types.sql" >/dev/null
"${CJ[@]}" -f "$ROOT/scripts/tests/capability-journey-events-db.sql" >/dev/null
kept_before="$("${CJ[@]}" -At -c "SELECT count(*) FROM product_events WHERE event_type LIKE 'capability\_%'")"
"${CJ[@]}" -f "$ROOT/supabase/sql/rollback/20261129c_capability_journey_event_types_rollback.sql" >/dev/null
[ "$("${CJ[@]}" -At -c "SELECT count(*) FROM product_events WHERE event_type LIKE 'capability\_%'")" = "$kept_before" ] || { echo "   FAIL: rollback removed recorded rows"; exit 1; }
if "${CJ[@]}" -c "INSERT INTO product_events (user_id, event_type) VALUES ('aaaaaaaa-0000-4000-8000-00000000000a','capability_saved')" >/dev/null 2>&1; then
  echo "   FAIL: rollback still accepts new capability rows"; exit 1; fi
"${CJ[@]}" -c "INSERT INTO product_events (user_id, event_type) VALUES ('aaaaaaaa-0000-4000-8000-00000000000a','message_sent')" >/dev/null
echo "   ok (idempotent; rollback keeps $kept_before recorded rows and refuses new ones)"
echo "product_events keeps only the privileges it uses"
"${PSQL[@]}" -d postgres -c "CREATE DATABASE ie_product_events_privileges" >/dev/null
PE=("${PSQL[@]}" -d ie_product_events_privileges)
pe_acl() { "${PE[@]}" -At -c "SELECT coalesce(string_agg(pg_get_userbyid(a.grantee) || ':' || a.privilege_type, ',' ORDER BY pg_get_userbyid(a.grantee), a.privilege_type), '') FROM pg_class c, aclexplode(c.relacl) a WHERE c.oid IN ('public.product_events'::regclass, 'public.product_sessions'::regclass) GROUP BY c.oid ORDER BY c.oid::regclass::text"; }
pe_rules() { "${PE[@]}" -At -c "SELECT string_agg(policyname || ' ' || cmd || ' ' || array_to_string(roles, ',') || ' ' || coalesce(qual, '') || ' ' || coalesce(with_check, ''), E'\n' ORDER BY policyname) FROM pg_policies WHERE tablename = 'product_events'"; }
"${PE[@]}" -f "$ROOT/scripts/tests/fixtures/product-events-privileges-bootstrap.sql" >/dev/null
if out="$("${PE[@]}" -f "$ROOT/scripts/tests/product-events-privileges-db.sql" 2>&1)"; then
  echo "   FAIL: product-events-privileges-db.sql passed before the migration"; exit 1; fi
echo "   expected failure before the migration: $(grep -m1 -oE 'FAIL: [^(]*' <<<"$out")"
acl_before="$(pe_acl)"; rules_before="$(pe_rules)"
"${PE[@]}" -f "$ROOT/supabase/sql/migrations/20261129h_product_events_privileges.sql" >/dev/null
"${PE[@]}" -f "$ROOT/supabase/sql/migrations/20261129h_product_events_privileges.sql" >/dev/null
"${PE[@]}" -f "$ROOT/scripts/tests/product-events-privileges-db.sql" >/dev/null
[ "$(pe_rules)" = "$rules_before" ] || { echo "   FAIL: a product_events rule changed"; exit 1; }
"${PE[@]}" -f "$ROOT/supabase/sql/rollback/20261129h_product_events_privileges_rollback.sql" >/dev/null
[ "$(pe_acl)" = "$acl_before" ] || { echo "   FAIL: rollback did not restore the privileges exactly"; echo "   before: $acl_before"; echo "   after:  $(pe_acl)"; exit 1; }
# Unexpected states stop the migration with nothing changed.
"${PE[@]}" -c "REVOKE DELETE ON public.product_events FROM anon" >/dev/null
if "${PE[@]}" -f "$ROOT/supabase/sql/migrations/20261129h_product_events_privileges.sql" >/dev/null 2>&1; then
  echo "   FAIL: migration applied over unexpected anon privileges"; exit 1; fi
"${PE[@]}" -c "GRANT DELETE ON public.product_events TO anon" >/dev/null
"${PE[@]}" -c "CREATE POLICY \"anyone reads\" ON public.product_events FOR SELECT TO anon USING (true)" >/dev/null
if "${PE[@]}" -f "$ROOT/supabase/sql/migrations/20261129h_product_events_privileges.sql" >/dev/null 2>&1; then
  echo "   FAIL: migration applied over unexpected rules"; exit 1; fi
"${PE[@]}" -c "DROP POLICY \"anyone reads\" ON public.product_events" >/dev/null
[ "$(pe_acl)" = "$acl_before" ] || { echo "   FAIL: a refused migration changed privileges"; exit 1; }
echo "   ok (unused privileges removed, member insert and own reads kept, admin report and service_role unaffected, idempotent, unexpected state refused, rollback exact)"
echo "award_xp is server-side only (I1); XP stays member-editable display data"
"${PSQL[@]}" -d postgres -c "CREATE DATABASE ie_award_xp" >/dev/null
AX=("${PSQL[@]}" -d ie_award_xp)
ax_award() { "${AX[@]}" -At -c "BEGIN; SET LOCAL request.jwt.claim.sub='aaaaaaaa-0000-4000-8000-00000000000a'; SET LOCAL ROLE authenticated; SELECT new_xp FROM public.award_xp(1000000, 'forged_action', NULL); ROLLBACK;" 2>/dev/null | grep -E '^[0-9]+$' || echo denied; }
ax_acls() { "${AX[@]}" -At -c "SELECT string_agg(p.oid::regprocedure::text || ' ' || coalesce(p.proacl::text,'-'), E'\n' ORDER BY 1) FROM pg_proc p WHERE p.pronamespace IN ('public'::regnamespace,'auth'::regnamespace) AND p.oid <> 'public.award_xp(integer, text, jsonb)'::regprocedure"; }
"${AX[@]}" -f "$ROOT/scripts/tests/fixtures/award-xp-bootstrap.sql" >/dev/null
[ "$(ax_award)" = "1000000" ] || { echo "   FAIL: fixture does not reproduce the self-award"; exit 1; }
others_before="$(ax_acls)"
"${AX[@]}" -f "$ROOT/supabase/sql/migrations/20261129d_award_xp_execute_revoke.sql" >/dev/null
"${AX[@]}" -f "$ROOT/supabase/sql/migrations/20261129d_award_xp_execute_revoke.sql" >/dev/null
[ "$(ax_award)" = "denied" ] || { echo "   FAIL: member can still call award_xp"; exit 1; }
[ "$(ax_acls)" = "$others_before" ] || { echo "   FAIL: another function's privilege changed"; exit 1; }
"${AX[@]}" -f "$ROOT/scripts/tests/award-xp-db.sql" >/dev/null
"${AX[@]}" -f "$ROOT/supabase/sql/rollback/20261129d_award_xp_execute_revoke_rollback.sql" >/dev/null
[ "$(ax_award)" = "1000000" ] || { echo "   FAIL: rollback did not restore the original privilege"; exit 1; }
"${AX[@]}" -c "GRANT EXECUTE ON FUNCTION public.award_xp(integer, text, jsonb) TO anon" >/dev/null
if "${AX[@]}" -f "$ROOT/supabase/sql/migrations/20261129d_award_xp_execute_revoke.sql" >/dev/null 2>&1; then
  echo "   FAIL: migration ran against an unexpected privilege state"; exit 1; fi
echo "   ok (self-award reproduced, closed, idempotent, XP feature preserved, rollback exact, unexpected state refused)"
echo "Unread-notification count is server-side only (S1)"
"${PSQL[@]}" -d postgres -c "CREATE DATABASE ie_notification_count" >/dev/null
NC=("${PSQL[@]}" -d ie_notification_count)
nc_leak() { "${NC[@]}" -At -c "BEGIN; SET LOCAL request.jwt.claim.sub='aaaaaaaa-0000-4000-8000-00000000000a'; SET LOCAL ROLE authenticated; SELECT public.get_unread_notification_count('bbbbbbbb-0000-4000-8000-00000000000b'); COMMIT;" 2>/dev/null | grep -E '^[0-9]+$' || echo denied; }
nc_acls() { "${NC[@]}" -At -c "SELECT string_agg(p.oid::regprocedure::text || ' ' || coalesce(p.proacl::text,'-'), E'\n' ORDER BY 1) FROM pg_proc p WHERE p.pronamespace IN ('public'::regnamespace,'auth'::regnamespace) AND p.oid <> 'public.get_unread_notification_count(uuid)'::regprocedure"; }
"${NC[@]}" -f "$ROOT/scripts/tests/fixtures/notification-count-bootstrap.sql" >/dev/null
[ "$(nc_leak)" = "3" ] || { echo "   FAIL: fixture does not reproduce the leak"; exit 1; }
others_before="$(nc_acls)"
"${NC[@]}" -f "$ROOT/supabase/sql/migrations/20261129b_notification_count_execute_revoke.sql" >/dev/null
"${NC[@]}" -f "$ROOT/supabase/sql/migrations/20261129b_notification_count_execute_revoke.sql" >/dev/null
[ "$(nc_leak)" = "denied" ] || { echo "   FAIL: member A still reads member B's count"; exit 1; }
[ "$(nc_acls)" = "$others_before" ] || { echo "   FAIL: another function's privilege changed"; exit 1; }
"${NC[@]}" -f "$ROOT/scripts/tests/notification-count-db.sql" >/dev/null
"${NC[@]}" -f "$ROOT/supabase/sql/rollback/20261129b_notification_count_execute_revoke_rollback.sql" >/dev/null
[ "$(nc_leak)" = "3" ] || { echo "   FAIL: rollback did not restore the original privilege"; exit 1; }
"${NC[@]}" -c "GRANT EXECUTE ON FUNCTION public.get_unread_notification_count(uuid) TO anon" >/dev/null
if "${NC[@]}" -f "$ROOT/supabase/sql/migrations/20261129b_notification_count_execute_revoke.sql" >/dev/null 2>&1; then
  echo "   FAIL: migration ran against an unexpected privilege state"; exit 1; fi
echo "   ok (leak reproduced, closed, idempotent, rollback exact, unexpected state refused)"
echo "activity_log write and read rules"
"${PSQL[@]}" -d postgres -c "CREATE DATABASE ie_activity_log" >/dev/null
AL=("${PSQL[@]}" -d ie_activity_log)
al_state() { "${AL[@]}" -At -c "SELECT string_agg(x, E'\n' ORDER BY x) FROM (SELECT 'policy ' || policyname || ' ' || cmd || ' ' || array_to_string(roles, ',') || ' ' || coalesce(qual, '') || ' ' || coalesce(with_check, '') AS x FROM pg_policies WHERE tablename = 'activity_log' UNION ALL SELECT 'grant ' || grantee || ' ' || privilege_type FROM information_schema.role_table_grants WHERE table_name = 'activity_log' AND grantee IN ('anon','authenticated','service_role')) s"; }
al_try() { "${AL[@]}" -At -c "BEGIN; SET LOCAL request.jwt.claim.sub='$1'; SET LOCAL ROLE $2; $3; ROLLBACK;" >/dev/null 2>&1 && echo ok || echo denied; }
"${AL[@]}" -f "$ROOT/scripts/tests/fixtures/activity-log-integrity-bootstrap.sql" >/dev/null
[ "$(al_try '' anon "INSERT INTO activity_log (auth_user_id, action_type) VALUES ('a0000000-0000-4000-8000-000000000001','task_completed')")" = "ok" ] || { echo "   FAIL: fixture does not reproduce signed-out fabrication"; exit 1; }
[ "$("${AL[@]}" -At -c "BEGIN; SET LOCAL request.jwt.claim.sub='d0000000-0000-4000-8000-000000000004'; SET LOCAL ROLE authenticated; UPDATE community SET role='admin' WHERE user_id=auth.uid(); SELECT count(*) FROM activity_log; ROLLBACK;" | grep -E '^[0-9]+$')" = "1" ] || { echo "   FAIL: fixture does not reproduce the role-based read"; exit 1; }
before="$(al_state)"
"${AL[@]}" -f "$ROOT/supabase/sql/migrations/20261129e_activity_log_integrity.sql" >/dev/null
"${AL[@]}" -f "$ROOT/supabase/sql/migrations/20261129e_activity_log_integrity.sql" >/dev/null
"${AL[@]}" -f "$ROOT/scripts/tests/activity-log-integrity-db.sql" >/dev/null
"${AL[@]}" -f "$ROOT/supabase/sql/rollback/20261129e_activity_log_integrity_rollback.sql" >/dev/null
[ "$(al_state)" = "$before" ] || { echo "   FAIL: rollback did not restore the original rules and privileges"; diff <(echo "$before") <(al_state) | head; exit 1; }
echo "   ok (fabrication and role-based read reproduced, closed, idempotent, writers preserved, rollback exact)"
ID_ACL="coalesce((SELECT string_agg(g, ',' ORDER BY g) FROM (SELECT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END || ':' || a.privilege_type AS g FROM aclexplode(p.proacl) a) x), 'default')"
echo "Signed-in member resolved by account id (get_community_id_from_auth)"
"${PSQL[@]}" -d postgres -c "CREATE DATABASE ie_identity" >/dev/null
ID=("${PSQL[@]}" -d ie_identity)
id_bob_renames_ana() { "${ID[@]}" -At -c "BEGIN; SET LOCAL request.jwt.claim.sub='b0000000-0000-4000-8000-00000000000b'; SET LOCAL request.jwt.claim.email='bob@example.test'; SET LOCAL ROLE authenticated; WITH u AS (UPDATE projects SET title = title WHERE id = 'a2000000-0000-4000-8000-00000000000a' RETURNING 1) SELECT count(*) FROM u; ROLLBACK;" | grep -E '^[0-9]+$'; }
# Connection rules alone (trigger off): rows Bob can reach with an unfiltered update.
id_bob_conn_reach() { "${ID[@]}" -At -c "BEGIN; ALTER TABLE connections DISABLE TRIGGER enforce_connection_authorization; SET LOCAL request.jwt.claim.sub='b0000000-0000-4000-8000-00000000000b'; SET LOCAL request.jwt.claim.email='bob@example.test'; SET LOCAL ROLE authenticated; WITH u AS (UPDATE connections SET context_reason = 'x' RETURNING 1) SELECT count(*) FROM u; ROLLBACK;" | grep -E '^[0-9]+$'; }
# Function definition, settings and grants (grants compared as a sorted set).
id_fn() { "${ID[@]}" -At -c "SELECT md5(pg_get_functiondef(p.oid)) || ' ' || md5(p.prosrc) || ' ' || coalesce(array_to_string(p.proconfig, ','), '-') || ' ' || p.prosecdef || ' ' || p.provolatile::text || ' ' || pg_get_userbyid(p.proowner) || ' ' || $ID_ACL FROM pg_proc p WHERE p.oid = 'public.get_community_id_from_auth()'::regprocedure"; }
id_settings() { "${ID[@]}" -At -c "SELECT coalesce(array_to_string(p.proconfig, ','), '-') || ' ' || p.prosecdef || ' ' || p.provolatile::text || ' ' || pg_get_userbyid(p.proowner) || ' ' || $ID_ACL FROM pg_proc p WHERE p.oid = 'public.get_community_id_from_auth()'::regprocedure"; }
id_rules() { "${ID[@]}" -At -c "SELECT string_agg(tablename || ' ' || policyname || ' ' || cmd || ' ' || array_to_string(roles, ',') || ' ' || coalesce(qual, '') || ' ' || coalesce(with_check, ''), E'\n' ORDER BY tablename, policyname) FROM pg_policies WHERE schemaname = 'public'"; }
"${ID[@]}" -f "$ROOT/scripts/tests/fixtures/identity-by-account-id-bootstrap.sql" >/dev/null
[ "$(id_bob_renames_ana)" = "1" ] || { echo "   FAIL: fixture does not reproduce email-based resolution"; exit 1; }
[ "$(id_bob_conn_reach)" = "3" ] || { echo "   FAIL: fixture does not reproduce the connection rules reaching another member's connections"; exit 1; }
if out="$("${ID[@]}" -f "$ROOT/scripts/tests/identity-by-account-id-db.sql" 2>&1)"; then
  echo "   FAIL: identity-by-account-id-db.sql passed before the migration"; exit 1; fi
echo "   expected failure before the migration: $(grep -m1 -oE 'FAIL: [^(]*' <<<"$out")"
fn_before="$(id_fn)"; settings_before="$(id_settings)"; rules_before="$(id_rules)"
# The live function's source, normalised; the rollback must reproduce it exactly.
[ "$("${ID[@]}" -At -c "SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.get_community_id_from_auth()'::regprocedure")" = "c9224e101505069895184961149dc8b1" ] \
  || { echo "   FAIL: fixture function source differs from production"; exit 1; }
"${ID[@]}" -f "$ROOT/supabase/sql/migrations/20261129f_identity_by_account_id.sql" >/dev/null
"${ID[@]}" -f "$ROOT/supabase/sql/migrations/20261129f_identity_by_account_id.sql" >/dev/null
[ "$(id_bob_renames_ana)" = "0" ] || { echo "   FAIL: email-based resolution still applies"; exit 1; }
[ "$(id_bob_conn_reach)" = "1" ] || { echo "   FAIL: connection rules still reach another member's connections"; exit 1; }
[ "$(id_rules)" = "$rules_before" ] || { echo "   FAIL: a rule changed"; exit 1; }
# Only the body and search_path change: owner, grants, SECURITY DEFINER and STABLE stay.
[ "$(id_settings)" = "${settings_before/#-/search_path=public, pg_temp}" ] \
  || { echo "   FAIL: settings or grants changed"; echo "   before: $settings_before"; echo "   after:  $(id_settings)"; exit 1; }
"${ID[@]}" -f "$ROOT/scripts/tests/identity-by-account-id-db.sql" >/dev/null
# A different (unreviewed) function body makes the migration stop without changes.
"${ID[@]}" -c "CREATE OR REPLACE FUNCTION public.get_community_id_from_auth() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS \$\$ SELECT NULL::uuid \$\$" >/dev/null
if "${ID[@]}" -f "$ROOT/supabase/sql/migrations/20261129f_identity_by_account_id.sql" >/dev/null 2>&1; then
  echo "   FAIL: migration applied over an unreviewed function body"; exit 1; fi
"${ID[@]}" -f "$ROOT/supabase/sql/rollback/20261129f_identity_by_account_id_rollback.sql" >/dev/null
"${ID[@]}" -f "$ROOT/supabase/sql/migrations/20261129f_identity_by_account_id.sql" >/dev/null
"${ID[@]}" -f "$ROOT/supabase/sql/rollback/20261129f_identity_by_account_id_rollback.sql" >/dev/null
[ "$(id_fn)" = "$fn_before" ] || { echo "   FAIL: rollback did not restore the original function exactly"; echo "   before: $fn_before"; echo "   after:  $(id_fn)"; exit 1; }
[ "$(id_bob_renames_ana)" = "1" ] && [ "$(id_bob_conn_reach)" = "3" ] || { echo "   FAIL: rollback did not restore the original behaviour"; exit 1; }
echo "   ok (email resolution reproduced and closed; case-insensitive, deterministic legacy match; 3 project and 5 connection rules with and without the trigger; settings and grants unchanged; stops on an unreviewed body; idempotent; rollback exact)"

echo "Existing connection, membership and notification suites with 20261129f applied"
"${PSQL[@]}" -d postgres -c "CREATE DATABASE ie_identity_suites" >/dev/null
IS=("${PSQL[@]}" -d ie_identity_suites)
# Roles are cluster-wide and earlier suites create service_role without
# BYPASSRLS; production's service_role bypasses RLS (as the authorization
# baselines declare). Match production for this block, then restore.
is_bypass="$("${PSQL[@]}" -d postgres -At -c "SELECT rolbypassrls FROM pg_roles WHERE rolname = 'service_role'")"
"${PSQL[@]}" -d postgres -c "ALTER ROLE service_role BYPASSRLS" >/dev/null
for f in scripts/tests/fixtures/notification-connection-prod-baseline.sql scripts/tests/fixtures/membership-edge-prod-baseline.sql \
  scripts/tests/fixtures/nearify-peers-prod-baseline.sql scripts/tests/fixtures/authz-test-helpers.sql \
  supabase/sql/migrations/20261013_notification_connection_authz.sql supabase/sql/migrations/20261013b_membership_and_proximity_authz.sql \
  supabase/sql/migrations/20261028_nearify_peers_hidden_members.sql scripts/tests/fixtures/identity-suites-adapter.sql; do
  "${IS[@]}" -f "$ROOT/$f" >/dev/null 2>&1 || { echo "   FAIL: could not apply $f"; exit 1; }
done
IS_SUITES=(connection-authz-db.sql membership-authz-db.sql notification-authz-db.sql)
for t in "${IS_SUITES[@]}"; do
  out="$("${IS[@]}" -f "$ROOT/scripts/tests/$t" 2>&1)" || { echo "   FAIL: $t before 20261129f (setup problem)"; echo "$out" | tail -3; exit 1; }
done
"${IS[@]}" -f "$ROOT/supabase/sql/migrations/20261129f_identity_by_account_id.sql" >/dev/null
for t in "${IS_SUITES[@]}"; do
  out="$("${IS[@]}" -f "$ROOT/scripts/tests/$t" 2>&1)" || { echo "   FAIL: $t after 20261129f"; echo "$out" | tail -3; exit 1; }
done
"${IS[@]}" -f "$ROOT/supabase/sql/rollback/20261129f_identity_by_account_id_rollback.sql" >/dev/null
for t in "${IS_SUITES[@]}"; do
  out="$("${IS[@]}" -f "$ROOT/scripts/tests/$t" 2>&1)" || { echo "   FAIL: $t after rollback"; echo "$out" | tail -3; exit 1; }
done
[ "$is_bypass" = "t" ] || "${PSQL[@]}" -d postgres -c "ALTER ROLE service_role NOBYPASSRLS" >/dev/null
echo "   ok (all three suites pass before, after and after rollback)"
echo "Nearify presence is stored only while authorized"
"${PSQL[@]}" -d postgres -c "CREATE DATABASE ie_nearify_presence" >/dev/null
NP=("${PSQL[@]}" -d ie_nearify_presence)
np_fns() { "${NP[@]}" -At -c "SELECT md5(pg_get_functiondef('public.ingest_nearify_event_presence(text,text,timestamp with time zone,text,uuid,uuid,text)'::regprocedure)) || ' ' || md5(pg_get_functiondef('public.set_nearify_event_live_presence(text,text,timestamp with time zone,boolean)'::regprocedure))"; }
np_revoked_stores() { "${NP[@]}" -At -c "BEGIN; SET LOCAL request.jwt.claim.sub='a0000000-0000-4000-8000-0000000000a2'; SET LOCAL ROLE authenticated; SELECT (public.ingest_nearify_event_presence('ev9')->>'success'); ROLLBACK;" | grep -E '^(true|false)$'; }
"${NP[@]}" -f "$ROOT/scripts/tests/fixtures/nearify-presence-authorization-bootstrap.sql" >/dev/null
[ "$(np_fns)" = "947b67db6e7361de375f7734ba55d269 a22336c1e01cf47b04cdcd6f2a743f3d" ] || { echo "   FAIL: fixture functions differ from production"; exit 1; }
[ "$(np_revoked_stores)" = "true" ] || { echo "   FAIL: fixture does not reproduce storing presence after revocation"; exit 1; }
"${NP[@]}" -f "$ROOT/supabase/sql/migrations/20261129g_nearify_presence_requires_authorization.sql" >/dev/null
"${NP[@]}" -f "$ROOT/supabase/sql/migrations/20261129g_nearify_presence_requires_authorization.sql" >/dev/null
[ "$(np_revoked_stores)" = "false" ] || { echo "   FAIL: a revoked member still stores presence"; exit 1; }
"${NP[@]}" -f "$ROOT/scripts/tests/nearify-presence-authorization-db.sql" >/dev/null
"${NP[@]}" -f "$ROOT/supabase/sql/rollback/20261129g_nearify_presence_requires_authorization_rollback.sql" >/dev/null
[ "$(np_fns)" = "947b67db6e7361de375f7734ba55d269 a22336c1e01cf47b04cdcd6f2a743f3d" ] || { echo "   FAIL: rollback did not restore the production functions byte for byte"; exit 1; }
echo "   ok (post-revocation storage reproduced and closed for revoked/unconfirmed/none, authorized unchanged, idempotent, rollback byte-exact)"
echo "Disconnecting Nearify removes the member's own check-ins (20261207c)"
"${PSQL[@]}" -d postgres -c "CREATE DATABASE ie_nearify_unlink" >/dev/null
NU=("${PSQL[@]}" -d ie_nearify_unlink)
nu_fn() { "${NU[@]}" -At -c "SELECT md5(pg_get_functiondef('public.unlink_nearify_account(text)'::regprocedure))"; }
NU_PROD=33247b4aafcdc434d5d92242f1c67bb7
"${NU[@]}" -f "$ROOT/scripts/tests/fixtures/nearify-presence-authorization-bootstrap.sql" >/dev/null
"${NU[@]}" -f "$ROOT/scripts/tests/fixtures/nearify-unlink-prod-function.sql" >/dev/null
[ "$(nu_fn)" = "$NU_PROD" ] || { echo "   FAIL: fixture unlink function differs from production ($(nu_fn))"; exit 1; }
if "${NU[@]}" -f "$ROOT/scripts/tests/nearify-unlink-db.sql" >/dev/null 2>&1; then echo "   FAIL: unlink test passed before 20261207c"; exit 1; fi
"${NU[@]}" -f "$ROOT/supabase/sql/migrations/20261207c_nearify_unlink_removes_presence.sql" >/dev/null
"${NU[@]}" -f "$ROOT/supabase/sql/migrations/20261207c_nearify_unlink_removes_presence.sql" >/dev/null
"${NU[@]}" -f "$ROOT/scripts/tests/nearify-unlink-db.sql" >/dev/null || { echo "   FAIL: unlink test after 20261207c"; "${NU[@]}" -f "$ROOT/scripts/tests/nearify-unlink-db.sql" 2>&1 | tail -3; exit 1; }
# Load-bearing: without the presence delete the test fails.
"${NU[@]}" -c "$(sed -n '/^CREATE OR REPLACE FUNCTION public.unlink_nearify_account/,/^\$function\$;/p' "$ROOT/supabase/sql/migrations/20261207c_nearify_unlink_removes_presence.sql" | sed '/DELETE FROM nearify_event_presence/d')" >/dev/null
if "${NU[@]}" -f "$ROOT/scripts/tests/nearify-unlink-db.sql" >/dev/null 2>&1; then echo "   FAIL: removing the presence delete was not caught"; exit 1; fi
"${NU[@]}" -f "$ROOT/supabase/sql/rollback/20261207c_nearify_unlink_removes_presence_rollback.sql" >/dev/null
[ "$(nu_fn)" = "$NU_PROD" ] || { echo "   FAIL: rollback did not restore the production function byte for byte"; exit 1; }
# Guard: an unreviewed definition stops the migration, changing nothing.
"${NU[@]}" -c "CREATE OR REPLACE FUNCTION public.unlink_nearify_account(p_expected_nearify_user_id text) RETURNS jsonb LANGUAGE sql SECURITY DEFINER AS \$f\$ SELECT '{}'::jsonb \$f\$" >/dev/null
nu_odd="$(nu_fn)"
if "${NU[@]}" -f "$ROOT/supabase/sql/migrations/20261207c_nearify_unlink_removes_presence.sql" >/dev/null 2>&1; then echo "   FAIL: 20261207c applied over an unreviewed definition"; exit 1; fi
[ "$(nu_fn)" = "$nu_odd" ] || { echo "   FAIL: 20261207c changed the function when it stopped"; exit 1; }
echo "   ok (fails before, own check-ins removed and others kept, mismatch has no effect, idempotent, load-bearing, guarded, rollback byte-exact)"
echo "Separate Nearify permissions (20261207d)"
NPM="$ROOT/supabase/sql/migrations/20261207d_nearify_separate_permissions.sql"
NPR="$ROOT/supabase/sql/rollback/20261207d_nearify_separate_permissions_rollback.sql"
NPT="$ROOT/scripts/tests/nearify-permissions-db.sql"
np_fresh() { # database
  "${PSQL[@]}" -d postgres -c "CREATE DATABASE $1" >/dev/null
  "${PSQL[@]}" -d "$1" -f "$ROOT/scripts/tests/fixtures/nearify-permissions-prod-baseline.sql" >/dev/null
  "${PSQL[@]}" -d "$1" -f "$ROOT/scripts/tests/fixtures/nearify-permissions-seed.sql" >/dev/null
}
np_catalog() { # the eight functions, the new ones and the table's columns
  "${PSQL[@]}" -d "$1" -At -c "SELECT p.proname || ' ' || md5(pg_get_functiondef(p.oid)) || ' ' || coalesce(array_to_string(p.proacl, ','), '') FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace UNION ALL SELECT 'column ' || column_name || ' ' || data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'community_experience_authorizations' ORDER BY 1"
}
np_fresh ie_np
NP_PROD="get_nearify_between_intelligence ca63f328fb6b800236b4eb8f07358e77
get_nearify_event_peers 043be19c968eee91750cdee1c8876179
get_nearify_event_recommendations 61c2f597737c2ccc22319046e3bc66cb
get_nearify_live_attendee_signals 64c058d37ab192e41d5c045934634be3
get_nearify_relationship_enrichment 978034e7382c442c63a236d4d64c8ad8
ingest_nearify_event_presence 208ab5f26ef517265f3e0f8283de6e14
link_nearify_account f1fe887cc68aeee009360d3b9c4a4a41
set_nearify_event_live_presence 8df5b351601b90de172da94cf3bbac82"
np_md5s() { "${PSQL[@]}" -d "$1" -At -c "SELECT p.proname || ' ' || md5(pg_get_functiondef(p.oid)) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('get_nearify_between_intelligence','get_nearify_event_peers','get_nearify_event_recommendations','get_nearify_live_attendee_signals','get_nearify_relationship_enrichment','ingest_nearify_event_presence','link_nearify_account','set_nearify_event_live_presence') ORDER BY 1"; }
[ "$(np_md5s ie_np)" = "$NP_PROD" ] || { echo "   FAIL: fixture functions differ from production"; np_md5s ie_np; exit 1; }
if "${PSQL[@]}" -d ie_np -f "$NPT" >/dev/null 2>&1; then echo "   FAIL: permissions test passed before 20261207d"; exit 1; fi
np_before="$(np_catalog ie_np)"
"${PSQL[@]}" -d ie_np -f "$NPM" >/dev/null
"${PSQL[@]}" -d ie_np -f "$NPM" >/dev/null
out="$("${PSQL[@]}" -d ie_np -f "$NPT" 2>&1)" || { echo "   FAIL: permissions test after 20261207d"; echo "$out" | tail -3; exit 1; }
# Each scope check is load-bearing: undo one, the test fails.
WORKDIR_NP="$(mktemp -d)"
np_sabotage() { # label, sed expression applied to the migration's function text
  "${PSQL[@]}" -d postgres -c "DROP DATABASE IF EXISTS ie_np_sab" >/dev/null 2>&1
  np_fresh ie_np_sab
  sed "$2" "$NPM" > "$WORKDIR_NP/sabotaged.sql"
  cmp -s "$WORKDIR_NP/sabotaged.sql" "$NPM" && { echo "   FAIL: sabotage changed nothing: $1"; exit 1; }
  "${PSQL[@]}" -d ie_np_sab -f "$WORKDIR_NP/sabotaged.sql" >/dev/null 2>&1 || { echo "   FAIL: sabotaged migration did not apply: $1"; exit 1; }
  if "${PSQL[@]}" -d ie_np_sab -f "$NPT" >/dev/null 2>&1; then echo "   FAIL: not caught: $1"; exit 1; fi
}
np_sabotage "presence stored without sharing" "s/OR NOT public.nearify_scope_allowed(v_community_id, 'share_presence') THEN\$/THEN/"
np_sabotage "candidates shown without choosing" "s/^     AND cea.discoverable\$//"
np_sabotage "People you met lists peers who are not shown" "s/^              AND a.discoverable)\$/)/"
np_sabotage "context served without use_context" "s/OR NOT public.nearify_scope_allowed(v_community_id, 'use_context') THEN/THEN/"
np_sabotage "turning sharing off keeps check-ins" "/DELETE FROM nearify_event_presence WHERE community_id = v_community_id;/d"
np_sabotage "re-linking resets choices" "s/ELSE community_experience_authorizations.discoverable END/ELSE false END/"
"${PSQL[@]}" -d ie_np -f "$NPR" >/dev/null
[ "$(np_catalog ie_np)" = "$np_before" ] || { echo "   FAIL: rollback did not restore the catalog"; diff <(echo "$np_before") <(np_catalog ie_np) | head; exit 1; }
[ "$(np_md5s ie_np)" = "$NP_PROD" ] || { echo "   FAIL: rollback did not restore production's functions byte for byte"; exit 1; }
# Guard: an unreviewed definition stops the migration, changing nothing.
"${PSQL[@]}" -d postgres -c "DROP DATABASE IF EXISTS ie_np_guard" >/dev/null 2>&1
np_fresh ie_np_guard
"${PSQL[@]}" -d ie_np_guard -c "CREATE OR REPLACE FUNCTION public.get_nearify_live_attendee_signals(p_nearify_user_ids text[]) RETURNS jsonb LANGUAGE sql SECURITY DEFINER AS \$f\$ SELECT '{}'::jsonb \$f\$" >/dev/null
np_guard_before="$(np_catalog ie_np_guard)"
if "${PSQL[@]}" -d ie_np_guard -f "$NPM" >/dev/null 2>&1; then echo "   FAIL: 20261207d applied over an unreviewed definition"; exit 1; fi
[ "$(np_catalog ie_np_guard)" = "$np_guard_before" ] || { echo "   FAIL: 20261207d changed something when it stopped"; exit 1; }
echo "   ok (fixture byte-identical to production, fails before, backfill once, idempotent, six sabotages caught, guarded, rollback byte-exact)"
echo "Nearify encounter records follow People you met's rule (20261210)"
NEM="$ROOT/supabase/sql/migrations/20261210_nearify_encounter_rules.sql"
NER="$ROOT/supabase/sql/rollback/20261210_nearify_encounter_rules_rollback.sql"
NET="$ROOT/scripts/tests/nearify-encounter-rules-db.sql"
ne_fresh() { # database
  "${PSQL[@]}" -d postgres -c "DROP DATABASE IF EXISTS $1" >/dev/null 2>&1
  "${PSQL[@]}" -d postgres -c "CREATE DATABASE $1" >/dev/null
  "${PSQL[@]}" -d "$1" -f "$ROOT/scripts/tests/fixtures/nearify-encounter-rules-prod-baseline.sql" >/dev/null
}
ne_catalog() { # functions with grants, the table's policies and grants
  "${PSQL[@]}" -d "$1" -At -c "SELECT 'fn ' || p.proname || ' ' || md5(pg_get_functiondef(p.oid)) || ' ' || coalesce((SELECT string_agg(a, ',' ORDER BY a) FROM unnest(p.proacl::text[]) a), '') FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace UNION ALL SELECT 'policy ' || policyname || ' ' || cmd || ' ' || roles::text || ' ' || coalesce(qual, '') || ' ' || coalesce(with_check, '') FROM pg_policies WHERE schemaname = 'public' AND tablename = 'interaction_edges' UNION ALL SELECT 'grant ' || grantee || ' ' || privilege_type FROM information_schema.role_table_grants WHERE table_schema = 'public' AND table_name = 'interaction_edges' AND grantee IN ('anon', 'authenticated') ORDER BY 1"
}
NE_PROD="authz_current_member_id 8f1aa6b12509685e02328090ed8e8596
get_nearify_event_peers d6e0955c8de6e582ee9abcdf394f70fa
infer_ble_edges aa6f5ece495f1b84b6631a813cd3dbcf
nearify_scope_allowed 1edfb6e53f1498025f905bf379fcd353
promote_edge_to_connection 8997407401c869ff89bd6a00804c19fe
upsert_presence_ping ffe19a7c391e4137ba0b01d923e8aa46"
ne_md5s() { "${PSQL[@]}" -d "$1" -At -c "SELECT p.proname || ' ' || md5(pg_get_functiondef(p.oid)) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('authz_current_member_id','get_nearify_event_peers','infer_ble_edges','nearify_scope_allowed','promote_edge_to_connection','upsert_presence_ping') ORDER BY 1"; }
ne_fresh ie_ne
[ "$(ne_md5s ie_ne)" = "$NE_PROD" ] || { echo "   FAIL: fixture functions differ from production"; ne_md5s ie_ne; exit 1; }
# Negative controls: production's behaviour, reproduced before the migration.
ne_legacy_ping="$("${PSQL[@]}" -d ie_ne -At -c "BEGIN; INSERT INTO community (id, user_id, name, email) VALUES ('c0000000-0000-4000-8000-0000000000e8', NULL, 'Leg Acy', 'new@example.org'); SET LOCAL request.jwt.claim.sub = 'a0000000-0000-4000-8000-0000000000e9'; SET LOCAL request.jwt.claims = '{\"email\":\"new@example.org\"}'; SET LOCAL ROLE authenticated; SELECT public.upsert_presence_ping('general', NULL, 0.5, 25); RESET ROLE; SELECT count(*) FROM presence_sessions WHERE user_id = 'c0000000-0000-4000-8000-0000000000e8'; ROLLBACK;" | tail -1)"
[ "$ne_legacy_ping" = "1" ] || { echo "   FAIL: fixture does not reproduce a ping attaching to a legacy profile by email ($ne_legacy_ping)"; exit 1; }
"${PSQL[@]}" -d ie_ne -c "BEGIN; SET LOCAL ROLE anon; SELECT count(*) FROM interaction_edges; ROLLBACK;" >/dev/null 2>&1 || { echo "   FAIL: fixture does not reproduce signed-out SELECT on interaction_edges"; exit 1; }
if "${PSQL[@]}" -d ie_ne -f "$NET" >/dev/null 2>&1; then echo "   FAIL: encounter test passed before 20261210"; exit 1; fi
ne_before="$(ne_catalog ie_ne)"
"${PSQL[@]}" -d ie_ne -f "$NEM" >/dev/null 2>&1
"${PSQL[@]}" -d ie_ne -f "$NEM" >/dev/null 2>&1 || { echo "   FAIL: 20261210 did not re-apply"; exit 1; }
out="$("${PSQL[@]}" -d ie_ne -f "$NET" 2>&1)" || { echo "   FAIL: encounter test after 20261210"; echo "$out" | tail -3; exit 1; }
# Race: Bo blocks the encounter while Ann's Connect is in flight, and Bo had
# already asked Ann. The block must stand and nothing is accepted.
ne_race() { # database -> "edge_status connection_status"
  "${PSQL[@]}" -d "$1" -c "
    INSERT INTO community (id, user_id, name) VALUES
      ('c0000000-0000-4000-8000-0000000000f1', 'a0000000-0000-4000-8000-0000000000f1', 'Ann Race'),
      ('c0000000-0000-4000-8000-0000000000f2', 'a0000000-0000-4000-8000-0000000000f2', 'Bo Race');
    INSERT INTO community_experience_authorizations (community_id, experience, status, share_presence, use_context, discoverable) VALUES
      ('c0000000-0000-4000-8000-0000000000f1', 'nearify', 'authorized', true, true, true),
      ('c0000000-0000-4000-8000-0000000000f2', 'nearify', 'authorized', true, true, true);
    INSERT INTO interaction_edges (id, from_user_id, to_user_id, status, type) VALUES
      ('e0000000-0000-4000-8000-0000000000f1', 'c0000000-0000-4000-8000-0000000000f1', 'c0000000-0000-4000-8000-0000000000f2', 'suggested', 'qr_confirmed');
    INSERT INTO connections (from_user_id, to_user_id, status) VALUES
      ('c0000000-0000-4000-8000-0000000000f2', 'c0000000-0000-4000-8000-0000000000f1', 'pending');" >/dev/null
  "${PSQL[@]}" -d "$1" -c "BEGIN; SET LOCAL request.jwt.claim.sub = 'a0000000-0000-4000-8000-0000000000f2'; SET LOCAL ROLE authenticated;
    SELECT public.dismiss_interaction_edge('e0000000-0000-4000-8000-0000000000f1', 'blocked'); SELECT pg_sleep(2); COMMIT;" >/dev/null 2>&1 &
  local bo=$!
  sleep 0.7
  "${PSQL[@]}" -d "$1" -c "BEGIN; SET LOCAL request.jwt.claim.sub = 'a0000000-0000-4000-8000-0000000000f1'; SET LOCAL ROLE authenticated;
    SELECT public.promote_edge_to_connection('e0000000-0000-4000-8000-0000000000f1'); COMMIT;" >/dev/null 2>&1
  wait "$bo"
  "${PSQL[@]}" -d "$1" -At -c "SELECT (SELECT status FROM interaction_edges WHERE id = 'e0000000-0000-4000-8000-0000000000f1') || ' ' || (SELECT status FROM connections WHERE from_user_id = 'c0000000-0000-4000-8000-0000000000f2' AND to_user_id = 'c0000000-0000-4000-8000-0000000000f1')"
}
ne_fresh ie_ne_race
"${PSQL[@]}" -d ie_ne_race -f "$NEM" >/dev/null 2>&1
[ "$(ne_race ie_ne_race)" = "blocked pending" ] || { echo "   FAIL: a Connect in flight overwrote a block "; exit 1; }
# Each rule is load-bearing: undo one, the test fails.
WORKDIR_NE="$(mktemp -d)"
ne_sabotage() { # label, sed expression applied to the migration
  ne_fresh ie_ne_sab
  sed "$2" "$NEM" > "$WORKDIR_NE/sabotaged.sql"
  cmp -s "$WORKDIR_NE/sabotaged.sql" "$NEM" && { echo "   FAIL: sabotage changed nothing: $1"; exit 1; }
  "${PSQL[@]}" -d ie_ne_sab -f "$WORKDIR_NE/sabotaged.sql" >/dev/null 2>&1 || { echo "   FAIL: sabotaged migration did not apply: $1"; exit 1; }
  if "${PSQL[@]}" -d ie_ne_sab -f "$NET" >/dev/null 2>&1; then echo "   FAIL: not caught: $1"; exit 1; fi
}
ne_sabotage "reads by participation only" "s/USING (public.nearify_encounter_visible(from_user_id, to_user_id));/USING (public.authz_current_member_id() IN (from_user_id, to_user_id));/"
ne_sabotage "unconfirmed peers shown" "s/AND a.status = 'authorized' AND a.discoverable)/AND a.status <> 'revoked' AND a.discoverable)/"
ne_sabotage "members keep UPDATE" "s/^REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.interaction_edges FROM authenticated;/REVOKE INSERT, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.interaction_edges FROM authenticated;/"
ne_sabotage "visitors keep SELECT" "/^REVOKE ALL ON public.interaction_edges FROM anon;/d"
ne_sabotage "promotion ignores the rule" "s/IF NOT public.nearify_encounter_visible(v_edge.from_user_id, v_edge.to_user_id) THEN/IF false THEN/"
ne_sabotage "strangers can dismiss" "s/IF NOT FOUND OR v_me NOT IN (v_edge.from_user_id, v_edge.to_user_id) THEN\$/IF NOT FOUND THEN/"
ne_sabotage "members keep proximity inference" "/^REVOKE EXECUTE ON FUNCTION public.infer_ble_edges/d"
ne_sabotage "pings resolve by email" "s/v_comm_id uuid := public.authz_current_member_id();/v_comm_id uuid := (SELECT id FROM public.community WHERE email = (current_setting('request.jwt.claims', true)::jsonb ->> 'email') LIMIT 1);/"
# The race is caught too: without the lock and the suggested-only update, the block is overwritten.
ne_fresh ie_ne_race_sab
sed -e 's/WHERE id = p_edge_id FOR UPDATE;/WHERE id = p_edge_id;/' -e "s/WHERE id = p_edge_id AND status = 'suggested';/WHERE id = p_edge_id AND status <> 'accepted';/" "$NEM" > "$WORKDIR_NE/race.sql"
"${PSQL[@]}" -d ie_ne_race_sab -f "$WORKDIR_NE/race.sql" >/dev/null 2>&1 || { echo "   FAIL: race sabotage did not apply"; exit 1; }
[ "$(ne_race ie_ne_race_sab)" != "blocked pending" ] || { echo "   FAIL: the race test does not detect an overwritten block"; exit 1; }
"${PSQL[@]}" -d ie_ne -f "$NER" >/dev/null 2>&1
"${PSQL[@]}" -d ie_ne -f "$NER" >/dev/null 2>&1 || { echo "   FAIL: rollback did not re-apply"; exit 1; }
[ "$(ne_catalog ie_ne)" = "$ne_before" ] || { echo "   FAIL: rollback did not restore the catalog"; diff <(echo "$ne_before") <(ne_catalog ie_ne) | head; exit 1; }
[ "$(ne_md5s ie_ne)" = "$NE_PROD" ] || { echo "   FAIL: rollback did not restore production's functions byte for byte"; exit 1; }
# Guard: an unreviewed definition stops the migration, changing nothing.
ne_fresh ie_ne_guard
"${PSQL[@]}" -d ie_ne_guard -c "CREATE OR REPLACE FUNCTION public.promote_edge_to_connection(p_edge_id uuid) RETURNS jsonb LANGUAGE sql SECURITY DEFINER AS \$f\$ SELECT '{}'::jsonb \$f\$" >/dev/null
ne_guard_before="$(ne_catalog ie_ne_guard)"
if "${PSQL[@]}" -d ie_ne_guard -f "$NEM" >/dev/null 2>&1; then echo "   FAIL: 20261210 applied over an unreviewed definition"; exit 1; fi
[ "$(ne_catalog ie_ne_guard)" = "$ne_guard_before" ] || { echo "   FAIL: 20261210 changed something when it stopped"; exit 1; }
ne_fresh ie_ne_guard2
"${PSQL[@]}" -d ie_ne_guard2 -c "CREATE POLICY extra ON public.interaction_edges FOR SELECT USING (true)" >/dev/null
ne_guard_before="$(ne_catalog ie_ne_guard2)"
if "${PSQL[@]}" -d ie_ne_guard2 -f "$NEM" >/dev/null 2>&1; then echo "   FAIL: 20261210 applied over unreviewed policies"; exit 1; fi
[ "$(ne_catalog ie_ne_guard2)" = "$ne_guard_before" ] || { echo "   FAIL: 20261210 changed something when it stopped on policies"; exit 1; }
echo "   ok (fixture byte-identical to production, production defects reproduced, fails before, idempotent, a block wins a concurrent Connect, nine sabotages caught, guarded on functions and policies, rollback byte-exact)"
echo "Nearify event outcomes report (read-only, aggregate)"
"${PSQL[@]}" -d postgres -c "CREATE DATABASE ie_event_outcomes" >/dev/null
EO=("${PSQL[@]}" -d ie_event_outcomes)
"${EO[@]}" -f "$ROOT/scripts/tests/fixtures/nearify-event-outcomes-seed.sql" >/dev/null
eo_counts() { "${EO[@]}" -At -c "SELECT (SELECT count(*) FROM nearify_event_presence) || ' ' || (SELECT count(*) FROM interaction_edges) || ' ' || (SELECT count(*) FROM connections) || ' ' || (SELECT count(*) FROM hpoe_collaboration)"; }
eo_before="$(eo_counts)"
eo_json="$("${EO[@]}" -At -f "$ROOT/supabase/sql/reports/nearify_event_outcomes.sql")"
[ "$(eo_counts)" = "$eo_before" ] || { echo "   FAIL: the report changed data"; exit 1; }
eo_check() { # label, SQL boolean over j
  [ "$(printf '%s\n' "SELECT ($2) FROM (SELECT :'j'::jsonb AS j) s;" | "${EO[@]}" -At -v j="$eo_json" -f -)" = "t" ] || { echo "   FAIL: $1"; echo "   $eo_json"; exit 1; }
}
eo_check "Show & Tell counts (no confirmation time yet)" "j->'events'->1 = '{\"event\":\"Show & Tell\",\"date\":\"2026-11-01\",\"window_complete\":true,\"said_going\":5,\"members_who_met\":6,\"people_met\":4,\"already_connected\":1,\"new_requests\":2,\"new_connections\":1,\"collaborations_invited\":2,\"collaborations_confirmed\":0,\"collaborations_confirmed_time_unknown\":1,\"collaborations_both_say_meeting_led\":1}'::jsonb"
eo_check "a small event is suppressed" "j->'events'->0 = '{\"event\":\"Tiny meetup\",\"date\":\"2026-12-05\",\"suppressed\":\"fewer than 5 members met anyone\"}'::jsonb"
eo_check "newest event first, two events" "jsonb_array_length(j->'events') = 2"
eo_check "labelled as follow-through, 30-day window" "j->>'measurement_kind' = 'event_follow_through' AND (j->>'follow_window_days')::int = 30 AND (j->>'min_cohort')::int = 5"
case "$eo_json" in *ev-show*|*ev-tiny*|*c0000000*|*a0000000*|*example.org*|*Member\ *) echo "   FAIL: the report exposes ids, emails or names"; exit 1 ;; esac
# After 20261205: confirmation is placed by its own time; one inside, one after the 30 days.
"${EO[@]}" -c "ALTER TABLE hpoe_collaboration ADD COLUMN jointly_confirmed_at timestamptz;
  UPDATE hpoe_collaboration SET jointly_confirmed_at = '2026-11-15 12:00+00' WHERE initiator = 'a0000000-0000-4000-8000-000000000002';
  UPDATE hpoe_collaboration SET invitee_confirmed = true, jointly_confirmed_at = '2026-12-15 12:00+00' WHERE initiator = 'a0000000-0000-4000-8000-000000000004';" >/dev/null
eo_json="$("${EO[@]}" -At -f "$ROOT/supabase/sql/reports/nearify_event_outcomes.sql")"
eo_check "confirmation placed by its own time" "(j->'events'->1->>'collaborations_invited')::int = 2 AND (j->'events'->1->>'collaborations_confirmed')::int = 1 AND (j->'events'->1->>'collaborations_confirmed_time_unknown')::int = 0"
echo "   ok (RSVPs kept apart from meeting, pairs counted once, prior connections separated, 30-day window, confirmations placed by their own time or reported as unknown, small events suppressed, no ids or names, read-only)"
echo "HPOE open audience (20261210b)"
HOA_M="$ROOT/supabase/sql/migrations/20261210b_hpoe_open_audience.sql"
HOA_R="$ROOT/supabase/sql/rollback/20261210b_hpoe_open_audience_rollback.sql"
hoa_fresh() {
  "${PSQL[@]}" -d postgres -c "DROP DATABASE IF EXISTS $1" >/dev/null 2>&1
  "${PSQL[@]}" -d postgres -c "CREATE DATABASE $1" >/dev/null
  for f in scripts/tests/fixtures/supabase-minimal-bootstrap.sql scripts/tests/hpoe-collaboration-bootstrap.sql supabase/sql/migrations/20261128_hpoe_collaboration.sql scripts/tests/hpoe-open-audience-seed.sql; do
    "${PSQL[@]}" -d "$1" -f "$ROOT/$f" >/dev/null
  done
}
hoa_catalog() { "${PSQL[@]}" -d "$1" -At -c "SELECT 'col ' || string_agg(column_name, ',' ORDER BY ordinal_position) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'hpoe_audience' UNION ALL SELECT 'trg ' || coalesce(string_agg(tgname, ',' ORDER BY tgname), '') FROM pg_trigger WHERE tgrelid = 'public.community'::regclass AND NOT tgisinternal UNION ALL SELECT 'fn ' || coalesce(string_agg(proname, ',' ORDER BY proname), '') FROM pg_proc WHERE pronamespace = 'public'::regnamespace UNION ALL SELECT 'rows ' || string_agg(user_id::text, ',' ORDER BY user_id) FROM public.hpoe_audience ORDER BY 1"; }
hoa_fresh ie_hoa
if "${PSQL[@]}" -d ie_hoa -f "$ROOT/scripts/tests/hpoe-open-audience-db.sql" >/dev/null 2>&1; then echo "   FAIL: open-audience test passed before 20261210b"; exit 1; fi
hoa_before="$(hoa_catalog ie_hoa)"
"${PSQL[@]}" -d ie_hoa -f "$HOA_M" >/dev/null 2>&1 || { echo "   FAIL: 20261210b did not apply"; exit 1; }
"${PSQL[@]}" -d ie_hoa -f "$HOA_M" >/dev/null 2>&1 || { echo "   FAIL: 20261210b did not re-apply"; exit 1; }
out="$("${PSQL[@]}" -d ie_hoa -f "$ROOT/scripts/tests/hpoe-open-audience-db.sql" 2>&1)" || { echo "   FAIL: open-audience test"; echo "$out" | tail -3; exit 1; }
# A removal survives re-applying the migration (no second backfill).
"${PSQL[@]}" -d ie_hoa -c "DELETE FROM public.hpoe_audience WHERE user_id = '00000000-0000-4000-8000-000000000004'" >/dev/null
"${PSQL[@]}" -d ie_hoa -f "$HOA_M" >/dev/null 2>&1 || { echo "   FAIL: 20261210b did not re-apply after a removal"; exit 1; }
[ "$("${PSQL[@]}" -d ie_hoa -At -c "SELECT count(*) FROM public.hpoe_audience WHERE user_id = '00000000-0000-4000-8000-000000000004'")" = "0" ] || { echo "   FAIL: re-applying re-added a removed member"; exit 1; }
# Rollback: only the release's rows go; the pilot row and the original shape come back.
"${PSQL[@]}" -d ie_hoa -f "$HOA_R" >/dev/null 2>&1 || { echo "   FAIL: rollback did not apply"; exit 1; }
"${PSQL[@]}" -d ie_hoa -f "$HOA_R" >/dev/null 2>&1 || { echo "   FAIL: rollback did not re-apply"; exit 1; }
[ "$(hoa_catalog ie_hoa)" = "$hoa_before" ] || { echo "   FAIL: rollback did not restore the audience"; diff <(echo "$hoa_before") <(hoa_catalog ie_hoa); exit 1; }
# Guard: an audience table of another shape stops the migration, changing nothing.
hoa_fresh ie_hoa_guard
"${PSQL[@]}" -d ie_hoa_guard -c "ALTER TABLE public.hpoe_audience ADD COLUMN note text" >/dev/null
hoa_guard_before="$(hoa_catalog ie_hoa_guard)"
if "${PSQL[@]}" -d ie_hoa_guard -f "$HOA_M" >/dev/null 2>&1; then echo "   FAIL: 20261210b applied over an unreviewed audience table"; exit 1; fi
[ "$(hoa_catalog ie_hoa_guard)" = "$hoa_guard_before" ] || { echo "   FAIL: 20261210b changed something when it stopped"; exit 1; }
echo "   ok (fails before; pilot kept as operator; accounts with profiles added, new and claimed ones too; removals stick, also across re-apply; opt-in stays the member's own; guarded; rollback removes only the release's rows)"
echo "HPOE meeting origin question (20261210c)"
HMO_M="$ROOT/supabase/sql/migrations/20261210c_hpoe_meeting_origin.sql"
HMO_R="$ROOT/supabase/sql/rollback/20261210c_hpoe_meeting_origin_rollback.sql"
"${PSQL[@]}" -d postgres -c "CREATE DATABASE ie_hmo" >/dev/null
for f in scripts/tests/fixtures/supabase-minimal-bootstrap.sql scripts/tests/hpoe-collaboration-bootstrap.sql supabase/sql/migrations/20261128_hpoe_collaboration.sql scripts/tests/hpoe-meeting-origin-seed.sql; do
  "${PSQL[@]}" -d ie_hmo -f "$ROOT/$f" >/dev/null
done
# People you met's rule, exactly as 20261210 defines it.
sed -n '/^CREATE OR REPLACE FUNCTION public.nearify_encounter_visible/,/^\$function\$;/p' "$ROOT/supabase/sql/migrations/20261210_nearify_encounter_rules.sql" | "${PSQL[@]}" -d ie_hmo -f - >/dev/null
[ "$("${PSQL[@]}" -d ie_hmo -At -c "SELECT md5(pg_get_functiondef('public.nearify_encounter_visible(uuid,uuid)'::regprocedure))")" = "81004059d506f7152e1374c1db523c3b" ] || { echo "   FAIL: nearify_encounter_visible differs from production"; exit 1; }
hmo_catalog() { "${PSQL[@]}" -d ie_hmo -At -c "SELECT 'fn ' || coalesce(string_agg(proname || ':' || md5(pg_get_functiondef(oid)), ',' ORDER BY proname), '') FROM pg_proc WHERE pronamespace = 'public'::regnamespace UNION ALL SELECT 'tables ' || string_agg(tablename, ',' ORDER BY tablename) FROM pg_tables WHERE schemaname = 'public' ORDER BY 1"; }
if "${PSQL[@]}" -d ie_hmo -f "$ROOT/scripts/tests/hpoe-meeting-origin-db.sql" >/dev/null 2>&1; then echo "   FAIL: meeting-origin test passed before 20261210c"; exit 1; fi
hmo_before="$(hmo_catalog)"
"${PSQL[@]}" -d ie_hmo -f "$HMO_M" >/dev/null 2>&1 || { echo "   FAIL: 20261210c did not apply"; exit 1; }
"${PSQL[@]}" -d ie_hmo -f "$HMO_M" >/dev/null 2>&1 || { echo "   FAIL: 20261210c did not re-apply"; exit 1; }
out="$("${PSQL[@]}" -d ie_hmo -f "$ROOT/scripts/tests/hpoe-meeting-origin-db.sql" 2>&1)" || { echo "   FAIL: meeting-origin test"; echo "$out" | tail -3; exit 1; }
"${PSQL[@]}" -d ie_hmo -f "$HMO_R" >/dev/null 2>&1 && "${PSQL[@]}" -d ie_hmo -f "$HMO_R" >/dev/null 2>&1 || { echo "   FAIL: rollback did not apply twice"; exit 1; }
[ "$(hmo_catalog)" = "$hmo_before" ] || { echo "   FAIL: rollback did not restore the catalog"; exit 1; }
echo "   ok (fails before; asked only after both confirm, when they met at an event beforehand, under People you met's rule (production's helper, byte for byte); answers private and tied to the event asked about, changeable, only for questions asked; no direct access; choices and removals apply at once; cascades; exact rollback)"
echo "database checks passed"

echo "HPE private consent and outcome authorization"
"${PSQL[@]}" -d postgres -c "CREATE DATABASE ie_hpe" >/dev/null
"${PSQL[@]}" -d ie_hpe -f "$ROOT/scripts/tests/fixtures/supabase-minimal-bootstrap.sql" >/dev/null
"${PSQL[@]}" -d ie_hpe -c "CREATE TABLE auth.users(id uuid PRIMARY KEY)" >/dev/null
for f in supabase/sql/migrations/20261126_hpe_private_consent.sql supabase/sql/migrations/20261127_hpe_explicit_consent_identity.sql scripts/tests/hpe-private-consent-db.sql supabase/sql/rollback/20261127_hpe_explicit_consent_identity_rollback.sql supabase/sql/rollback/20261126_hpe_private_consent_rollback.sql; do
  "${PSQL[@]}" -d ie_hpe -f "$ROOT/$f" >/dev/null
done
echo "   ok (including rollback)"

echo "HPOE voluntary collaboration authorization"
"${PSQL[@]}" -d postgres -c "CREATE DATABASE ie_hpoe" >/dev/null
for f in scripts/tests/fixtures/supabase-minimal-bootstrap.sql scripts/tests/hpoe-collaboration-bootstrap.sql supabase/sql/migrations/20261128_hpoe_collaboration.sql supabase/sql/migrations/20261201_hpoe_reusable_outcomes.sql scripts/tests/hpoe-collaboration-db.sql supabase/sql/migrations/20261202_hpoe_outcome_transfer.sql scripts/tests/hpoe-outcome-transfer-db.sql supabase/sql/migrations/20261203_hpoe_follow_on_invitation.sql scripts/tests/hpoe-follow-on-db.sql scripts/tests/hpoe-propagation-graph-db.sql supabase/sql/migrations/20261204_hpoe_discovery_inputs.sql scripts/tests/hpoe-discovery-input-db.sql supabase/sql/migrations/20261205_hpoe_experience_foundation.sql scripts/tests/hpoe-experience-foundation-db.sql supabase/sql/rollback/20261205_hpoe_experience_foundation_rollback.sql supabase/sql/rollback/20261204_hpoe_discovery_inputs_rollback.sql supabase/sql/rollback/20261203_hpoe_follow_on_invitation_rollback.sql supabase/sql/rollback/20261202_hpoe_outcome_transfer_rollback.sql supabase/sql/rollback/20261201_hpoe_reusable_outcomes_rollback.sql supabase/sql/rollback/20261128_hpoe_collaboration_rollback.sql; do
  "${PSQL[@]}" -d ie_hpoe -f "$ROOT/$f" >/dev/null
done
echo "   ok (including rollback)"

echo "Collaboration outcome workflow, both participants (real HPOE functions -> real brief engine)"
"${PSQL[@]}" -d postgres -c "CREATE DATABASE ie_hpoe_journey" >/dev/null
HJ=("${PSQL[@]}" -d ie_hpoe_journey)
for f in scripts/tests/fixtures/supabase-minimal-bootstrap.sql scripts/tests/hpoe-collaboration-bootstrap.sql supabase/sql/migrations/20261128_hpoe_collaboration.sql supabase/sql/migrations/20261201_hpoe_reusable_outcomes.sql supabase/sql/migrations/20261202_hpoe_outcome_transfer.sql supabase/sql/migrations/20261203_hpoe_follow_on_invitation.sql supabase/sql/migrations/20261204_hpoe_discovery_inputs.sql supabase/sql/migrations/20261205_hpoe_experience_foundation.sql; do
  "${HJ[@]}" -f "$ROOT/$f" >/dev/null
done
# The functions under test are the ones production runs: their source
# (whitespace-normalized) matches production's, read-only, on 2026-11-30.
hj_sources="$("${HJ[@]}" -At -c "SELECT string_agg(p.proname || ':' || md5(regexp_replace(p.prosrc, '\s+', ' ', 'g')), ' ' ORDER BY p.proname) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('hpoe_advance', 'hpoe_change_reusable_outcome', 'hpoe_invite', 'hpoe_my_collaborations', 'hpoe_my_reusable_outcomes', 'hpoe_status')")"
hj_production="hpoe_advance:a666825735a112b507182086d6c38c70 hpoe_change_reusable_outcome:6e802b2e1b826fc2ed32f34f93e4062c hpoe_invite:b43650696e3c7164b28d03aa0220d8ce hpoe_my_collaborations:88dcd7493fe652e541985c067f5843a4 hpoe_my_reusable_outcomes:00b7b3d19cd6eedea4b0bd54d15d37b2 hpoe_status:23e4651966f5a31d6e2381e1f68cfb87"
[ "$hj_sources" = "$hj_production" ] || { echo "   FAIL: HPOE functions differ from production"; echo "   here:       $hj_sources"; echo "   production: $hj_production"; exit 1; }
hj_snapshots="$WORK/hpoe-outcome-journey.json"
"${HJ[@]}" -At -v snapshot_file="$hj_snapshots" -f "$ROOT/scripts/tests/hpoe-outcome-journey-db.sql" >/dev/null
node "$ROOT/scripts/tests/hpoe-outcome-journey-check.js" "$hj_snapshots" | sed 's/^/   /'
echo "   ok (server refuses: self-acceptance, outsiders, outcomes before joint confirmation, self-confirmation, reuse before confirmation, a second outcome, stale and withdrawn proposals, a mismatched account)"

echo "HPOE synthetic inference quota"
"${PSQL[@]}" -d postgres -c "CREATE DATABASE ie_hpoe_quota" >/dev/null
for f in scripts/tests/fixtures/supabase-minimal-bootstrap.sql scripts/tests/hpoe-collaboration-bootstrap.sql supabase/sql/migrations/20261128_hpoe_collaboration.sql supabase/sql/migrations/20261129_hpoe_generative_limits.sql scripts/tests/hpoe-generation-db.sql; do
  "${PSQL[@]}" -d ie_hpoe_quota -f "$ROOT/$f" >/dev/null
done

QUOTA_PSQL=("${PSQL[@]}" -d ie_hpoe_quota -At)
"${QUOTA_PSQL[@]}" -c 'TRUNCATE public.hpoe_generation_usage'
mapfile -t quota_actors < <("${QUOTA_PSQL[@]}" -c 'SELECT user_id FROM public.hpoe_opt_in ORDER BY user_id')
[[ "${#quota_actors[@]}" == 11 ]]
mkdir "$WORK/quota"
quota_pids=()
for i in "${!quota_actors[@]}"; do
  (
    for attempt in 1 2 3; do
      "${QUOTA_PSQL[@]}" -c "SET ROLE service_role; SELECT public.hpoe_reserve_generation('${quota_actors[i]}')"
    done
  ) >"$WORK/quota/$i" &
  quota_pids+=("$!")
done
for pid in "${quota_pids[@]}"; do wait "$pid"; done
[[ "$(awk '$0=="t" {n++} END {print n+0}' "$WORK"/quota/*)" == 20 ]]
[[ "$("${QUOTA_PSQL[@]}" -c 'SELECT max(requests) FROM public.hpoe_generation_usage')" == 2 ]]
# Preserve an account's existing usage through the cap change and rollback.
"${QUOTA_PSQL[@]}" -c "TRUNCATE public.hpoe_generation_usage;
  INSERT INTO public.hpoe_generation_usage VALUES ((now() AT TIME ZONE 'UTC')::date, '${quota_actors[0]}', 2)" >/dev/null
"${QUOTA_PSQL[@]}" -f "$ROOT/supabase/sql/migrations/20261130_hpoe_pilot_quota_headroom.sql" >/dev/null
for expected in t t f; do
  [[ "$("${QUOTA_PSQL[@]}" -c "SET ROLE service_role; SELECT public.hpoe_reserve_generation('${quota_actors[0]}')")" == "$expected" ]]
done
for i in 1 2 3 4; do
  for attempt in 1 2 3 4; do
    [[ "$("${QUOTA_PSQL[@]}" -c "SET ROLE service_role; SELECT public.hpoe_reserve_generation('${quota_actors[i]}')")" == t ]]
  done
done
[[ "$("${QUOTA_PSQL[@]}" -c "SET ROLE service_role; SELECT public.hpoe_reserve_generation('${quota_actors[5]}')")" == f ]]
"${QUOTA_PSQL[@]}" -f "$ROOT/supabase/sql/rollback/20261130_hpoe_pilot_quota_headroom_rollback.sql" >/dev/null
[[ "$("${QUOTA_PSQL[@]}" -c 'SELECT sum(requests) FROM public.hpoe_generation_usage')" == 20 ]]
"${QUOTA_PSQL[@]}" -c "DELETE FROM public.hpoe_generation_usage WHERE user_id <> '${quota_actors[0]}';
  INSERT INTO public.hpoe_generation_usage VALUES ((now() AT TIME ZONE 'UTC')::date, '${quota_actors[1]}', 2)" >/dev/null
[[ "$("${QUOTA_PSQL[@]}" -c "SET ROLE service_role; SELECT public.hpoe_reserve_generation('${quota_actors[1]}')")" == f ]]
"${QUOTA_PSQL[@]}" -f "$ROOT/supabase/sql/rollback/20261129_hpoe_generative_limits_rollback.sql" >/dev/null
echo "   ok (including concurrent reservations and rollback)"


echo "Explicitly published community-need feed"
"${PSQL[@]}" -d postgres -c "CREATE DATABASE ie_public_needs" >/dev/null
PN=( "${PSQL[@]}" -d ie_public_needs )
"${PN[@]}" -f "$ROOT/scripts/tests/fixtures/public-community-needs-bootstrap.sql" >/dev/null
"${PN[@]}" -f "$ROOT/supabase/sql/migrations/20261201_public_community_needs.sql" >/dev/null
"${PN[@]}" -f "$ROOT/scripts/tests/public-community-needs-db.sql" >/dev/null
"${PN[@]}" -f "$ROOT/supabase/sql/rollback/20261201_public_community_needs_rollback.sql" >/dev/null
echo "   ok (owner-only drafts, explicit publication, public-field allowlist, expiry, withdrawal and rollback)"

echo "CharlestonHacks projects: team claims, opt-in names and messaging (20261208)"
"${PSQL[@]}" -d postgres -c "CREATE DATABASE ie_hackathon_projects" >/dev/null
HP=( "${PSQL[@]}" -d ie_hackathon_projects )
"${HP[@]}" -f "$ROOT/scripts/tests/fixtures/hackathon-projects-bootstrap.sql" >/dev/null
"${HP[@]}" -f "$ROOT/supabase/sql/migrations/20261208_hackathon_projects.sql" >/dev/null
"${HP[@]}" -f "$ROOT/scripts/tests/hackathon-projects-db.sql" >/dev/null
# Parallel requests: one member's 20 simultaneous claims record exactly 10
# attempts, and the last two claimers withdrawing at once unpublishes.
hp_as() { "${HP[@]}" -At -c "BEGIN" -c "SET LOCAL ROLE authenticated" -c "SET LOCAL request.jwt.claim.sub = '$1'" -c "$2" -c "COMMIT"; }
"${HP[@]}" -c "DELETE FROM public.hackathon_claim_attempts" >/dev/null
mkdir -p "$WORK/hp"
hp_pids=()
for i in $(seq 1 20); do
  # Each holds its transaction open briefly, so unlocked attempts would overlap.
  hp_as 10000000-0000-4000-8000-000000000004 "SELECT outcome FROM public.claim_hackathon_project('PARALLEL$i'), pg_sleep(0.3)" >"$WORK/hp/claim$i" 2>&1 &
  hp_pids+=("$!")
done
for pid in "${hp_pids[@]}"; do wait "$pid"; done
[ "$(cat "$WORK"/hp/claim* | grep -c '^invalid$')" = "10" ] && [ "$(cat "$WORK"/hp/claim* | grep -c '^rate_limited$')" = "10" ] \
  || { echo "   FAIL: parallel claims passed the limit"; cat "$WORK"/hp/claim* | sort | uniq -c; exit 1; }
[ "$("${HP[@]}" -At -c "SELECT count(*) FROM public.hackathon_claim_attempts")" = "10" ] || { echo "   FAIL: parallel attempts recorded"; exit 1; }
hp_project="$("${HP[@]}" -At -c "SELECT id FROM public.hackathon_projects WHERE NOT context_only ORDER BY title LIMIT 1 OFFSET 2")"
"${HP[@]}" -c "INSERT INTO public.hackathon_project_claims (project_id, member_id) VALUES
  ('$hp_project', 'a0000000-0000-4000-8000-000000000002'), ('$hp_project', 'a0000000-0000-4000-8000-000000000003');
  UPDATE public.hackathon_projects SET published_at = now() WHERE id = '$hp_project'" >/dev/null
for round in 1 2 3 4 5; do
  "${HP[@]}" -c "INSERT INTO public.hackathon_project_claims (project_id, member_id) VALUES
    ('$hp_project', 'a0000000-0000-4000-8000-000000000002'), ('$hp_project', 'a0000000-0000-4000-8000-000000000003') ON CONFLICT DO NOTHING;
    UPDATE public.hackathon_projects SET published_at = now() WHERE id = '$hp_project'" >/dev/null
  hp_as 10000000-0000-4000-8000-000000000002 "SELECT public.withdraw_hackathon_project_claim('$hp_project')" >/dev/null &
  a=$!
  hp_as 10000000-0000-4000-8000-000000000003 "SELECT public.withdraw_hackathon_project_claim('$hp_project')" >/dev/null &
  b=$!
  wait "$a"; wait "$b"
  [ "$("${HP[@]}" -At -c "SELECT published_at IS NULL FROM public.hackathon_projects WHERE id = '$hp_project'")" = "t" ] \
    || { echo "   FAIL: simultaneous last withdrawals left the project published (round $round)"; exit 1; }
done
"${HP[@]}" -f "$ROOT/supabase/sql/rollback/20261208_hackathon_projects_rollback.sql" >/dev/null
[ "$("${HP[@]}" -At -c "SELECT count(*) FROM pg_class WHERE relname LIKE 'hackathon%'")" = "0" ] \
  || { echo "   FAIL: rollback left hackathon tables"; exit 1; }
"${HP[@]}" -f "$ROOT/supabase/sql/migrations/20261208_hackathon_projects.sql" >/dev/null
echo "   ok (seed unpublished, no direct reads, admin-only codes stored as hashes, claim, rate limit also under parallel requests, opt-in names and messaging, hidden teammates, withdrawal also when simultaneous, revoke, expiry, rollback and reapply)"
echo "Connection counts (20261210d)"
CC_M="$ROOT/supabase/sql/migrations/20261210d_connection_count_definer.sql"
CC_R="$ROOT/supabase/sql/rollback/20261210d_connection_count_definer_rollback.sql"
cc_fresh() {
  "${PSQL[@]}" -d postgres -c "DROP DATABASE IF EXISTS $1" >/dev/null 2>&1
  "${PSQL[@]}" -d postgres -c "CREATE DATABASE $1" >/dev/null
  "${PSQL[@]}" -d "$1" -f "$ROOT/scripts/tests/fixtures/connection-count-prod-baseline.sql" >/dev/null
}
cc_fn() { "${PSQL[@]}" -d "$1" -At -c "SELECT md5(pg_get_functiondef('public.update_connection_count()'::regprocedure)) || ' ' || coalesce(proacl::text, '') FROM pg_proc WHERE oid = 'public.update_connection_count()'::regprocedure"; }
cc_fresh ie_cc
cc_before="$(cc_fn ie_cc)"
[ "${cc_before%% *}" = "5fee53a0c412d26cf235d939e62cd60e" ] || { echo "   FAIL: baseline is not production's function ($cc_before)"; exit 1; }
if "${PSQL[@]}" -d ie_cc -f "$ROOT/scripts/tests/connection-count-db.sql" >/dev/null 2>&1; then echo "   FAIL: connection-count test passed before 20261210d"; exit 1; fi
"${PSQL[@]}" -d ie_cc -f "$CC_M" >/dev/null 2>&1 || { echo "   FAIL: 20261210d did not apply"; exit 1; }
"${PSQL[@]}" -d ie_cc -f "$CC_M" >/dev/null 2>&1 || { echo "   FAIL: 20261210d did not re-apply"; exit 1; }
out="$("${PSQL[@]}" -d ie_cc -f "$ROOT/scripts/tests/connection-count-db.sql" 2>&1)" || { echo "   FAIL: connection-count test"; echo "$out" | tail -3; exit 1; }
# Rollback: the previous function byte for byte, with the same grants.
"${PSQL[@]}" -d ie_cc -f "$CC_R" >/dev/null 2>&1 || { echo "   FAIL: rollback did not apply"; exit 1; }
"${PSQL[@]}" -d ie_cc -f "$CC_R" >/dev/null 2>&1 || { echo "   FAIL: rollback did not re-apply"; exit 1; }
[ "$(cc_fn ie_cc)" = "$cc_before" ] || { echo "   FAIL: rollback did not restore the function ($(cc_fn ie_cc))"; exit 1; }
# Guard: an unreviewed function stops the migration, changing nothing.
cc_fresh ie_cc_guard
"${PSQL[@]}" -d ie_cc_guard -c "CREATE OR REPLACE FUNCTION public.update_connection_count() RETURNS trigger LANGUAGE plpgsql AS \$\$ BEGIN RETURN NULL; END \$\$" >/dev/null
cc_guard_before="$(cc_fn ie_cc_guard)"
if "${PSQL[@]}" -d ie_cc_guard -f "$CC_M" >/dev/null 2>&1; then echo "   FAIL: 20261210d applied over an unreviewed function"; exit 1; fi
[ "$(cc_fn ie_cc_guard)" = "$cc_guard_before" ] || { echo "   FAIL: 20261210d changed something when it stopped"; exit 1; }
echo "   ok (fails before; baseline is production's function; drifted counts fixed and others untouched; accepting and removing update both members as either member; no direct writes; not executable by members; guarded; rollback byte-exact)"
