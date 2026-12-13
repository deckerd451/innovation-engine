# PR 1A. Sourced only by run-db-tests.sh inside its disposable cluster.
# Run from the repository root with PostgreSQL tools (including pg_dump
# and pg_restore) on PATH: bash scripts/tests/run-db-tests.sh
# Runs the actual 1C files on synthetic data. Auth and private helpers are local doubles.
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
"${fixture[@]}" -f "$ROOT/scripts/tests/fixtures/bbs-member-baseline.sql"
# Extract only the reviewed table, identity, RLS policy and client grant statements.
schema="$ROOT/supabase/sql/reference/buildspace_schema.sql"
sed -n '/^CREATE TABLE public.bbs_messages (/,/^);/p
        /^ALTER TABLE public.bbs_messages ALTER COLUMN id ADD GENERATED/,/^);/p
        /^ALTER TABLE public.bbs_messages ENABLE ROW LEVEL SECURITY;/p
        /^GRANT .* ON TABLE public\.bbs_messages TO \(authenticated\|anon\);$/p
        /^CREATE POLICY bbs_messages_.* ON public.bbs_messages FOR /p' "$schema" |
  "${fixture[@]}"
"${fixture[@]}" -f "$ROOT/supabase/sql/migrations/20261115d_privacy_presence_bbs.sql"
"${fixture[@]}" <<'SQL'
ALTER TABLE bbs_messages ADD PRIMARY KEY (id);
INSERT INTO bbs_messages (id,created_at,username,text,user_id,channel_id,reply_to_id)
OVERRIDING SYSTEM VALUE
SELECT n, timestamptz '2001-01-01 00:00+00' + (n / 2) * interval '1 microsecond',
       CASE WHEN n = 1 THEN NULL ELSE 'Label ' || (n % 5) END,
       'Synthetic ' || n || E'|\n', CASE WHEN n > 141 THEN md5('auth-1')::uuid END,
       NULL, NULL
FROM generate_series(1,147) n;

-- Reserve generated IDs above the historical rows and channel sentinel.
GRANT SELECT ON bbs_messages TO anon, authenticated;
ALTER TABLE bbs_messages ALTER COLUMN id RESTART WITH 1000;
GRANT INSERT (user_id, username, text), DELETE ON bbs_messages TO authenticated;
SQL

# One ordered SHA-256 per record. JSON arrays distinguish null, empty text,
# field boundaries and embedded newlines. Run as fixture owner to see ALL rows.
history_digest() {
  "${PSQL[@]}" -d "$1" -At <<'SQL'
SET timezone = 'UTC';
SELECT id, encode(sha256(convert_to(json_build_array(
  id, created_at, username, text, user_id, channel_id, reply_to_id
)::text, 'UTF8')), 'hex') FROM bbs_messages ORDER BY id;
SQL
}
history_digest ie_bbs_fixture > "$WORK/before"
[[ $(wc -l < "$WORK/before") -eq 147 ]]

