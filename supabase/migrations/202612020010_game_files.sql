create function public.verify_game_object(p_user uuid, p_path text, p_type text, p_size integer)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update private.game_uploads set verified_at = clock_timestamp()
  where path = p_path and user_id = p_user and content_type = p_type and content_size = p_size
    and claim_id is null and purge_at is null and expires_at > now();
  return found;
end;
$$;

create table private.game_cleanup_clock (id boolean primary key default true check (id), next_at timestamptz not null);
insert into private.game_cleanup_clock values (true, '-infinity');

create function public.claim_expired_game_objects() returns text[]
language plpgsql security definer set search_path = '' as $$
declare paths text[];
begin
  update private.game_cleanup_clock set next_at = now() + interval '5 minutes' where id and next_at <= now();
  if not found then return array[]::text[]; end if;
  -- Lock the associated claim first, just as a revision does. A reopened claim keeps its evidence.
  with ended as materialized (
    select id from public.game_claims where status in ('approved','rejected')
      and decision_at < now() - interval '30 days' for update skip locked
  ), batch as (
    select u.path from private.game_uploads u
    where u.purge_at is not null or (u.claim_id is null and u.expires_at <= now()) or u.claim_id in (select id from ended)
    order by u.purge_at nulls last, u.expires_at limit 100 for update skip locked
  ), marked as (
    update private.game_uploads u set purge_at=coalesce(u.purge_at,now())
    from batch b where u.path=b.path returning u.path
  ) select array_agg(path) into paths from marked;
  return coalesce(paths,array[]::text[]);
end;
$$;

create function public.finish_game_object_cleanup(p_paths text[]) returns void
language sql security definer set search_path = '' as $$
  delete from private.game_uploads where path=any(p_paths) and purge_at is not null;
$$;
revoke all on function public.verify_game_object(uuid,text,text,integer),
  public.claim_expired_game_objects(),public.finish_game_object_cleanup(text[]) from public,anon,authenticated;
grant execute on function public.verify_game_object(uuid,text,text,integer),
  public.claim_expired_game_objects(),public.finish_game_object_cleanup(text[]) to service_role;
