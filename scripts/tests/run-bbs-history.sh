# PR 1A. Sourced only by run-db-tests.sh inside its disposable cluster.
# Run from the repository root with PostgreSQL tools (including pg_dump
# and pg_restore) on PATH: bash scripts/tests/run-db-tests.sh
# This models the desired contract on a synthetic table. It does not test
# a deployed policy, a migration, Supabase Auth or Realtime.
set -euo pipefail
[[ "${BASH_SOURCE[0]}" != "$0" ]] || { echo 'Use run-db-tests.sh'; exit 1; }
[[ "$PORT" =~ ^[0-9]+$ && -f "$WORK/data/postmaster.pid" ]]
[[ "$("${PSQL[@]}" -d postgres -Atc 'SHOW data_directory')" == "$WORK/data" ]]

echo 'BBS history: synthetic access and restore'
for db in ie_bbs_fixture ie_bbs_restore; do
  "${PSQL[@]}" -d postgres -c "CREATE DATABASE $db"
done
fixture=("${PSQL[@]}" -d ie_bbs_fixture)
"${fixture[@]}" -f "$ROOT/scripts/tests/fixtures/supabase-minimal-bootstrap.sql"
"${fixture[@]}" <<'SQL'
ALTER TABLE community ADD COLUMN is_disabled boolean DEFAULT false;
ALTER TABLE community ADD COLUMN user_role text DEFAULT 'Member';
INSERT INTO community (id, user_id, name, is_disabled, user_role)
SELECT md5('profile-' || n)::uuid, md5('auth-' || n)::uuid,
       'Person ' || n, n = 2, CASE WHEN n = 3 THEN 'Admin' ELSE 'Member' END
FROM generate_series(1,3) n;

CREATE TABLE synthetic_history (
  id bigint PRIMARY KEY, created_at timestamptz, username text, text text,
  user_id uuid, channel_id uuid, reply_to_id bigint
);
INSERT INTO synthetic_history
SELECT n, timestamptz '2001-01-01 00:00+00' + (n / 2) * interval '1 microsecond',
       CASE WHEN n = 1 THEN NULL ELSE 'Label ' || (n % 5) END,
       'Synthetic ' || n || E'|\n', CASE WHEN n > 141 THEN md5('auth-1')::uuid END,
       NULL, NULL
FROM generate_series(1,147) n;

-- Fixture privileges allow row filtering itself to be tested under both roles.
GRANT SELECT ON synthetic_history TO anon, authenticated;
GRANT INSERT, DELETE ON synthetic_history TO authenticated;
ALTER TABLE synthetic_history ENABLE ROW LEVEL SECURITY;
SQL

# One ordered SHA-256 per record. JSON arrays distinguish null, empty text,
# field boundaries and embedded newlines. Run as fixture owner to see ALL rows.
history_digest() {
  "${PSQL[@]}" -d "$1" -At <<'SQL'
SET timezone = 'UTC';
SELECT id, encode(sha256(convert_to(json_build_array(
  id, created_at, username, text, user_id, channel_id, reply_to_id
)::text, 'UTF8')), 'hex') FROM synthetic_history ORDER BY id;
SQL
}
history_digest ie_bbs_fixture > "$WORK/before"
[[ $(wc -l < "$WORK/before") -eq 147 ]]

"${fixture[@]}" <<'SQL'
-- Test double only. Exercise PostgreSQL's actual permissive policy composition.
CREATE POLICY fixture_read ON synthetic_history FOR SELECT TO authenticated
USING (channel_id IS NULL AND EXISTS (
  SELECT FROM community WHERE user_id = auth.uid() AND NOT is_disabled
));
CREATE POLICY fixture_write ON synthetic_history FOR INSERT TO authenticated
WITH CHECK (channel_id IS NULL AND user_id = auth.uid() AND EXISTS (
  SELECT FROM community c WHERE c.user_id = auth.uid() AND NOT c.is_disabled
  AND c.name = synthetic_history.username
));
CREATE POLICY fixture_remove ON synthetic_history FOR DELETE TO authenticated
USING (EXISTS (
  SELECT FROM community WHERE user_id = auth.uid() AND NOT is_disabled AND user_role = 'Admin'
));
SQL