# Transaction-local sentinel and write probes never become part of the dump.
history_matrix() {
  "${PSQL[@]}" -d "$1" -v mutation="$2" <<'SQL'
BEGIN;
INSERT INTO bbs_messages (id, channel_id, text) OVERRIDING SYSTEM VALUE VALUES (148, md5('restricted')::uuid, 'sentinel');
:mutation
SET LOCAL ROLE anon;
DO $$ BEGIN
  IF EXISTS (SELECT FROM bbs_messages) THEN RAISE EXCEPTION 'anonymous read'; END IF;
  BEGIN
    INSERT INTO bbs_messages(text) VALUES ('anonymous');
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
  invalid text;
BEGIN
  -- Disabled, profileless, active, admin. Denials run before positive checks.
  FOREACH n IN ARRAY ARRAY[2,4,1,3] LOOP
    uid := md5('auth-' || n)::uuid;
    PERFORM set_config('request.jwt.claim.sub', uid::text, true);
    SELECT count(*) INTO visible FROM bbs_messages;
    IF n IN (2,4) AND visible <> 0 THEN
      RAISE EXCEPTION 'BBS denied role read fixture %', n;
    END IF;
    IF n IN (1,3) AND (visible <> 147 OR
       (SELECT count(*) FROM bbs_messages WHERE user_id IS NULL AND channel_id IS NULL) <> 141
       OR EXISTS (SELECT FROM bbs_messages WHERE id = 148)) THEN
      RAISE EXCEPTION 'wrong member history for fixture %', n;
    END IF;
    BEGIN
      INSERT INTO bbs_messages(text,user_id,username) VALUES ('probe',uid,'Person ' || n);
      IF n IN (2,4) THEN RAISE EXCEPTION 'unexpected write %', n; END IF;
      RAISE SQLSTATE 'Z0001'; -- undo successful insert before next role
    EXCEPTION
      WHEN SQLSTATE 'Z0001' THEN NULL;
      WHEN insufficient_privilege THEN
        IF n IN (1,3) THEN RAISE; END IF;
    END;
    DELETE FROM bbs_messages WHERE id = 1;
    GET DIAGNOSTICS removed = ROW_COUNT;
    IF removed <> (CASE WHEN n = 3 THEN 1 ELSE 0 END) THEN
      RAISE EXCEPTION 'unexpected delete count %', removed;
    END IF;
    IF n = 1 THEN
      FOREACH invalid IN ARRAY ARRAY['   ', repeat('x',501)] LOOP
        BEGIN
          INSERT INTO bbs_messages(text,user_id,username) VALUES (invalid,uid,'Person 1');
          RAISE EXCEPTION 'invalid length accepted';
        EXCEPTION WHEN insufficient_privilege THEN NULL;
        END;
      END LOOP;
      BEGIN
        INSERT INTO bbs_messages(text,user_id,username) VALUES ('probe',uid,'Person 3');
        RAISE EXCEPTION 'false label accepted';
      EXCEPTION WHEN insufficient_privilege THEN NULL;
      END;
      BEGIN
        INSERT INTO bbs_messages(text,user_id,username) VALUES ('probe',md5('auth-3')::uuid,'Person 3');
        RAISE EXCEPTION 'false attribution accepted';
      EXCEPTION WHEN insufficient_privilege THEN NULL;
      END;
    END IF;
  END LOOP;
END $$;
ROLLBACK;
SQL
}

migration="$ROOT/supabase/sql/migrations/20261213_bbs_member_history.sql"
rollback="$ROOT/supabase/sql/rollback/20261213_bbs_member_history_rollback.sql"
# Preserve the ACLs, column grants and write/moderation policies exactly.
write_contract() {
  "${PSQL[@]}" -d "$1" -At <<'SQL'
SELECT relacl FROM pg_class WHERE oid = 'public.bbs_messages'::regclass;
SELECT attname, attacl FROM pg_attribute WHERE attrelid = 'public.bbs_messages'::regclass ORDER BY attnum;
SELECT policyname, roles, cmd, qual, with_check FROM pg_policies
WHERE schemaname='public' AND tablename='bbs_messages' AND cmd <> 'SELECT' AND permissive='PERMISSIVE' ORDER BY policyname;
SQL
}
write_contract ie_bbs_fixture > "$WORK/contract"

# Prove the old authenticated-only rule fails the same matrix.
if history_matrix ie_bbs_fixture '' >"$WORK/control" 2>&1; then
  echo 'FAIL: old read policy passed'; exit 1
fi
grep -Fq 'BBS denied role read fixture 2' "$WORK/control" || { cat "$WORK/control"; exit 1; }

expect_guard() {
  local file="$1" reason="$2" before
  before=$("${fixture[@]}" -Atc "SELECT md5(string_agg(p::text, ',' ORDER BY policyname)) FROM pg_policies p WHERE tablename='bbs_messages'")
  if "${fixture[@]}" -f "$file" >"$WORK/control" 2>&1; then
    echo "FAIL: expected $reason"; exit 1
  fi
  grep -Fq "$reason" "$WORK/control" || { cat "$WORK/control"; exit 1; }
  [[ "$before" == "$("${fixture[@]}" -Atc "SELECT md5(string_agg(p::text, ',' ORDER BY policyname)) FROM pg_policies p WHERE tablename='bbs_messages'")" ]]
}

for op in SELECT ALL; do
  "${fixture[@]}" -c "CREATE POLICY extra ON bbs_messages FOR $op TO authenticated USING (true)"
  expect_guard "$migration" 'Unexpected BBS policy set'
  "${fixture[@]}" -c 'DROP POLICY extra ON bbs_messages'
done
"${fixture[@]}" -c 'GRANT INSERT(channel_id) ON bbs_messages TO authenticated'
expect_guard "$migration" 'Unexpected BBS grants'
"${fixture[@]}" -c 'REVOKE INSERT(channel_id) ON bbs_messages FROM authenticated'
"${fixture[@]}" -c "INSERT INTO bbs_messages(text,channel_id) VALUES ('restricted',gen_random_uuid())"
expect_guard "$migration" 'Review existing channel history'
"${fixture[@]}" -c 'DELETE FROM bbs_messages WHERE channel_id IS NOT NULL'
"${fixture[@]}" -f "$migration" -f "$migration"
write_contract ie_bbs_fixture | cmp "$WORK/contract" -

