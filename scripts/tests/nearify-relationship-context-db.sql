-- Run after 20261212_nearify_relationship_context_consent.sql.
DO $$
DECLARE
  v_rls boolean;
  v_select boolean;
  v_anon_exec boolean;
  v_auth_exec boolean;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='community_experience_authorizations'
      AND column_name='share_relationship_context'
  ) THEN RAISE EXCEPTION 'Missing share_relationship_context permission'; END IF;

  SELECT relrowsecurity INTO v_rls
  FROM pg_class WHERE oid='public.nearify_relationship_context'::regclass;
  IF NOT COALESCE(v_rls,false) THEN RAISE EXCEPTION 'Relationship context table must have RLS enabled'; END IF;

  SELECT has_table_privilege('authenticated','public.nearify_relationship_context','SELECT')
    INTO v_select;
  IF NOT COALESCE(v_select,false) THEN RAISE EXCEPTION 'Authenticated owner reads need SELECT privilege (RLS still applies)'; END IF;

  IF has_table_privilege('anon','public.nearify_relationship_context','SELECT') THEN
    RAISE EXCEPTION 'Anonymous users must not read relationship context';
  END IF;
  IF has_table_privilege('authenticated','public.nearify_relationship_context','INSERT')
     OR has_table_privilege('authenticated','public.nearify_relationship_context','UPDATE')
     OR has_table_privilege('authenticated','public.nearify_relationship_context','DELETE') THEN
    RAISE EXCEPTION 'Clients must not write relationship context directly';
  END IF;

  SELECT has_function_privilege('anon','public.sync_nearify_relationship_context(text,jsonb)','EXECUTE')
    INTO v_anon_exec;
  SELECT has_function_privilege('authenticated','public.sync_nearify_relationship_context(text,jsonb)','EXECUTE')
    INTO v_auth_exec;
  IF COALESCE(v_anon_exec,true) OR NOT COALESCE(v_auth_exec,false) THEN
    RAISE EXCEPTION 'Sync RPC grants are incorrect';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid='public.community_experience_authorizations'::regclass
      AND tgname='trg_reset_nearify_relationship_context_on_relink'
      AND NOT tgisinternal
  ) THEN RAISE EXCEPTION 'Re-link consent reset trigger is missing'; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid='public.nearify_identity_map'::regclass
      AND tgname='trg_clear_nearify_relationship_context_on_unlink'
      AND NOT tgisinternal
  ) THEN RAISE EXCEPTION 'Disconnect cleanup trigger is missing'; END IF;
END $$;
