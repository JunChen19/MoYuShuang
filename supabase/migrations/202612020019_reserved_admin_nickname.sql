create or replace function public.account_ensure_profile(account_id uuid) returns public.profiles
language plpgsql security definer set search_path = ''
as $$
declare
  result public.profiles;
  selected_name text;
begin
  select * into result from public.profiles where id = account_id;
  if found then
    return result;
  end if;

  if exists (
    select 1 from private.account_identities where username = 'admin' and user_id = account_id
  ) then
    selected_name := 'admin';
  else
    select nickname into selected_name from private.nickname_pool order by random() limit 1;
  end if;

  for attempt in 1..8 loop
    insert into public.profiles (id, nickname, short_id)
    values (
      account_id,
      coalesce(selected_name, '午饭预言家'),
      left(replace(gen_random_uuid()::text, '-', ''), 10)
    )
    on conflict do nothing
    returning * into result;
    if found then
      return result;
    end if;

    select * into result from public.profiles where id = account_id;
    if found then
      return result;
    end if;
  end loop;
  raise exception 'Could not allocate profile';
end;
$$;

update public.profiles p
set nickname = 'admin'
from private.account_identities i
where i.username = 'admin' and i.user_id = p.id and p.nickname is distinct from 'admin';
