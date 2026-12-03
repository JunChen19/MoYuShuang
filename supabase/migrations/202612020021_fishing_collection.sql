create table private.fishing_species (
  id text primary key,
  points integer not null check (points in (1, 3, 5, 10))
);

insert into private.fishing_species (id, points) values
  ('goldfish', 1), ('minnow', 1), ('guppy', 1), ('bluegill', 1),
  ('perch', 1), ('carp', 1), ('bubble', 1),
  ('koi', 3), ('betta', 3), ('glass', 3), ('butterfly', 3), ('angelfish', 3), ('cherry', 3),
  ('moon', 5), ('flame', 5), ('phantom', 5), ('royal', 5), ('clown', 5), ('mint', 5), ('aurora', 5),
  ('rainbow', 10), ('golden', 10), ('cyber', 10), ('star', 10);

create table private.fishing_collection (
  user_id uuid not null references public.profiles(id) on delete cascade,
  species_id text not null references private.fishing_species(id),
  primary key (user_id, species_id)
);

alter table private.fishing_species enable row level security;
alter table private.fishing_collection enable row level security;
revoke all on private.fishing_species, private.fishing_collection from public, anon, authenticated;

create function public.fishing_sync_collection(p_species text[])
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception '请先登录' using errcode = '42501';
  end if;

  if p_species is null or cardinality(p_species) > 24 or array_ndims(p_species) > 1
    or exists (
      select 1 from unnest(p_species) as requested(id)
      where not exists (select 1 from private.fishing_species s where s.id = requested.id)
    )
  then
    raise exception '钓鱼图鉴包含无效鱼种' using errcode = '22023';
  end if;

  insert into private.fishing_collection (user_id, species_id)
    select distinct v_user, requested.id from unnest(p_species) as requested(id)
    order by requested.id
  on conflict (user_id, species_id) do nothing;

  return (
    select coalesce(jsonb_agg(c.species_id order by c.species_id), '[]'::jsonb)
    from private.fishing_collection c
    where c.user_id = v_user
  );
end
$$;

create function public.fishing_rankings()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(ranking) order by ranking.points desc, ranking.short_id), '[]'::jsonb)
  from (
    select p.nickname, p.short_id, sum(s.points) as points, count(*) as species_count
    from private.fishing_collection c
    join private.fishing_species s on s.id = c.species_id
    join public.profiles p on p.id = c.user_id
    group by p.id, p.nickname, p.short_id
  ) ranking
$$;

revoke all on function public.fishing_sync_collection(text[]), public.fishing_rankings() from public, anon, authenticated;
grant execute on function public.fishing_sync_collection(text[]) to authenticated;
grant execute on function public.fishing_rankings() to anon, authenticated;
