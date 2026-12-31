begin;
drop function if exists public.get_nearify_discover_relationships();
drop function if exists nearify_discover_private.eligible_relationships();
drop schema if exists nearify_discover_private;
commit;
