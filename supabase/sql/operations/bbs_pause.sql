-- Manual incident control only. See docs/bbs-containment.md.
-- Independent of policies: a conflicting read rule must not prevent a freeze.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
SET LOCAL search_path = pg_catalog;
LOCK TABLE public.bbs_messages IN ACCESS EXCLUSIVE MODE;

DO $guard$
BEGIN
  IF to_regclass('public.event_attendees') IS NOT NULL
     OR to_regprocedure('private.current_active_community_id()') IS NULL
     OR NOT EXISTS (
       SELECT FROM pg_class WHERE oid = 'public.bbs_messages'::regclass
         AND relkind = 'r' AND relowner = current_user::regrole AND NOT relhassubclass
     ) THEN
    RAISE EXCEPTION 'Unexpected BBS target or operator';
  END IF;
END
$guard$;

-- Fail on name collisions. Never replace someone else's function or trigger.
CREATE FUNCTION private.bbs_emergency_stop() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog
AS $$BEGIN RAISE EXCEPTION 'BBS writes paused' USING ERRCODE = 'P5501'; END$$;
REVOKE ALL ON FUNCTION private.bbs_emergency_stop() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER bbs_emergency_stop
  BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.bbs_messages
  FOR EACH STATEMENT EXECUTE FUNCTION private.bbs_emergency_stop();
ALTER TABLE public.bbs_messages ENABLE ALWAYS TRIGGER bbs_emergency_stop;
COMMIT;
