-- THROWAWAY LOCAL SUPABASE STACK ONLY. Never run against a project.
-- Loaded after ../clubhouse-workshop/stack-fixtures.sql (which has bbs_channels).
-- Innovation Engine's public.bbs_messages (the CharlestonHacks BBS), verbatim from
-- production's catalog (read-only extraction, 15 Dec 2026): columns, identity,
-- constraints, row-level security, every policy, the two private helpers the
-- insert policy calls, and exact table/column privileges. Schema only: no rows.

CREATE TABLE public.bbs_messages (
  id bigint GENERATED ALWAYS AS IDENTITY,
  text text NOT NULL,
  created_at timestamp with time zone DEFAULT now(),
  username text DEFAULT 'Guest'::text,
  channel_id uuid,
  user_id uuid,
  reply_to_id bigint
);

ALTER TABLE public.bbs_messages ADD CONSTRAINT bbs_messages_pkey PRIMARY KEY (id);

ALTER TABLE public.bbs_messages ADD CONSTRAINT bbs_messages_channel_id_fkey FOREIGN KEY (channel_id) REFERENCES bbs_channels(id) ON DELETE CASCADE;

ALTER TABLE public.bbs_messages ADD CONSTRAINT bbs_messages_reply_to_id_fkey FOREIGN KEY (reply_to_id) REFERENCES bbs_messages(id) ON DELETE CASCADE;

ALTER TABLE public.bbs_messages ADD CONSTRAINT bbs_messages_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.bbs_messages ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION private.current_active_community_id()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT c.id
  FROM public.community AS c
  WHERE c.user_id = (SELECT auth.uid())
    AND COALESCE(c.is_disabled, false) = false
  LIMIT 1;
$function$
;

CREATE OR REPLACE FUNCTION private.current_active_community_name()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT c.name
  FROM public.community AS c
  WHERE c.user_id = (SELECT auth.uid())
    AND COALESCE(c.is_disabled, false) = false
  LIMIT 1;
$function$
;

CREATE POLICY bbs_messages_active_member_insert ON public.bbs_messages AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (((user_id = ( SELECT auth.uid() AS uid)) AND (username = ( SELECT private.current_active_community_name() AS current_active_community_name)) AND (( SELECT private.current_active_community_id() AS current_active_community_id) IS NOT NULL) AND ((length(TRIM(BOTH FROM text)) >= 1) AND (length(TRIM(BOTH FROM text)) <= 500))));

CREATE POLICY bbs_messages_admin_delete ON public.bbs_messages AS PERMISSIVE FOR DELETE TO authenticated USING (( SELECT private.is_admin() AS is_admin));

CREATE POLICY bbs_messages_member_read ON public.bbs_messages AS PERMISSIVE FOR SELECT TO authenticated USING (true);

REVOKE ALL ON FUNCTION private.current_active_community_id() FROM PUBLIC; GRANT EXECUTE ON FUNCTION private.current_active_community_id() TO authenticated;

REVOKE ALL ON FUNCTION private.current_active_community_name() FROM PUBLIC; GRANT EXECUTE ON FUNCTION private.current_active_community_name() TO authenticated;

-- Exact table and column privileges for anon/authenticated, from production's ACLs
-- (read-only extraction, 15 Dec 2026). A local stack grants everything on new tables
-- by default, so revoke first: the tests then see production's privileges, not broader ones.
REVOKE ALL ON public.bbs_messages FROM anon, authenticated;
GRANT SELECT ON public.bbs_messages TO anon;
GRANT DELETE, SELECT ON public.bbs_messages TO authenticated;
GRANT INSERT (text, user_id, username) ON public.bbs_messages TO authenticated;
GRANT USAGE ON SCHEMA private TO authenticated;