history_matrix ie_bbs_fixture ''
for op in SELECT ALL; do
  if history_matrix ie_bbs_fixture "CREATE POLICY extra ON bbs_messages FOR $op TO authenticated USING (true);" >"$WORK/control" 2>&1; then
    echo "FAIL: extra $op policy went undetected"
    exit 1
  fi
  grep -Fq 'wrong member history for fixture 1' "$WORK/control" || { cat "$WORK/control"; exit 1; }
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

# Each incomplete state denies reads and blind posts, including a legacy admin.
"${fixture[@]}" <<'SQL'
BEGIN;
DO $$
DECLARE n int; v int; uid uuid;
BEGIN
  FOREACH n IN ARRAY ARRAY[1,3] LOOP
    uid := md5('auth-' || n)::uuid;
    PERFORM set_config('request.jwt.claim.sub',uid::text,true);
    FOR v IN 1..5 LOOP
      UPDATE public.community SET onboarding_completed = CASE WHEN v=4 THEN NULL ELSE v<>1 END,
        profile_completed = CASE WHEN v=5 THEN NULL ELSE v<>2 END,
        name = CASE WHEN v=3 THEN U&'\00a0\feff' ELSE 'Person ' || n END WHERE user_id=uid;
      SET LOCAL ROLE authenticated;
      IF EXISTS (SELECT FROM public.bbs_messages) THEN RAISE EXCEPTION 'incomplete read'; END IF;
      BEGIN
        INSERT INTO public.bbs_messages(user_id,username,text)
        VALUES (uid,private.current_active_community_name(),'probe');
        RAISE EXCEPTION 'incomplete insert';
      EXCEPTION WHEN insufficient_privilege THEN NULL;
      END;
      RESET ROLE;
    END LOOP;
  END LOOP;
END $$;
ROLLBACK;
SQL

# Onboarding and loss of membership should affect the next statement.
"${fixture[@]}" <<'SQL'
BEGIN;
INSERT INTO community(id,user_id,name) VALUES (md5('profile-4')::uuid,md5('auth-4')::uuid,'Person 4');
UPDATE community SET onboarding_completed=true,profile_completed=true WHERE user_id=md5('auth-4')::uuid;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  PERFORM set_config('request.jwt.claim.sub',md5('auth-4')::uuid::text,true);
  IF (SELECT count(*) FROM bbs_messages) <> 147 THEN RAISE EXCEPTION 'onboarding failed'; END IF;
END $$;
RESET ROLE;
UPDATE community SET is_disabled=true WHERE user_id=md5('auth-4')::uuid;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  IF EXISTS (SELECT FROM bbs_messages) THEN RAISE EXCEPTION 'disabled reader'; END IF;
END $$;
ROLLBACK;
SQL

"${fixture[@]}" -c 'CREATE POLICY conflict ON bbs_messages FOR ALL TO authenticated USING (true)'
expect_guard "$rollback" 'Cannot safely close BBS reads'
"${fixture[@]}" -c 'DROP POLICY conflict ON bbs_messages'
"${fixture[@]}" -f "$rollback" -f "$rollback"
"${fixture[@]}" <<'SQL'
SET ROLE anon;
DO $$ BEGIN
  IF EXISTS (SELECT FROM bbs_messages) THEN RAISE EXCEPTION 'rollback exposed anonymous history'; END IF;
END $$;
SET ROLE authenticated;
DO $$ BEGIN
  FOR n IN 1..4 LOOP
    PERFORM set_config('request.jwt.claim.sub',md5('auth-' || n)::uuid::text,true);
    IF EXISTS (SELECT FROM bbs_messages) THEN RAISE EXCEPTION 'rollback exposed history'; END IF;
  END LOOP;
END $$;
SQL
write_contract ie_bbs_fixture | cmp "$WORK/contract" -
history_digest ie_bbs_fixture | cmp "$WORK/before" -
"${fixture[@]}" -f "$migration"
history_matrix ie_bbs_fixture ''
write_contract ie_bbs_fixture | cmp "$WORK/contract" -
history_digest ie_bbs_fixture | cmp "$WORK/before" -
echo '   ok: migration guards, onboarding, disablement, closed rollback, reapply and unchanged ACLs'