# Transaction-local sentinel and write probes never become part of the dump.
history_matrix() {
  "${PSQL[@]}" -d "$1" -v mutation="$2" <<'SQL'
BEGIN;
INSERT INTO synthetic_history (id, channel_id) VALUES (148, md5('restricted')::uuid);
:mutation
SET LOCAL ROLE anon;
DO $$ BEGIN
  IF EXISTS (SELECT FROM synthetic_history) THEN RAISE EXCEPTION 'anonymous read'; END IF;
  BEGIN
    INSERT INTO synthetic_history(id) VALUES (149);
    RAISE EXCEPTION 'anonymous write';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  n int;
  uid uuid;
  visible int;
  removed int;
BEGIN
  -- Disabled, profileless, active, admin. Denials run before positive checks.
  FOREACH n IN ARRAY ARRAY[2,4,1,3] LOOP
    uid := md5('auth-' || n)::uuid;
    PERFORM set_config('request.jwt.claim.sub', uid::text, true);
    SELECT count(*) INTO visible FROM synthetic_history;
    IF n IN (2,4) AND visible <> 0 THEN
      RAISE EXCEPTION 'BBS denied role read fixture %', n;
    END IF;
    IF n IN (1,3) AND (visible <> 147 OR
       (SELECT count(*) FROM synthetic_history WHERE user_id IS NULL AND channel_id IS NULL) <> 141
       OR EXISTS (SELECT FROM synthetic_history WHERE id = 148)) THEN
      RAISE EXCEPTION 'wrong member history for fixture %', n;
    END IF;
    BEGIN
      INSERT INTO synthetic_history(id,user_id,username) VALUES (149+n,uid,'Person ' || n);
      IF n IN (2,4) THEN RAISE EXCEPTION 'unexpected write %', n; END IF;
      RAISE SQLSTATE 'Z0001'; -- undo successful insert before next role
    EXCEPTION WHEN SQLSTATE 'Z0001' THEN NULL;
              WHEN insufficient_privilege THEN
      IF n IN (1,3) THEN RAISE; END IF;
    END;
    DELETE FROM synthetic_history WHERE id = 1;
    GET DIAGNOSTICS removed = ROW_COUNT;
    IF removed <> (CASE WHEN n = 3 THEN 1 ELSE 0 END) THEN
      RAISE EXCEPTION 'unexpected delete count %', removed;
    END IF;
    IF n = 1 THEN
      BEGIN
        INSERT INTO synthetic_history(id,user_id,username) VALUES (160,md5('auth-3')::uuid,'Person 3');
        RAISE EXCEPTION 'false attribution accepted';
      EXCEPTION WHEN insufficient_privilege THEN NULL;
      END;
    END IF;
  END LOOP;
END $$;
ROLLBACK;
SQL
}

history_matrix ie_bbs_fixture ''
for op in SELECT ALL; do
  if history_matrix ie_bbs_fixture "CREATE POLICY extra ON synthetic_history FOR $op TO authenticated USING (true);" >"$WORK/control" 2>&1; then
    echo "FAIL: extra $op policy went undetected"
    exit 1
  fi
  grep -Fq 'BBS denied role read fixture 2' "$WORK/control" || { cat "$WORK/control"; exit 1; }
  echo "   detected permissive $op"
done
history_digest ie_bbs_fixture > "$WORK/after"
cmp "$WORK/before" "$WORK/after"

local_pg=(-h 127.0.0.1 -p "$PORT" -U postgres)
pg_dump "${local_pg[@]}" -Fc -f "$WORK/history.dump" ie_bbs_fixture
pg_restore "${local_pg[@]}" --exit-on-error -d ie_bbs_restore "$WORK/history.dump"
history_matrix ie_bbs_restore ''
history_digest ie_bbs_restore > "$WORK/restored"
cmp "$WORK/before" "$WORK/restored"
echo '   ok: five roles before and after restore, 147 identical seven-field digests'
