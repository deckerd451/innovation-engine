begin;
create schema clubhouse_dual;
revoke all on schema clubhouse_dual from public, anon, authenticated, service_role;
create table clubhouse_dual.binding (
  member uuid primary key references public.community(id) on delete cascade,
  actor uuid not null unique,
  profile uuid not null unique,
  stamp uuid not null unique,
  confirmed boolean not null default false,
  view_labels boolean not null default false,
  appear boolean not null default false,
  challenge uuid unique, ie_session uuid, near_session uuid, purpose text, expires timestamptz
);
alter table clubhouse_dual.binding enable row level security;
create function clubhouse_dual.transfer() returns trigger language plpgsql security definer
set search_path='' as $$
begin
  delete from clubhouse_dual.binding where member=old.id;
  return null;
end $$;
revoke all on function clubhouse_dual.transfer() from public,anon,authenticated;
create trigger clubhouse_transfer after update of user_id on public.community
for each row when (old.user_id is distinct from new.user_id) execute function clubhouse_dual.transfer();

create function clubhouse_dual.invalidate() returns trigger language plpgsql security definer
set search_path='' as $$
begin
  delete from clubhouse_dual.binding where member=old.community_id;
  return null;
end $$;
revoke all on function clubhouse_dual.invalidate() from public, anon, authenticated;
create trigger clubhouse_unlink after update or delete on public.nearify_identity_map
for each row execute function clubhouse_dual.invalidate();
create trigger clubhouse_withdraw after update or delete on public.community_experience_authorizations
for each row when (old.experience='nearify') execute function clubhouse_dual.invalidate();

-- Withdrawal works without access to the second account.
create function public.withdraw_clubhouse_nearify() returns void language sql security definer
set search_path='' as $$
  delete from clubhouse_dual.binding where actor=auth.uid()
$$;
revoke all on function public.withdraw_clubhouse_nearify() from public, anon, authenticated;
grant execute on function public.withdraw_clubhouse_nearify() to authenticated;

create view clubhouse_dual.eligible as
select c.id member,c.user_id actor,m.nearify_user_id profile,
       a.share_relationship_context,a.discoverable
from public.community c
join auth.users u on u.id=c.user_id
join public.nearify_identity_map m on m.community_id=c.id
join public.community_experience_authorizations a on a.community_id=c.id and a.experience='nearify'
where c.is_hidden is false and c.is_disabled is false
  and u.is_anonymous is false and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
  and a.status='authorized' and a.revoked_at is null
  and not exists(select from public.community x where x.user_id=c.user_id and x.id<>c.id)
  and not exists(select from public.nearify_identity_map x where x.id<>m.id
    and (lower(x.nearify_user_id)=lower(m.nearify_user_id) or x.community_id=c.id))
  and not exists(select from public.community_experience_authorizations x
    where x.community_id=c.id and x.experience='nearify' and x.id<>a.id);

-- Only the verifier may supply derived subjects and accepted peer stamps.
create function public.clubhouse_dual_step(
  actor_id uuid, ie_sid uuid, near_sid uuid, profile_id uuid, version_id uuid,
  peer_versions jsonb, intent text, ticket uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  me clubhouse_dual.eligible%rowtype;
  b clubhouse_dual.binding%rowtype;
  result jsonb;
begin
  if intent is null or intent not in ('confirm','enable_view','enable_appearance','read')
     or near_sid is null or version_id is null or not exists(
       select from auth.sessions where id=ie_sid and user_id=actor_id
         and (not_after is null or not_after>now())) then return null; end if;

  -- Serialize issue/consume against unlink, reassignment and consent changes.
  perform 1 from public.community c join public.nearify_identity_map m on m.community_id=c.id
    join public.community_experience_authorizations a on a.community_id=c.id
    where c.user_id=actor_id and a.experience='nearify' for update of c,m,a;
  select * into me from clubhouse_dual.eligible e
    where e.actor=actor_id and lower(e.profile)=profile_id::text;
  if not found then return null; end if;

  if ticket is null and intent='confirm' then
    delete from clubhouse_dual.binding where member=me.member and
      (actor<>actor_id or profile<>profile_id or stamp<>version_id);
    insert into clubhouse_dual.binding(member,actor,profile,stamp)
      values(me.member,actor_id,profile_id,version_id) on conflict do nothing;
  end if;
  select * into b from clubhouse_dual.binding where member=me.member and actor=actor_id
    and profile=profile_id and stamp=version_id for update;
  if not found or (intent<>'confirm' and not b.confirmed) then return null; end if;
  if ticket is null then
    update clubhouse_dual.binding set challenge=gen_random_uuid(), purpose=intent,
      ie_session=ie_sid, near_session=near_sid, expires=clock_timestamp()+interval '60 seconds'
      where member=me.member returning challenge into ticket;
    return jsonb_build_object('ticket',ticket);
  end if;
  update clubhouse_dual.binding set challenge=null,expires=null,purpose=null,ie_session=null,near_session=null
    where member=me.member and challenge=ticket and purpose=intent
      and ie_session=ie_sid and near_session=near_sid and expires>clock_timestamp();
  if not found then return null; end if;

  if intent='read' then
    if not b.view_labels or me.share_relationship_context is not true then return null; end if;
    select coalesce(jsonb_agg(p.member),'[]'::jsonb) into result
    from clubhouse_dual.eligible p join clubhouse_dual.binding x
      on x.member=p.member and x.actor=p.actor and x.profile::text=lower(p.profile)
    where p.member<>me.member and p.discoverable is true and x.appear and x.confirmed
      -- Both fresh Nearify snapshots must agree. No peer stamp leaves Nearify via its peer list.
      and jsonb_array_length(peer_versions)=2
      and peer_versions->0->>'salt' <> peer_versions->1->>'salt'
      and not exists (
        select from jsonb_array_elements(peer_versions) as snapshot(item)
        where (item->'peers' ? encode(sha256(convert_to(
          (item->>'salt') || ':' || x.stamp::text, 'UTF8')), 'hex')) is not true
      )
      and (select count(*)=1 and bool_and(c.status='accepted') from public.connections c
        where (c.from_user_id,c.to_user_id) in ((me.member,p.member),(p.member,me.member)))
      and not exists(select from public.interaction_edges i where
        (i.from_user_id,i.to_user_id) in ((me.member,p.member),(p.member,me.member))
        and i.status is distinct from 'accepted' and i.status is distinct from 'suggested');
    return result;
  end if;
  if (intent='enable_view' and me.share_relationship_context is not true)
    or (intent='enable_appearance' and me.discoverable is not true) then return null; end if;
  update clubhouse_dual.binding set confirmed=true,
    view_labels=case intent when 'confirm' then false when 'enable_view' then true else view_labels end,
    appear=case intent when 'confirm' then false when 'enable_appearance' then true else appear end
    where member=me.member;
  return 'true'::jsonb;
end $$;
revoke all on function public.clubhouse_dual_step(uuid,uuid,uuid,uuid,uuid,jsonb,text,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.clubhouse_dual_step(uuid,uuid,uuid,uuid,uuid,jsonb,text,uuid) to service_role;
commit;
