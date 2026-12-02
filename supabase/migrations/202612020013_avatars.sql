insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 262144, array['image/jpeg']);

-- A profile owns exactly one avatar path, even when it has never uploaded an image.
create policy avatar_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (select private.can_publish(auth.uid())) and name = (
    select p.short_id || '.jpg' from public.profiles p where p.id = (select auth.uid())
  ));

create policy avatar_select on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and name = (
    select p.short_id || '.jpg' from public.profiles p where p.id = (select auth.uid())
  ));

create policy avatar_update on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and name = (
    select p.short_id || '.jpg' from public.profiles p where p.id = (select auth.uid())
  ))
  with check (bucket_id = 'avatars' and (select private.can_publish(auth.uid())) and name = (
    select p.short_id || '.jpg' from public.profiles p where p.id = (select auth.uid())
  ));

create function public.get_avatar_versions(p_short_ids text[]) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_object_agg(p.short_id, o.version::text), '{}'::jsonb)
  from (
    select distinct short_id from unnest(p_short_ids) as ids(short_id) limit 100
  ) requested
  join public.profiles p on p.short_id = requested.short_id
  join storage.objects o on o.bucket_id = 'avatars' and o.name = p.short_id || '.jpg'
  where o.version is not null
$$;

revoke all on function public.get_avatar_versions(text[]) from public;
grant execute on function public.get_avatar_versions(text[]) to anon, authenticated;