# Independent emergency controls. Use a disposable BYPASSRLS writer and
# confirm writes are otherwise possible before asserting the pause.
pause="$ROOT/supabase/sql/operations/bbs_pause.sql"
resume="$ROOT/supabase/sql/operations/bbs_resume.sql"
"${fixture[@]}" <<'SQL'
CREATE ROLE bbs_fixture_writer NOLOGIN BYPASSRLS;
GRANT ALL ON public.bbs_messages TO bbs_fixture_writer;
BEGIN;
SET LOCAL ROLE bbs_fixture_writer;
DELETE FROM public.bbs_messages WHERE id = 1;
DO $$ BEGIN
  IF (SELECT count(*) FROM public.bbs_messages) <> 146 THEN RAISE EXCEPTION 'bad control'; END IF;
END $$;
ROLLBACK;
CREATE POLICY conflict ON public.bbs_messages FOR SELECT TO authenticated USING (true);
SQL
"${fixture[@]}" -f "$pause"
expect_guard "$rollback" 'Cannot safely close BBS reads'
expect_guard "$resume" 'Refusing BBS resume'
expect_guard "$pause" 'already exists'
"${fixture[@]}" -c 'DROP POLICY conflict ON public.bbs_messages'

paused_matrix() {
  "${fixture[@]}" -v expected="$1" <<'SQL'
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('bbs.expected', :'expected', true) IS NOT NULL;
DO $$ BEGIN
  PERFORM set_config('request.jwt.claim.sub',md5('auth-1')::uuid::text,true);
  IF (SELECT count(*) FROM public.bbs_messages) <> current_setting('bbs.expected')::int THEN
    RAISE EXCEPTION 'unexpected member read state';
  END IF;
  BEGIN
    INSERT INTO public.bbs_messages(user_id,username,text) VALUES (md5('auth-1')::uuid,'Person 1','probe');
    RAISE EXCEPTION 'member wrote';
  EXCEPTION WHEN SQLSTATE 'P5501' THEN NULL;
  END;
  PERFORM set_config('request.jwt.claim.sub',md5('auth-3')::uuid::text,true);
  IF (SELECT count(*) FROM public.bbs_messages) <> current_setting('bbs.expected')::int THEN
    RAISE EXCEPTION 'unexpected admin read state';
  END IF;
  BEGIN
    DELETE FROM public.bbs_messages WHERE id=1;
    RAISE EXCEPTION 'admin deleted';
  EXCEPTION WHEN SQLSTATE 'P5501' THEN NULL;
  END;
END $$;
RESET ROLE;
SET LOCAL session_replication_role = replica;
SET LOCAL ROLE bbs_fixture_writer;
DO $$
DECLARE op text;
BEGIN
  FOREACH op IN ARRAY ARRAY['INSERT INTO public.bbs_messages(text) VALUES (''probe'')',
    'UPDATE public.bbs_messages SET text=''probe''', 'DELETE FROM public.bbs_messages',
    'TRUNCATE public.bbs_messages'] LOOP
    BEGIN
      EXECUTE op;
      RAISE EXCEPTION 'privileged write allowed';
    EXCEPTION WHEN SQLSTATE 'P5501' THEN NULL;
    END;
  END LOOP;
END $$;
ROLLBACK;
SQL
  history_digest ie_bbs_fixture | cmp "$WORK/before" -
}
paused_matrix 147
"${fixture[@]}" -f "$rollback"
expect_guard "$resume" 'Refusing BBS resume'
paused_matrix 0
"${fixture[@]}" -f "$migration"
"${fixture[@]}" -c 'GRANT UPDATE ON public.bbs_messages TO authenticated'
expect_guard "$resume" 'Unexpected BBS grants'
"${fixture[@]}" -c 'REVOKE UPDATE ON public.bbs_messages FROM authenticated'
paused_matrix 147
"${fixture[@]}" -f "$resume"
"${fixture[@]}" -c 'REVOKE ALL ON public.bbs_messages FROM bbs_fixture_writer'
history_matrix ie_bbs_fixture ''
write_contract ie_bbs_fixture | cmp "$WORK/contract" -
history_digest ie_bbs_fixture | cmp "$WORK/before" -
"${fixture[@]}" -f "$pause"
"${fixture[@]}" -c "GRANT ALL ON public.bbs_messages TO bbs_fixture_writer"
"${fixture[@]}" -c 'ALTER POLICY bbs_complete_read ON public.bbs_messages USING (true)'
expect_guard "$resume" 'Unexpected BBS completion policies'
expect_guard "$migration" 'Unexpected BBS completion policies'
"${fixture[@]}" -f "$rollback"
paused_matrix 0
"${fixture[@]}" -c "REVOKE ALL ON public.bbs_messages FROM bbs_fixture_writer; DROP ROLE bbs_fixture_writer"
echo '   ok: write pause, independent read closure, drift refusal, privileged denial and guarded recovery'
