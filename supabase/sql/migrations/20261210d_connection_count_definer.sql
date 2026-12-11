-- Connection counts that stay right (2026-12-10).
--
-- Before: public.update_connection_count() keeps community.connection_count
-- for both people on a connection, but it ran as the member who changed the
-- connection. Members may update only their own community row, so when B
-- accepted A's request, A's count was silently not written. In production 4
-- of the 13 members with connections showed too few, 3 of them 0.
--
-- After:
--   - The same function body runs as its owner (SECURITY DEFINER) with an
--     empty search_path (every name in it is already schema-qualified), so
--     both people's counts are written. It is a trigger function: members
--     cannot call it, and EXECUTE is revoked from PUBLIC, anon and
--     authenticated anyway.
--   - The counts that drifted are recomputed once, with the function's own
--     definition (distinct accepted peers). Only rows whose count is wrong
--     are touched; a NULL count with no connections is left as it is.
--     (Checked read-only before writing this: the other community triggers
--     would change nothing else on those rows.)
-- Nothing else changes: who can connect, see or change a connection.
--
-- Rollback: supabase/sql/rollback/20261210d_connection_count_definer_rollback.sql
-- restores the previous function byte for byte. Corrected counts are kept
-- (they are the true counts).

BEGIN;

DO $guard$
DECLARE v_md5 text; v_trg text;
BEGIN
  IF to_regprocedure('public.update_connection_count()') IS NULL THEN
    RAISE EXCEPTION 'public.update_connection_count() is missing; not applying';
  END IF;
  SELECT md5(pg_get_functiondef('public.update_connection_count()'::regprocedure)) INTO v_md5;
  -- The reviewed production body (invoker), or this migration's (definer).
  IF v_md5 NOT IN ('5fee53a0c412d26cf235d939e62cd60e', 'd744385dfef0f21f2edbfe2437e9b012') THEN
    RAISE EXCEPTION 'update_connection_count() is not the reviewed version (%); not applying', v_md5;
  END IF;
  SELECT pg_get_triggerdef(t.oid) INTO v_trg FROM pg_trigger t
    WHERE t.tgrelid = 'public.connections'::regclass AND t.tgname = 'trigger_update_connection_count';
  IF v_trg IS DISTINCT FROM 'CREATE TRIGGER trigger_update_connection_count AFTER INSERT OR DELETE OR UPDATE ON public.connections FOR EACH ROW EXECUTE FUNCTION update_connection_count()' THEN
    RAISE EXCEPTION 'trigger_update_connection_count is not the reviewed trigger (%); not applying', v_trg;
  END IF;
END $guard$;

CREATE OR REPLACE FUNCTION public.update_connection_count()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  user1_id UUID;
  user2_id UUID;
BEGIN
  user1_id := COALESCE(NEW.from_user_id, OLD.from_user_id);
  user2_id := COALESCE(NEW.to_user_id, OLD.to_user_id);

  IF user1_id IS NOT NULL THEN
    UPDATE public.community
    SET connection_count = (
      SELECT count(DISTINCT peer) FROM (
        SELECT CASE WHEN conn.from_user_id = user1_id THEN conn.to_user_id ELSE conn.from_user_id END AS peer
        FROM public.connections conn
        WHERE (conn.from_user_id = user1_id OR conn.to_user_id = user1_id)
          AND conn.status = 'accepted'
      ) p
    )
    WHERE id = user1_id;
  END IF;

  IF user2_id IS NOT NULL THEN
    UPDATE public.community
    SET connection_count = (
      SELECT count(DISTINCT peer) FROM (
        SELECT CASE WHEN conn.from_user_id = user2_id THEN conn.to_user_id ELSE conn.from_user_id END AS peer
        FROM public.connections conn
        WHERE (conn.from_user_id = user2_id OR conn.to_user_id = user2_id)
          AND conn.status = 'accepted'
      ) p
    )
    WHERE id = user2_id;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$function$;

REVOKE ALL ON FUNCTION public.update_connection_count() FROM PUBLIC, anon, authenticated;

-- Recompute only the counts that are wrong.
UPDATE public.community c
SET connection_count = t.n
FROM (
  SELECT m.id, (
    SELECT count(DISTINCT CASE WHEN k.from_user_id = m.id THEN k.to_user_id ELSE k.from_user_id END)
    FROM public.connections k
    WHERE (k.from_user_id = m.id OR k.to_user_id = m.id) AND k.status = 'accepted'
  ) AS n
  FROM public.community m
) t
WHERE c.id = t.id AND coalesce(c.connection_count, 0) <> t.n;

COMMIT;
