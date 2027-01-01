SET TIME ZONE 'UTC';
SET search_path=pg_catalog;
SELECT encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex') FROM auth.users t ORDER BY id;
SELECT encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex') FROM auth.identities t ORDER BY id;
SELECT encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex') FROM public.community t ORDER BY id;
SELECT encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex') FROM public.bbs_messages t ORDER BY id;
SELECT last_value,is_called FROM public.bbs_messages_id_seq;
SELECT relrowsecurity,relforcerowsecurity,relacl,pg_get_userbyid(relowner)
FROM pg_class WHERE oid='public.bbs_messages'::regclass;
SELECT attname,attacl FROM pg_attribute WHERE attrelid='public.bbs_messages'::regclass ORDER BY attnum;
SELECT policyname,permissive,roles,cmd,qual,with_check FROM pg_policies
 WHERE schemaname='public' AND tablename='bbs_messages' ORDER BY 1;
SELECT extname,extversion FROM pg_extension ORDER BY 1;
SELECT rolname,rolsuper,rolcanlogin,rolbypassrls,rolcreaterole,rolcreatedb,rolreplication,rolinherit
 FROM pg_roles WHERE rolname IN ('anon','authenticated') ORDER BY 1;
SELECT conrelid::regclass,conname,pg_get_constraintdef(oid) FROM pg_constraint
 WHERE connamespace IN ('public'::regnamespace,'auth'::regnamespace,'pgsodium'::regnamespace)
 ORDER BY conrelid::regclass::text,2,3;
SELECT pg_get_userbyid(roleid),pg_get_userbyid(member),admin_option,inherit_option,set_option
FROM pg_auth_members WHERE member='synthetic_api'::regrole;
SELECT rolconfig FROM pg_roles WHERE rolname='synthetic_api';
SELECT id,parent_key FROM pgsodium.key WHERE name='fixture';
