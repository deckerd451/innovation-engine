-- Consent-checked Discover lookup; apply using repository manual migration workflow.
-- No direct access to counterpart authorization records is granted.
begin;
create schema if not exists nearify_discover_private;
revoke all on schema nearify_discover_private from public, anon, authenticated;
grant usage on schema nearify_discover_private to authenticated;

create or replace function nearify_discover_private.eligible_relationships()
returns table (related_community_id uuid)
language sql stable security definer set search_path = ''
as $$
  select distinct peer.id
  from public.nearify_relationship_context r
  join public.community owner on owner.id = r.community_id
  join public.nearify_identity_map mapping on mapping.nearify_user_id = r.nearify_profile_id
  join public.community peer on peer.id = mapping.community_id
  where owner.user_id = (select auth.uid())
    and peer.id <> owner.id
    and peer.user_id is distinct from owner.user_id
    and peer.is_hidden is not true
    and exists (select 1 from public.nearify_identity_map m where m.community_id = owner.id)
    and exists (
      select 1 from public.community_experience_authorizations a
      where a.community_id = owner.id and a.experience = 'nearify'
        and a.status = 'authorized' and a.share_relationship_context is true
    )
    and exists (
      select 1 from public.community_experience_authorizations a
      where a.community_id = peer.id and a.experience = 'nearify'
        and a.status = 'authorized' and a.discoverable is true
    );
$$;
revoke all on function nearify_discover_private.eligible_relationships() from public, anon, authenticated;
grant execute on function nearify_discover_private.eligible_relationships() to authenticated;

create or replace function public.get_nearify_discover_relationships()
returns table (related_community_id uuid)
language sql stable security invoker set search_path = ''
as $$ select * from nearify_discover_private.eligible_relationships(); $$;
revoke all on function public.get_nearify_discover_relationships() from public, anon, authenticated;
grant execute on function public.get_nearify_discover_relationships() to authenticated;
commit;
