# Each probe runs in one transaction against the synthetic target only.
for change in \
 'ALTER ROLE synthetic_api SET statement_timeout TO 4000' \
 'GRANT anon TO fixture_1 WITH ADMIN OPTION' \
 'ALTER FUNCTION private.is_admin() OWNER TO anon' \
 'ALTER DEFAULT PRIVILEGES GRANT SELECT ON TABLES TO anon' \
 'ALTER TABLE public.bbs_messages DISABLE ROW LEVEL SECURITY' \
 'GRANT UPDATE ON public.bbs_messages TO anon'; do
  { echo 'BEGIN;'; echo "$change;"; cat scripts/tests/recovery/inventory.sql; echo 'ROLLBACK;'; } | q > changed
  if cmp -s inventory changed; then exit 1; fi
done
for change in 'ALTER ROLE anon BYPASSRLS' 'ALTER ROLE fixture_1 RENAME TO blocked_principal'; do
  if q -c "BEGIN; $change;" -f scripts/tests/recovery/inventory.sql >changed 2>guard.log; then exit 1; fi
  grep -Fq 'division by zero' guard.log
done
q -f scripts/tests/recovery/inventory.sql > inventory.final
cmp inventory inventory.final
echo 'PASS 35/25/9 synthetic mapping and eight access drift controls'
