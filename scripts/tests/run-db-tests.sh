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
echo "Project and connection rules identify members by account id"
"${PSQL[@]}" -d postgres -c "CREATE DATABASE ie_member_identity" >/dev/null
MI=("${PSQL[@]}" -d ie_member_identity)
# Roles are cluster-wide and earlier suites create service_role without
# BYPASSRLS; production's service_role bypasses RLS (as the authorization
# baselines declare). Match production for this block, then restore.
mi_bypass="$("${PSQL[@]}" -d postgres -At -c "SELECT rolbypassrls FROM pg_roles WHERE rolname = 'service_role'")"
"${PSQL[@]}" -d postgres -c "ALTER ROLE service_role BYPASSRLS" >/dev/null
for f in scripts/tests/fixtures/notification-connection-prod-baseline.sql scripts/tests/fixtures/membership-edge-prod-baseline.sql \
  scripts/tests/fixtures/nearify-peers-prod-baseline.sql scripts/tests/fixtures/authz-test-helpers.sql \
  supabase/sql/migrations/20261013_notification_connection_authz.sql supabase/sql/migrations/20261013b_membership_and_proximity_authz.sql \
  supabase/sql/migrations/20261028_nearify_peers_hidden_members.sql scripts/tests/fixtures/member-identity-live-projects.sql; do
  "${MI[@]}" -f "$ROOT/$f" >/dev/null 2>&1 || { echo "   FAIL: could not apply $f"; exit 1; }
done
mi_rules() { "${MI[@]}" -At -c "SELECT string_agg(tablename || '|' || policyname || '|' || cmd || '|' || array_to_string(roles, ',') || '|' || coalesce(qual, '') || '|' || coalesce(with_check, ''), E'\n' ORDER BY tablename, policyname) FROM pg_policies WHERE tablename IN ('projects', 'connections')"; }
if out="$("${MI[@]}" -f "$ROOT/scripts/tests/member-identity-db.sql" 2>&1)"; then
  echo "   FAIL: member-identity-db.sql passed before the migration"; exit 1; fi
echo "   expected failure before the migration: $(grep -m1 -oE 'FAILED: [^(]*' <<<"$out")"
before="$(mi_rules)"
"${MI[@]}" -f "$ROOT/supabase/sql/migrations/20261129f_member_identity_by_account.sql" >/dev/null
"${MI[@]}" -f "$ROOT/supabase/sql/migrations/20261129f_member_identity_by_account.sql" >/dev/null
for t in member-identity-db.sql connection-authz-db.sql membership-authz-db.sql notification-authz-db.sql; do
  out="$("${MI[@]}" -f "$ROOT/scripts/tests/$t" 2>&1)" || { echo "   FAIL: $t after the migration"; echo "$out" | tail -3; exit 1; }
done
"${MI[@]}" -f "$ROOT/supabase/sql/rollback/20261129f_member_identity_by_account_rollback.sql" >/dev/null
[ "$(mi_rules)" = "$before" ] || { echo "   FAIL: rollback did not restore the eight rules exactly"; diff <(echo "$before") <(mi_rules) | head; exit 1; }
[ "$mi_bypass" = "t" ] || "${PSQL[@]}" -d postgres -c "ALTER ROLE service_role NOBYPASSRLS" >/dev/null
echo "   ok (misidentification reproduced and closed, idempotent, existing connection/membership/notification suites pass, rollback exact)"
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
