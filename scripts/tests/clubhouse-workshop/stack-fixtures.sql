-- THROWAWAY LOCAL SUPABASE STACK ONLY. Never run against a project.
--
-- The Innovation Engine objects the Clubhouse Workshop touches, verbatim from
-- production's catalog (read-only extraction, 15 Dec 2026): tables, columns,
-- defaults, constraints, unique indexes, row-level security, every policy,
-- table grants for anon/authenticated, the trigger functions, the triggers,
-- and the helpers the policies call (authz_current_member_id,
-- current_community_id, get_community_id_from_auth, create_notification,
-- private.is_admin). Schema only: no rows, no member data.
--
-- Not included: community's own triggers (profile completion, levels, photo
-- consent, HPOE audience). They fire only when community rows are written,
-- which the Workshop never does; the test seeds members as the superuser.
-- uuid_generate_v4() defaults are written as gen_random_uuid() (same type).
CREATE SCHEMA IF NOT EXISTS private;
GRANT USAGE ON SCHEMA private TO authenticated;

CREATE TABLE public.community (
  name text NOT NULL,
  skills text,
  interests text[],
  x integer,
  y integer,
  created_at timestamp with time zone DEFAULT now(),
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  email text,
  image_url text,
  endorsements jsonb,
  availability text,
  user_id uuid,
  bio text,
  newsletter_opt_in boolean DEFAULT false,
  newsletter_opt_in_at timestamp with time zone,
  connection_count integer DEFAULT 0,
  updated_at timestamp with time zone DEFAULT now(),
  profile_completed boolean DEFAULT false,
  user_role text DEFAULT 'Member'::text,
  image_path text,
  projects_created integer DEFAULT 0,
  projects_joined integer DEFAULT 0,
  bids_submitted integer DEFAULT 0,
  bids_accepted integer DEFAULT 0,
  role text,
  xp integer DEFAULT 0,
  level integer DEFAULT 1,
  login_streak integer DEFAULT 0,
  last_login timestamp with time zone,
  daily_quests_completed jsonb DEFAULT '[]'::jsonb,
  endorsements_given integer DEFAULT 0,
  endorsements_received integer DEFAULT 0,
  onboarding_completed boolean DEFAULT false,
  onboarding_step integer DEFAULT 0,
  onboarding_started_at timestamp with time zone,
  onboarding_completed_at timestamp with time zone,
  previous_login_at timestamp with time zone,
  last_start_view_at timestamp with time zone,
  start_view_count integer DEFAULT 0,
  is_hidden boolean DEFAULT false,
  avatar_storage_path text,
  total_xp integer DEFAULT 0,
  current_streak integer DEFAULT 0,
  last_activity_date date,
  is_disabled boolean DEFAULT false NOT NULL,
  last_seen_at timestamp with time zone DEFAULT now(),
  photo_visible boolean DEFAULT false NOT NULL,
  photo_consent_at timestamp with time zone
);

CREATE TABLE public.theme_circles (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  title text NOT NULL,
  description text,
  tags text[] DEFAULT '{}'::text[],
  created_at timestamp with time zone DEFAULT now(),
  expires_at timestamp with time zone NOT NULL,
  status text DEFAULT 'active'::text,
  created_by uuid,
  origin_type text NOT NULL,
  activity_score integer DEFAULT 0,
  last_activity_at timestamp with time zone DEFAULT now(),
  x real,
  y real,
  cta_text text,
  cta_link text
);

CREATE TABLE public.projects (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  creator_id uuid NOT NULL,
  title text NOT NULL,
  description text NOT NULL,
  tags text[] DEFAULT '{}'::text[],
  required_skills text[] DEFAULT '{}'::text[] NOT NULL,
  status text DEFAULT 'open'::text,
  timeline text,
  budget text,
  use_cynq_workflow boolean DEFAULT true,
  view_count integer DEFAULT 0,
  bid_count integer DEFAULT 0,
  upvote_count integer DEFAULT 0,
  created_at timestamp with time zone DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now(),
  completed_at timestamp with time zone,
  name text DEFAULT ''::text NOT NULL,
  skills_needed text DEFAULT ''::text NOT NULL,
  theme_id uuid
);

CREATE TABLE public.project_members (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  project_id uuid NOT NULL,
  user_id uuid NOT NULL,
  role text DEFAULT 'member'::text,
  contribution_notes text,
  joined_at timestamp with time zone DEFAULT now(),
  left_at timestamp with time zone
);

