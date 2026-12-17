#!/bin/bash
set -euo pipefail
[[ $# == 0 && $PWD == /lab && $EUID != 0 && ! -e /lab/source && ! -e /lab/target ]]
[[ ! -e /lab/fixture.dump && ! -e /lab/manifest ]]
unset PGHOSTADDR PGPASSWORD PGSERVICE PGSERVICEFILE PGOPTIONS PGDATA
export PATH=/nix/var/nix/profiles/default/bin:/usr/bin:/bin
export LC_ALL=C HOME=/lab PGHOST=/lab/socket PGUSER=postgres PGPORT=57432 PGDATABASE=postgres
export PGPASSFILE=/lab/absent PGCONNECT_TIMEOUT=3
umask 077
mkdir "$PGHOST"
[[ $(postgres -V) == *' 17.6' && $(uname -m) == x86_64 ]]
for lib in pg_stat_statements pgaudit plpgsql plpgsql_check pg_cron pg_net pgsodium auto_explain pg_tle plan_filter supabase_vault; do
  test -f "/nix/var/nix/profiles/default/lib/$lib.so"
done
pre=pg_stat_statements,pgaudit,plpgsql,plpgsql_check,pg_net,auto_explain,plan_filter
PSQL=(psql -Xqw -v ON_ERROR_STOP=1)
q() { "${PSQL[@]}" -At "$@"; }
stop() { if [[ -f "$cluster/postmaster.pid" ]]; then pg_ctl -D "$cluster" -m fast -w stop; fi; }
trap stop EXIT
# No production option. An unqualified target always remains blocked.
security() {
  q -c "SELECT 1/((count(*)=0)::int) FROM pg_stat_activity WHERE backend_type NOT IN ('client backend','checkpointer','background writer','walwriter','archiver','autovacuum launcher','logical replication launcher')"
}
roles() {
  q -f scripts/tests/recovery/roles.sql
}
start() {
  cluster=/lab/$1
  initdb -D "$cluster" -U postgres -A trust -E UTF8 --locale=en_US.UTF-8 --locale-provider=icu --icu-locale=en-US >/dev/null
  pg_ctl -D "$cluster" -l "$cluster.log" -w -o "-h '' -k /lab/socket -p 57432 -c shared_preload_libraries=$pre -c pg_net.database_name=lab_disabled -c max_worker_processes=0 -c autovacuum=off" start
  [[ $(q -c "SELECT inet_server_addr() IS NULL AND current_setting('listen_addresses')='' AND current_setting('data_directory')='$cluster'") == t ]]
  security
  grep -q "Up to 0 background workers" "$cluster.log"
  [[ $(q -c 'SHOW shared_preload_libraries') == "$pre" ]]
  q -c "SELECT version(),datlocprovider,datlocale,datcollate,datctype,datcollversion,pg_database_collation_actual_version(oid) FROM pg_database WHERE datname=current_database()"
}
start source
# Reuse the PR's exact synthetic fixture and role matrix, with Unix-only PSQL.
ROOT=$PWD
WORK=$PWD
sed -n '/^for db in ie_bbs_fixture/,/^history_digest ie_bbs_fixture /p; /^history_matrix() {/,/^}/p' scripts/tests/run-bbs-history.sh > fixture.sh
source fixture.sh
export PGDATABASE=ie_bbs_fixture
roles
q -f supabase/sql/migrations/20261213_bbs_member_history.sql
q <<'SQL'
CREATE EXTENSION pg_stat_statements;
CREATE EXTENSION hypopg;
CREATE EXTENSION index_advisor;
CREATE EXTENSION pg_trgm;
CREATE EXTENSION pgjwt;
CREATE EXTENSION pg_net;
CREATE EXTENSION "uuid-ossp";
CREATE EXTENSION pgsodium;
CREATE EXTENSION supabase_vault;
INSERT INTO pgsodium.key(id,name) VALUES(md5('fixture')::uuid,'fixture');
CREATE COLLATION public.lab_locale (provider=icu,locale='en-US');
CREATE TABLE public.lab_words(label text);
CREATE UNIQUE INDEX lab_words_idx ON public.lab_words(label COLLATE public.lab_locale);
INSERT INTO public.lab_words VALUES ('Z'),('a'),('Å'),('Å'),('ß'),('ss'),('é'),('👩‍💻');
CREATE TABLE auth.users(id uuid PRIMARY KEY);
CREATE TABLE auth.identities(id int PRIMARY KEY,user_id uuid REFERENCES auth.users);
INSERT INTO auth.users SELECT md5('auth-'||n)::uuid FROM generate_series(1,4)n;
INSERT INTO auth.identities SELECT n,md5('auth-'||n)::uuid FROM generate_series(1,4)n;
ALTER TABLE community ADD FOREIGN KEY(user_id) REFERENCES auth.users;
SELECT 1/((count(*)=11)::int) FROM pg_available_extensions WHERE installed_version IS NOT NULL OR name='pg_net';
SELECT name,default_version,installed_version FROM pg_available_extensions
 WHERE installed_version IS NOT NULL OR name='pg_net' ORDER BY 1;
SQL
q -f scripts/tests/recovery/net.sql
q -c "SELECT extname||':'||extversion FROM pg_extension ORDER BY extname COLLATE \"C\"" > versions
cmp versions scripts/tests/recovery/extensions.txt
q -f scripts/tests/recovery/icu.sql > ordering
q -f scripts/tests/recovery/collation-inventory.sql > dependencies
grep -Fq "index|public|lab_words_idx|1|public|lab_locale|i|en-US|t|153.120|153.120" dependencies
grep -Fq "attribute|public|lab_words|1|pg_catalog|default|d" dependencies
q -f scripts/tests/recovery/inventory.sql > inventory
history_matrix "$PGDATABASE" ''
q -f scripts/tests/recovery/baseline.sql > expected
q -c "SELECT 1/((count(*)=1)::int) FROM pg_constraint WHERE conrelid='pgsodium.key'::regclass AND confrelid=conrelid AND convalidated AND EXISTS(SELECT FROM pg_extension WHERE extname='pgsodium' AND conrelid=ANY(extconfig))"
rc=0
pg_dump -Fc --no-unlogged-table-data -f fixture.dump 2>warnings || rc=$?
echo "synthetic pg_dump exit=$rc"
cat warnings
[[ $rc == 0 ]]
cat > reviewed <<'WARN'
pg_dump: warning: there are circular foreign-key constraints on this table:
pg_dump: detail: key
pg_dump: hint: You might not be able to restore the dump without using --disable-triggers or temporarily dropping the constraints.
pg_dump: hint: Consider using a full dump instead of a --data-only dump to avoid this problem.
WARN
cmp reviewed warnings
{ cat warnings; echo 'unexpected diagnostic'; } > other
if cmp -s reviewed other; then exit 1; fi
sha256sum fixture.dump expected > manifest
verify() { sha256sum -c manifest; }
verify
pg_restore --list fixture.dump > toc
coverage() {
  local item
  for item in 'TABLE DATA auth users ' 'TABLE DATA auth identities ' 'TABLE DATA public community ' 'TABLE DATA public bbs_messages ' 'TABLE DATA pgsodium key ' 'TABLE DATA vault secrets ' 'SEQUENCE SET public bbs_messages_id_seq ' 'ROW SECURITY public bbs_messages ' 'FK CONSTRAINT auth identities ' 'ACL public TABLE bbs_messages '; do
    grep -Fq "$item" "$1" || { echo "Missing $item"; return 1; }
  done
  for suffix in member_read admin_delete active_member_insert; do
    grep -Fq " POLICY public bbs_messages bbs_messages_$suffix " "$1" || return 1
  done
  [[ $(grep -c ' POLICY public bbs_messages ' "$1") == 3 ]]
}
coverage toc
grep -Fq ' EXTENSION - pg_net ' toc
if grep -Eq '(TABLE DATA|SEQUENCE SET) net ' toc; then exit 1; fi
echo 'PASS pg_net installed inert, no queue state in TOC'
pg_restore -f /dev/null fixture.dump
stop
export PGDATABASE=postgres
start target
q -c 'CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN'
roles
createdb clean
export PGDATABASE=clean
pg_restore -1 -e -d clean fixture.dump 2>restore.log || { cat restore.log; exit 1; }
test ! -s restore.log
compare() { q -f scripts/tests/recovery/baseline.sql > actual && cmp -s expected actual; }
compare
q <<'SQL'
SELECT 1/(((SELECT count(*) FROM auth.users)=4 AND (SELECT count(*) FROM auth.identities)=4
 AND (SELECT count(*) FROM community)=3 AND (SELECT count(*) FROM bbs_messages)=147
 AND (SELECT count(*) FROM pgsodium.key WHERE id=md5('fixture')::uuid)=1
 AND NOT EXISTS(SELECT FROM pg_constraint WHERE NOT convalidated)
 AND NOT EXISTS(SELECT FROM pg_index WHERE NOT indisvalid OR NOT indisready)
 AND (SELECT last_value FROM bbs_messages_id_seq)>(SELECT max(id) FROM bbs_messages))::int);
SQL
q -f scripts/tests/recovery/inventory.sql > inventory.after
cmp inventory inventory.after
q -f scripts/tests/recovery/icu.sql > ordering.after
cmp ordering ordering.after
q -f scripts/tests/recovery/collation-inventory.sql > dependencies.after
cmp dependencies dependencies.after
echo 'PASS 153.120 database and named ICU index with Unicode fixture'
source scripts/tests/recovery/controls.sh
q -f scripts/tests/recovery/net.sql
history_matrix clean ''
echo 'PASS synthetic recovery and authorization'

# Destructive controls live only inside this throwaway synthetic cluster.
sed '/TABLE DATA auth identities /d' toc > omitted
if coverage omitted; then exit 1; fi
echo 'PASS missing identities rejected'
cp fixture.dump original
printf x >>fixture.dump
if verify >/dev/null 2>&1; then exit 1; fi
mv original fixture.dump
verify
head -c 128 fixture.dump > truncated
if pg_restore -l truncated >/dev/null 2>partial.log; then exit 1; fi
grep -q 'error:' partial.log
echo 'PASS checksum corruption and truncated archive rejected'

# Preexisting relation induces a mid-restore error. Earlier DDL must roll back.
createdb collision
q -d collision -c 'CREATE TABLE public.community (sentinel int)'
if pg_restore -1 -e -d collision fixture.dump 2>collision.log; then exit 1; fi
grep -Fq 'relation "community" already exists' collision.log
[[ $(q -d collision -c "SELECT to_regclass('auth.users') IS NULL AND NOT EXISTS(SELECT FROM pg_extension WHERE extname='pgsodium')") == t ]]
echo 'PASS partial restore rolled back atomically'

# Authorization probes advance nextval even when the write rolls back.
if compare; then exit 1; fi
echo 'PASS sequence drift rejected'
createdb faults
pg_restore -1 -e -d faults fixture.dump
export PGDATABASE=faults
compare
for change in "ALTER ROLE anon BYPASSRLS" "DROP POLICY bbs_messages_member_read ON bbs_messages" \
  "UPDATE bbs_messages SET text='drift' WHERE id=1" "DELETE FROM auth.identities WHERE id=1" \
  "UPDATE community SET name='drift' WHERE user_id=md5('auth-1')::uuid"; do
  { echo 'BEGIN;'; echo "$change;"; cat scripts/tests/recovery/baseline.sql; echo 'ROLLBACK;'; } | q > changed
  if cmp -s expected changed; then exit 1; fi
done
compare
echo 'PASS role, policy, BBS, Auth and community drift rejected'
if q -c "INSERT INTO auth.identities VALUES(5,md5('missing')::uuid)" 2>fk.log; then exit 1; fi
grep -q 'violates foreign key constraint' fk.log
if q -c 'SET ROLE anon; SELECT * FROM auth.users' 2>auth.log; then exit 1; fi
grep -q 'permission denied' auth.log
echo 'PASS orphan identity and anonymous Auth access denied'
security
stop
trap - EXIT
echo 'PASS synthetic acceptance only'
