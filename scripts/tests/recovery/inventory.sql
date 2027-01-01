-- Exact canonical diff. Only disposable clusters containing the closed fixture set.
SET search_path=pg_catalog;
WITH allowed AS (
 SELECT unnest(ARRAY['pg_checkpoint','pg_create_subscription','pg_database_owner',
 'pg_execute_server_program','pg_maintain','pg_monitor','pg_read_all_data',
 'pg_read_all_settings','pg_read_all_stats','pg_read_server_files','pg_signal_backend',
 'pg_stat_scan_tables','pg_use_reserved_connections','pg_write_all_data',
 'pg_write_server_files','postgres','anon','authenticated','synthetic_api','pgsodium_keyiduser','pgsodium_keyholder','pgsodium_keymaker']) AS name
 UNION ALL SELECT 'fixture_'||n FROM generate_series(1,13)n
)
SELECT 1/((count(*)=35 AND count(a.name)=35 AND
 bool_and(r.rolname='postgres' OR NOT (r.rolsuper OR r.rolcanlogin OR r.rolbypassrls
 OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication))
 AND (SELECT count(*) FROM pg_auth_members)=25
 AND (SELECT count(*) FROM pg_db_role_setting)=9)::int)
FROM pg_roles r LEFT JOIN allowed a ON a.name=r.rolname;
SELECT 'role',rolname,rolsuper,rolinherit,rolcreaterole,rolcreatedb,rolcanlogin,
 rolreplication,rolconnlimit,rolvaliduntil,rolbypassrls FROM pg_roles ORDER BY 2;
SELECT 'membership',roleid::regrole,member::regrole,grantor::regrole,
 admin_option,inherit_option,set_option FROM pg_auth_members
 ORDER BY roleid::regrole::text,member::regrole::text,grantor::regrole::text;
SELECT 'setting',setrole::regrole,coalesce(datname,'*'),s.setconfig
 FROM pg_db_role_setting s LEFT JOIN pg_database ON oid=setdatabase ORDER BY setrole::regrole::text,3;
SELECT 'default',defaclrole::regrole,defaclobjtype,defaclnamespace::regnamespace,defaclacl
 FROM pg_default_acl ORDER BY defaclrole::regrole::text,3,defaclnamespace::regnamespace::text;
SELECT 'extension',extname,extowner::regrole,extnamespace::regnamespace,extversion,
 extconfig::regclass[],extcondition FROM pg_extension ORDER BY 2;
SELECT 'schema',nspname,nspowner::regrole,nspacl FROM pg_namespace
 WHERE nspname !~ '^pg_' ORDER BY 2;
SELECT 'object',nspname,relname,relowner::regrole,relacl,relrowsecurity,relforcerowsecurity
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE nspname !~ '^pg_' AND nspname<>'information_schema' ORDER BY 2,3;
SELECT 'column',nspname,relname,attname,attacl FROM pg_attribute a JOIN pg_class c ON c.oid=attrelid
 JOIN pg_namespace n ON n.oid=c.relnamespace WHERE attacl IS NOT NULL ORDER BY 2,3,4;
SELECT 'routine',p.oid::regprocedure,proowner::regrole,prosecdef,proacl,proconfig FROM pg_proc p
 JOIN pg_namespace n ON n.oid=p.pronamespace WHERE nspname !~ '^pg_' AND nspname<>'information_schema'
 ORDER BY p.oid::regprocedure::text;
SELECT 'policy',schemaname,tablename,policyname,roles,cmd,permissive,qual,with_check
 FROM pg_policies ORDER BY 2,3,4;