CREATE TABLE public.opportunities (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  title text NOT NULL,
  opportunity_type text NOT NULL,
  summary text,
  description text,
  organization_id uuid,
  posted_by uuid,
  location text,
  location_type text,
  status text DEFAULT 'open'::text NOT NULL,
  url text,
  contact_email text,
  compensation_type text,
  compensation_min numeric,
  compensation_max numeric,
  skills jsonb DEFAULT '[]'::jsonb,
  tags jsonb DEFAULT '[]'::jsonb,
  application_deadline timestamp with time zone,
  is_featured boolean DEFAULT false,
  is_public boolean DEFAULT true,
  created_at timestamp with time zone DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now(),
  commitment text,
  view_count integer DEFAULT 0 NOT NULL,
  application_count integer DEFAULT 0 NOT NULL,
  theme_id uuid
);

CREATE TABLE public.opportunity_interests (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  opportunity_id uuid NOT NULL,
  community_id uuid NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.bbs_channels (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  name text NOT NULL,
  type text DEFAULT 'public'::text,
  project_id uuid,
  user1_id uuid,
  user2_id uuid,
  description text,
  is_archived boolean DEFAULT false,
  created_at timestamp with time zone DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now()
);

CREATE TABLE public.notifications (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid,
  type text NOT NULL,
  title text NOT NULL,
  message text,
  link text,
  read boolean DEFAULT false,
  metadata jsonb,
  created_at timestamp with time zone DEFAULT now()
);

ALTER TABLE public.community ADD CONSTRAINT community_pkey PRIMARY KEY (id);

ALTER TABLE public.community ADD CONSTRAINT community_user_id_key UNIQUE (user_id);

ALTER TABLE public.community ADD CONSTRAINT community_user_id_unique UNIQUE (user_id);

ALTER TABLE public.community ADD CONSTRAINT community_user_neuron_unique UNIQUE (user_id, id);

ALTER TABLE public.theme_circles ADD CONSTRAINT theme_circles_pkey PRIMARY KEY (id);

ALTER TABLE public.theme_circles ADD CONSTRAINT theme_circles_origin_type_check CHECK ((origin_type = ANY (ARRAY['admin'::text, 'search'::text, 'behavior'::text, 'event'::text])));

ALTER TABLE public.theme_circles ADD CONSTRAINT theme_circles_status_check CHECK ((status = ANY (ARRAY['active'::text, 'resolved'::text, 'archived'::text, 'dissipated'::text])));

ALTER TABLE public.theme_circles ADD CONSTRAINT theme_circles_created_by_fkey FOREIGN KEY (created_by) REFERENCES community(id);

ALTER TABLE public.projects ADD CONSTRAINT projects_pkey PRIMARY KEY (id);

ALTER TABLE public.projects ADD CONSTRAINT projects_status_check CHECK ((status = ANY (ARRAY['open'::text, 'active'::text, 'completed'::text, 'cancelled'::text, 'archived'::text])));

ALTER TABLE public.projects ADD CONSTRAINT projects_creator_id_fkey FOREIGN KEY (creator_id) REFERENCES community(id) ON DELETE CASCADE;

ALTER TABLE public.projects ADD CONSTRAINT projects_theme_id_fkey FOREIGN KEY (theme_id) REFERENCES theme_circles(id) ON DELETE SET NULL;

ALTER TABLE public.project_members ADD CONSTRAINT project_members_pkey PRIMARY KEY (id);

ALTER TABLE public.project_members ADD CONSTRAINT project_members_project_id_user_id_key UNIQUE (project_id, user_id);

ALTER TABLE public.project_members ADD CONSTRAINT project_members_project_user_uniq UNIQUE (project_id, user_id);

ALTER TABLE public.project_members ADD CONSTRAINT project_members_project_id_fkey FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE;

ALTER TABLE public.project_members ADD CONSTRAINT project_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES community(id) ON DELETE CASCADE;

ALTER TABLE public.opportunities ADD CONSTRAINT opportunities_pkey PRIMARY KEY (id);

ALTER TABLE public.opportunity_interests ADD CONSTRAINT opportunity_interests_pkey PRIMARY KEY (id);

ALTER TABLE public.opportunity_interests ADD CONSTRAINT opportunity_interests_opportunity_id_community_id_key UNIQUE (opportunity_id, community_id);

ALTER TABLE public.opportunity_interests ADD CONSTRAINT opportunity_interests_community_id_fkey FOREIGN KEY (community_id) REFERENCES community(id) ON DELETE CASCADE;

ALTER TABLE public.opportunity_interests ADD CONSTRAINT opportunity_interests_opportunity_id_fkey FOREIGN KEY (opportunity_id) REFERENCES opportunities(id) ON DELETE CASCADE;

ALTER TABLE public.bbs_channels ADD CONSTRAINT bbs_channels_pkey PRIMARY KEY (id);

ALTER TABLE public.bbs_channels ADD CONSTRAINT bbs_channels_check CHECK (((type <> 'dm'::text) OR ((user1_id IS NOT NULL) AND (user2_id IS NOT NULL))));

ALTER TABLE public.bbs_channels ADD CONSTRAINT bbs_channels_type_check CHECK ((type = ANY (ARRAY['public'::text, 'project'::text, 'dm'::text])));

ALTER TABLE public.bbs_channels ADD CONSTRAINT bbs_channels_project_id_fkey FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE;

ALTER TABLE public.bbs_channels ADD CONSTRAINT bbs_channels_user1_id_fkey FOREIGN KEY (user1_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE public.bbs_channels ADD CONSTRAINT bbs_channels_user2_id_fkey FOREIGN KEY (user2_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE public.notifications ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);

ALTER TABLE public.notifications ADD CONSTRAINT notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES community(id) ON DELETE CASCADE;

CREATE UNIQUE INDEX community_user_id_unique_idx ON public.community USING btree (user_id);

CREATE UNIQUE INDEX projects_unique_creator_title ON public.projects USING btree (creator_id, lower(title));

ALTER TABLE public.community ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.theme_circles ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.project_members ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.opportunities ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.opportunity_interests ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.bbs_channels ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION private.is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.community AS c
    WHERE c.user_id = (SELECT auth.uid())
      AND c.user_role = 'Admin'
      AND COALESCE(c.is_disabled, false) = false
  );
$function$
;

CREATE OR REPLACE FUNCTION public.add_creator_as_member()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  INSERT INTO project_members (project_id, user_id, role)
  VALUES (NEW.id, NEW.creator_id, 'creator');
  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.authz_current_member_id()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT c.id FROM community c WHERE c.user_id = auth.uid() LIMIT 1
$function$
;

CREATE OR REPLACE FUNCTION public.auto_assign_general_theme()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
  general_theme_id UUID;
BEGIN
  -- Only assign if theme_id is NULL
  IF NEW.theme_id IS NULL THEN
    -- Get the General theme ID
    SELECT id INTO general_theme_id
    FROM theme_circles
    WHERE title = 'General Projects'
    LIMIT 1;
    
    -- Assign it
    IF general_theme_id IS NOT NULL THEN
      NEW.theme_id := general_theme_id;
      RAISE NOTICE '🎯 Auto-assigned project "%" to General theme', NEW.title;
    END IF;
  END IF;
  
  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.create_notification(p_user_id uuid, p_type text, p_title text, p_message text DEFAULT NULL::text, p_link text DEFAULT NULL::text, p_metadata jsonb DEFAULT NULL::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  notification_id UUID;
BEGIN
  INSERT INTO notifications (user_id, type, title, message, link, metadata)
  VALUES (p_user_id, p_type, p_title, p_message, p_link, p_metadata)
  RETURNING id INTO notification_id;
  
  RETURN notification_id;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.create_project_channel()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  INSERT INTO bbs_channels (name, type, project_id, description)
  VALUES (
    'project-' || NEW.id::text,
    'project',
    NEW.id,
    'Discussion channel for ' || NEW.title
  );
  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.current_community_id()
 RETURNS uuid
 LANGUAGE sql
 STABLE
AS $function$
  select c.id
  from public.community c
  where c.user_id = auth.uid()
  limit 1
$function$
;

CREATE OR REPLACE FUNCTION public.enforce_project_member_authorization()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid;
  v_is_creator boolean;
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN RETURN NEW; END IF;
  v_me := public.authz_current_member_id();
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Sign in with a profile to change project membership' USING ERRCODE = '42501';
  END IF;
  v_is_creator := EXISTS (SELECT 1 FROM projects p WHERE p.id = NEW.project_id AND p.creator_id = v_me);

  IF TG_OP = 'UPDATE' AND (NEW.id IS DISTINCT FROM OLD.id OR NEW.project_id IS DISTINCT FROM OLD.project_id
      OR NEW.user_id IS DISTINCT FROM OLD.user_id) THEN
    RAISE EXCEPTION 'A membership cannot be moved to another project or member' USING ERRCODE = '42501';
  END IF;

  IF NEW.role = 'creator' AND NOT (v_is_creator AND NEW.user_id = v_me) THEN
    RAISE EXCEPTION 'Only the project creator holds the creator role' USING ERRCODE = '42501';
  END IF;

  IF v_is_creator THEN RETURN NEW; END IF;

  IF TG_OP = 'INSERT' AND NEW.user_id = v_me AND NEW.role = 'pending' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    RAISE EXCEPTION 'You can ask to join a project; the project creator decides who joins the team' USING ERRCODE = '42501';
  END IF;
  RAISE EXCEPTION 'Only the project creator can change team membership' USING ERRCODE = '42501';
END;
$function$
;

CREATE OR REPLACE FUNCTION public.get_community_id_from_auth()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce(
    (select c.id from public.community c
      where c.user_id = auth.uid()
      order by c.created_at nulls last, c.id
      limit 1),
    (select c.id from public.community c
      where c.user_id is null
        and auth.uid() is not null
        and lower(btrim(c.email)) = lower(btrim(auth.email()))
        and exists (select 1 from auth.users u
                     where u.id = auth.uid()
                       and lower(btrim(u.email)) = lower(btrim(auth.email()))
                       and u.email_confirmed_at is not null)
      order by c.created_at nulls last, c.id
      limit 1)
  );
$function$
;

CREATE OR REPLACE FUNCTION public.notify_opportunity_interest()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_poster_id UUID;
  v_opportunity_title TEXT;
  v_interested_name TEXT;
BEGIN
  SELECT o.posted_by, o.title
    INTO v_poster_id, v_opportunity_title
  FROM public.opportunities o
  WHERE o.id = NEW.opportunity_id;

  IF v_poster_id IS NULL OR v_poster_id = NEW.community_id THEN
    RETURN NEW;
  END IF;

  SELECT c.name
    INTO v_interested_name
  FROM public.community c
  WHERE c.id = NEW.community_id;

  INSERT INTO public.notifications
    (user_id, type, title, message, link, metadata)
  VALUES (
    v_poster_id,
    'opportunity_interest',
    COALESCE(NULLIF(v_interested_name, ''), 'A community member')
      || ' is interested in your opportunity',
    'Review their interest and contact them through Innovation Engine messaging.',
    'opportunity.html?id=' || NEW.opportunity_id::TEXT,
    jsonb_build_object(
      'opportunity_id', NEW.opportunity_id,
      'interested_community_id', NEW.community_id,
      'opportunity_title', v_opportunity_title
    )
  );

  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.notify_project_invite()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  project_name TEXT;
  inviter_name TEXT;
  v_project RECORD;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF COALESCE(auth.role(), '') IN ('anon', 'authenticated') AND EXISTS (
      SELECT 1 FROM community me WHERE me.user_id = auth.uid() AND me.id = NEW.user_id
    ) THEN
      IF NEW.role = 'pending' THEN
        SELECT p.id, p.title, p.creator_id INTO v_project FROM projects p WHERE p.id = NEW.project_id;
        IF v_project.creator_id IS NOT NULL AND v_project.creator_id <> NEW.user_id THEN
          PERFORM create_notification(
            v_project.creator_id,
            'project_request',
            'New Project Request',
            'Someone wants to join your project: ' || COALESCE(v_project.title, 'your project'),
            '?project=' || v_project.id::text,
            jsonb_build_object('project_id', v_project.id, 'member_id', NEW.id)
          );
        END IF;
      END IF;
      RETURN NEW;
    END IF;

    IF COALESCE(auth.role(), '') IN ('anon', 'authenticated') AND NOT EXISTS (
      SELECT 1 FROM community me
      WHERE me.user_id = auth.uid()
        AND (
          EXISTS (SELECT 1 FROM projects p WHERE p.id = NEW.project_id AND p.creator_id = me.id)
          OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id = NEW.project_id AND pm.user_id = me.id AND pm.id <> NEW.id)
        )
    ) THEN
      RETURN NEW;
    END IF;

    SELECT title INTO project_name
    FROM projects
    WHERE id = NEW.project_id;
    SELECT c.name INTO inviter_name
    FROM projects p
    JOIN community c ON c.user_id = p.creator_id
    WHERE p.id = NEW.project_id;
    PERFORM create_notification(
      NEW.user_id,
      'project_invite',
      'Invited to join "' || COALESCE(project_name, 'a project') || '"',
      COALESCE(inviter_name, 'Someone') || ' invited you to collaborate on this project',
      '/dashboard.html',
      jsonb_build_object('project_id', NEW.project_id, 'member_id', NEW.id)
    );
  END IF;
  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.prevent_opportunity_poster_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.posted_by IS DISTINCT FROM OLD.posted_by THEN
    RAISE EXCEPTION 'opportunity posted_by cannot be changed';
  END IF;
  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.project_auto_add_creator_member()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  insert into public.project_members (project_id, user_id, role)
  values (new.id, new.creator_id, 'creator')
  on conflict (project_id, user_id) do nothing;

  return new;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.project_members_dedupe()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  if exists (
    select 1
    from public.project_members pm
    where pm.project_id = new.project_id
      and pm.user_id = new.user_id
  ) then
    return null; -- skip insert
  end if;

  return new;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.projects_sync_name_title()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  if new.title is null then
    new.title := nullif(btrim(coalesce(new.name,'')), '');
  end if;

  new.name := coalesce(new.title, '');

  return new;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.projects_sync_skills()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  -- if JS sends skills_needed (string), convert to required_skills[]
  if new.skills_needed is not null and btrim(new.skills_needed) <> '' then
    new.required_skills := regexp_split_to_array(new.skills_needed, '\s*,\s*');
  elsif new.required_skills is not null then
    new.skills_needed := array_to_string(new.required_skills, ', ');
  end if;

  return new;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.update_updated_at_column()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$function$
;

CREATE POLICY "Authenticated users can view profiles and presence" ON public.community AS PERMISSIVE FOR SELECT TO authenticated USING (((is_hidden IS NULL) OR (is_hidden = false) OR (user_id = ( SELECT auth.uid() AS uid)) OR ( SELECT private.is_admin() AS is_admin)));

CREATE POLICY "Users can update their own community profile image" ON public.community AS PERMISSIVE FOR UPDATE TO authenticated USING ((user_id = auth.uid())) WITH CHECK ((user_id = auth.uid()));

CREATE POLICY community_insert_admin ON public.community AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (( SELECT private.is_admin() AS is_admin));

CREATE POLICY community_insert_self ON public.community AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((auth.uid() = user_id));

CREATE POLICY community_update_admin ON public.community AS PERMISSIVE FOR UPDATE TO authenticated USING (( SELECT private.is_admin() AS is_admin)) WITH CHECK (( SELECT private.is_admin() AS is_admin));

CREATE POLICY community_update_self ON public.community AS PERMISSIVE FOR UPDATE TO authenticated USING ((auth.uid() = user_id)) WITH CHECK ((auth.uid() = user_id));

CREATE POLICY "Authenticated users can create themes" ON public.theme_circles AS PERMISSIVE FOR INSERT TO public WITH CHECK ((auth.uid() IS NOT NULL));

CREATE POLICY "Creators can update their themes" ON public.theme_circles AS PERMISSIVE FOR UPDATE TO public USING ((created_by IN ( SELECT community.id
   FROM community
  WHERE (community.user_id = auth.uid()))));

CREATE POLICY "Public read access to active themes" ON public.theme_circles AS PERMISSIVE FOR SELECT TO public USING (((status = 'active'::text) OR (created_by IN ( SELECT community.id
   FROM community
  WHERE (community.user_id = auth.uid())))));

CREATE POLICY "Creators can delete their projects" ON public.projects AS PERMISSIVE FOR DELETE TO public USING ((creator_id = get_community_id_from_auth()));

CREATE POLICY "Creators can update their projects" ON public.projects AS PERMISSIVE FOR UPDATE TO public USING ((creator_id = get_community_id_from_auth()));

CREATE POLICY "Signed-in members can view open/active projects" ON public.projects AS PERMISSIVE FOR SELECT TO authenticated USING ((status = ANY (ARRAY['open'::text, 'active'::text, 'completed'::text])));

CREATE POLICY "Users can create projects" ON public.projects AS PERMISSIVE FOR INSERT TO public WITH CHECK ((creator_id = get_community_id_from_auth()));

CREATE POLICY projects_delete_creator_only ON public.projects AS PERMISSIVE FOR DELETE TO authenticated USING ((creator_id = current_community_id()));

CREATE POLICY projects_insert_creator_only ON public.projects AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((creator_id = current_community_id()));

CREATE POLICY projects_select_authenticated ON public.projects AS PERMISSIVE FOR SELECT TO authenticated USING (true);

CREATE POLICY projects_update_creator_only ON public.projects AS PERMISSIVE FOR UPDATE TO authenticated USING ((creator_id = current_community_id())) WITH CHECK ((creator_id = current_community_id()));

CREATE POLICY "Members can request to join and creators can add members" ON public.project_members AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (((user_id = authz_current_member_id()) OR (EXISTS ( SELECT 1
   FROM projects p
  WHERE ((p.id = project_members.project_id) AND (p.creator_id = authz_current_member_id()))))));

CREATE POLICY "Project creators can delete members" ON public.project_members AS PERMISSIVE FOR DELETE TO authenticated USING (((EXISTS ( SELECT 1
   FROM (projects p
     JOIN community c ON ((c.id = p.creator_id)))
  WHERE ((p.id = project_members.project_id) AND (c.user_id = auth.uid())))) OR (user_id IN ( SELECT community.id
   FROM community
  WHERE (community.user_id = auth.uid())))));

CREATE POLICY "Project creators can manage members" ON public.project_members AS PERMISSIVE FOR UPDATE TO authenticated USING ((EXISTS ( SELECT 1
   FROM projects p
  WHERE ((p.id = project_members.project_id) AND (p.creator_id = authz_current_member_id()))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM projects p
  WHERE ((p.id = project_members.project_id) AND (p.creator_id = authz_current_member_id())))));

CREATE POLICY "Signed-in members can view project members" ON public.project_members AS PERMISSIVE FOR SELECT TO authenticated USING (true);

CREATE POLICY "Authenticated users can read opportunities" ON public.opportunities AS PERMISSIVE FOR SELECT TO authenticated USING (true);

CREATE POLICY "Community members can post personal opportunities" ON public.opportunities AS PERMISSIVE FOR INSERT TO public WITH CHECK (((posted_by IN ( SELECT community.id
   FROM community
  WHERE (community.user_id = auth.uid()))) AND (organization_id IS NULL)));

CREATE POLICY "Opportunity creators can delete their own" ON public.opportunities AS PERMISSIVE FOR DELETE TO public USING ((posted_by IN ( SELECT community.id
   FROM community
  WHERE (community.user_id = auth.uid()))));

CREATE POLICY "Opportunity creators can update their own" ON public.opportunities AS PERMISSIVE FOR UPDATE TO public USING ((posted_by IN ( SELECT community.id
   FROM community
  WHERE (community.user_id = auth.uid()))));

CREATE POLICY "Members and posters can view opportunity interests" ON public.opportunity_interests AS PERMISSIVE FOR SELECT TO authenticated USING (((community_id IN ( SELECT c.id
   FROM community c
  WHERE (c.user_id = auth.uid()))) OR (EXISTS ( SELECT 1
   FROM (opportunities o
     JOIN community poster ON ((poster.id = o.posted_by)))
  WHERE ((o.id = opportunity_interests.opportunity_id) AND (poster.user_id = auth.uid()))))));

CREATE POLICY "Members can express opportunity interest" ON public.opportunity_interests AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (((community_id IN ( SELECT c.id
   FROM community c
  WHERE (c.user_id = auth.uid()))) AND (EXISTS ( SELECT 1
   FROM opportunities o
  WHERE ((o.id = opportunity_interests.opportunity_id) AND (o.status = 'open'::text) AND (o.is_public = true) AND ((o.application_deadline IS NULL) OR (o.application_deadline > now())) AND (o.posted_by <> opportunity_interests.community_id))))));

CREATE POLICY "Members can withdraw opportunity interest" ON public.opportunity_interests AS PERMISSIVE FOR DELETE TO authenticated USING ((community_id IN ( SELECT c.id
   FROM community c
  WHERE (c.user_id = auth.uid()))));

CREATE POLICY "Authenticated users can create bbs channels" ON public.bbs_channels AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (true);

CREATE POLICY "DM channels viewable by participants" ON public.bbs_channels AS PERMISSIVE FOR SELECT TO public USING (((type = 'dm'::text) AND ((auth.uid() = user1_id) OR (auth.uid() = user2_id))));

CREATE POLICY "Project channels viewable by project members" ON public.bbs_channels AS PERMISSIVE FOR SELECT TO public USING (((type = 'project'::text) AND (EXISTS ( SELECT 1
   FROM project_members
  WHERE ((project_members.project_id = bbs_channels.project_id) AND (project_members.user_id = auth.uid()))))));

CREATE POLICY "Public channels viewable by everyone" ON public.bbs_channels AS PERMISSIVE FOR SELECT TO public USING ((type = 'public'::text));

CREATE POLICY "Users can update their own notifications" ON public.notifications AS PERMISSIVE FOR UPDATE TO authenticated USING ((user_id IN ( SELECT c.id
   FROM community c
  WHERE (c.user_id = auth.uid())))) WITH CHECK ((user_id IN ( SELECT c.id
   FROM community c
  WHERE (c.user_id = auth.uid()))));

CREATE POLICY "Users can view their own notifications" ON public.notifications AS PERMISSIVE FOR SELECT TO authenticated USING ((user_id = ( SELECT community.id
   FROM community
  WHERE (community.user_id = auth.uid()))));

CREATE TRIGGER auto_add_creator_as_member AFTER INSERT ON public.projects FOR EACH ROW EXECUTE FUNCTION add_creator_as_member();

CREATE TRIGGER auto_create_project_channel AFTER INSERT ON public.projects FOR EACH ROW EXECUTE FUNCTION create_project_channel();

CREATE TRIGGER trg_project_auto_add_creator_member AFTER INSERT ON public.projects FOR EACH ROW EXECUTE FUNCTION project_auto_add_creator_member();

CREATE TRIGGER trg_projects_sync_name_title BEFORE INSERT OR UPDATE ON public.projects FOR EACH ROW EXECUTE FUNCTION projects_sync_name_title();

CREATE TRIGGER trg_projects_sync_skills BEFORE INSERT OR UPDATE ON public.projects FOR EACH ROW EXECUTE FUNCTION projects_sync_skills();

CREATE TRIGGER trigger_auto_assign_general_theme BEFORE INSERT ON public.projects FOR EACH ROW EXECUTE FUNCTION auto_assign_general_theme();

CREATE TRIGGER update_projects_updated_at BEFORE UPDATE ON public.projects FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER enforce_project_member_authorization BEFORE INSERT OR UPDATE ON public.project_members FOR EACH ROW EXECUTE FUNCTION enforce_project_member_authorization();

CREATE TRIGGER trg_project_members_dedupe BEFORE INSERT ON public.project_members FOR EACH ROW EXECUTE FUNCTION project_members_dedupe();

CREATE TRIGGER trigger_notify_project_invite AFTER INSERT ON public.project_members FOR EACH ROW EXECUTE FUNCTION notify_project_invite();

CREATE TRIGGER prevent_opportunity_poster_change BEFORE UPDATE OF posted_by ON public.opportunities FOR EACH ROW EXECUTE FUNCTION prevent_opportunity_poster_change();

CREATE TRIGGER notify_opportunity_interest AFTER INSERT ON public.opportunity_interests FOR EACH ROW EXECUTE FUNCTION notify_opportunity_interest();

CREATE TRIGGER update_bbs_channels_updated_at BEFORE UPDATE ON public.bbs_channels FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

REVOKE ALL ON FUNCTION add_creator_as_member() FROM PUBLIC;

REVOKE ALL ON FUNCTION authz_current_member_id() FROM PUBLIC; GRANT EXECUTE ON FUNCTION authz_current_member_id() TO authenticated;

REVOKE ALL ON FUNCTION auto_assign_general_theme() FROM PUBLIC;

REVOKE ALL ON FUNCTION create_notification(uuid,text,text,text,text,jsonb) FROM PUBLIC;

REVOKE ALL ON FUNCTION create_project_channel() FROM PUBLIC;

REVOKE ALL ON FUNCTION current_community_id() FROM PUBLIC; GRANT EXECUTE ON FUNCTION current_community_id() TO authenticated; GRANT EXECUTE ON FUNCTION current_community_id() TO anon;

REVOKE ALL ON FUNCTION enforce_project_member_authorization() FROM PUBLIC;

REVOKE ALL ON FUNCTION get_community_id_from_auth() FROM PUBLIC; GRANT EXECUTE ON FUNCTION get_community_id_from_auth() TO authenticated; GRANT EXECUTE ON FUNCTION get_community_id_from_auth() TO anon;

REVOKE ALL ON FUNCTION notify_opportunity_interest() FROM PUBLIC;

REVOKE ALL ON FUNCTION notify_project_invite() FROM PUBLIC;

REVOKE ALL ON FUNCTION prevent_opportunity_poster_change() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.is_admin() FROM PUBLIC; GRANT EXECUTE ON FUNCTION private.is_admin() TO authenticated;

REVOKE ALL ON FUNCTION project_auto_add_creator_member() FROM PUBLIC;

REVOKE ALL ON FUNCTION project_members_dedupe() FROM PUBLIC;

REVOKE ALL ON FUNCTION projects_sync_name_title() FROM PUBLIC;

REVOKE ALL ON FUNCTION projects_sync_skills() FROM PUBLIC;

REVOKE ALL ON FUNCTION update_updated_at_column() FROM PUBLIC;

-- Exact table and column privileges for anon/authenticated, from production's ACLs
-- (read-only extraction, 15 Dec 2026). A local stack grants everything on new tables
-- by default, so revoke first: the tests then see production's privileges, not broader ones.
REVOKE ALL ON public.community FROM anon, authenticated;
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.community TO anon;
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.community TO authenticated;
GRANT SELECT (availability, avatar_storage_path, bids_accepted, bids_submitted, bio, connection_count, created_at, current_streak, daily_quests_completed, endorsements, endorsements_given, endorsements_received, id, image_path, image_url, interests, is_disabled, is_hidden, last_activity_date, last_login, last_seen_at, last_start_view_at, level, login_streak, name, newsletter_opt_in, newsletter_opt_in_at, onboarding_completed, onboarding_completed_at, onboarding_started_at, onboarding_step, photo_consent_at, photo_visible, previous_login_at, profile_completed, projects_created, projects_joined, role, skills, start_view_count, total_xp, updated_at, user_id, user_role, x, xp, y) ON public.community TO anon;
GRANT SELECT (availability, avatar_storage_path, bids_accepted, bids_submitted, bio, connection_count, created_at, current_streak, daily_quests_completed, endorsements, endorsements_given, endorsements_received, id, image_path, image_url, interests, is_disabled, is_hidden, last_activity_date, last_login, last_seen_at, last_start_view_at, level, login_streak, name, newsletter_opt_in, newsletter_opt_in_at, onboarding_completed, onboarding_completed_at, onboarding_started_at, onboarding_step, photo_consent_at, photo_visible, previous_login_at, profile_completed, projects_created, projects_joined, role, skills, start_view_count, total_xp, updated_at, user_id, user_role, x, xp, y) ON public.community TO authenticated;
REVOKE ALL ON public.theme_circles FROM anon, authenticated;
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON public.theme_circles TO anon;
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON public.theme_circles TO authenticated;
REVOKE ALL ON public.projects FROM anon, authenticated;
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON public.projects TO anon;
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON public.projects TO authenticated;
REVOKE ALL ON public.project_members FROM anon, authenticated;
GRANT MAINTAIN, SELECT ON public.project_members TO anon;
GRANT DELETE, INSERT, MAINTAIN, SELECT, UPDATE ON public.project_members TO authenticated;
REVOKE ALL ON public.opportunities FROM anon, authenticated;
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON public.opportunities TO anon;
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON public.opportunities TO authenticated;
REVOKE ALL ON public.opportunity_interests FROM anon, authenticated;
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON public.opportunity_interests TO anon;
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON public.opportunity_interests TO authenticated;
REVOKE ALL ON public.bbs_channels FROM anon, authenticated;
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON public.bbs_channels TO anon;
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON public.bbs_channels TO authenticated;
REVOKE ALL ON public.notifications FROM anon, authenticated;
GRANT MAINTAIN, SELECT ON public.notifications TO anon;
GRANT MAINTAIN, SELECT ON public.notifications TO authenticated;
GRANT UPDATE (read) ON public.notifications TO authenticated;
