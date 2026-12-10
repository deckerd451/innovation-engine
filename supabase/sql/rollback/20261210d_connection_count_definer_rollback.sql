-- Rollback for 20261210d_connection_count_definer.sql: restores the previous
-- public.update_connection_count() byte for byte (SECURITY INVOKER, md5
-- 5fee53a0c412d26cf235d939e62cd60e). CREATE OR REPLACE without SECURITY
-- DEFINER or SET returns it to invoker with no search_path setting. EXECUTE
-- grants are unchanged: production grants it only to postgres and
-- service_role, before and after.
-- Recomputed counts are kept: they are the true counts.

BEGIN;

DO $guard$
DECLARE v_md5 text;
BEGIN
  SELECT md5(pg_get_functiondef('public.update_connection_count()'::regprocedure)) INTO v_md5;
  IF v_md5 NOT IN ('5fee53a0c412d26cf235d939e62cd60e', 'd744385dfef0f21f2edbfe2437e9b012') THEN
    RAISE EXCEPTION 'update_connection_count() is neither version (%); not rolling back', v_md5;
  END IF;
END $guard$;

CREATE OR REPLACE FUNCTION public.update_connection_count()
 RETURNS trigger
 LANGUAGE plpgsql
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

COMMIT;
