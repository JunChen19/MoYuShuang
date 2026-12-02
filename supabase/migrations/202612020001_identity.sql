create schema if not exists private;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  nickname text not null,
  short_id text not null unique
);

create table private.account_identities (
  username text primary key check (username ~ '^[a-z0-9_]{3,32}$'),
  user_id uuid not null unique references auth.users(id) on delete cascade deferrable initially deferred,
  mapping_version text not null
);

create table private.member_roles (
  user_id uuid primary key references auth.users(id) on delete cascade deferrable initially deferred,
  role text not null check (role in ('moderator', 'admin')),
  admin_generation uuid,
  admin_handover_at timestamptz,
  admin_initial_password_fingerprint bytea,
  admin_password_change_xid xid8
);

create table private.member_restrictions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  reason text not null
);

create table private.nickname_pool (nickname text primary key);
insert into private.nickname_pool (nickname) values
  ('懒觉王'), ('带薪如厕的小鲈鱼'), ('正在缓冲的河豚'),
  ('摸走周三的海獭'), ('工位上的煎蛋'), ('午饭预言家'),
  ('假装开会的水母'), ('把周报腌入味'), ('反向通勤的泥鳅'),
  ('需求池里的藕'), ('正在加载的土豆'), ('茶水间潜水员');

create table private.account_attempts (
  scope text not null,
  bucket_start timestamptz not null,
  attempts integer not null,
  primary key (scope, bucket_start)
);
create index account_attempts_by_bucket on private.account_attempts (bucket_start);

alter table public.profiles enable row level security;
revoke all on public.profiles from public, anon, authenticated;
grant select on public.profiles to anon, authenticated;
create policy profiles_public_read on public.profiles
  for select to anon, authenticated using (true);

create function public.my_role() returns text
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select r.role from private.member_roles r
    where r.user_id = auth.uid()
      and (
        not exists (
          select 1 from private.account_identities i
          where i.user_id = r.user_id and i.username = 'admin'
        )
        or (
          r.admin_generation::text = auth.jwt()->'app_metadata'->>'moyu_admin_generation'
          and exists (
            select 1 from auth.sessions s
            where s.id = (auth.jwt()->>'session_id')::uuid
              and s.user_id = r.user_id
              and s.created_at > r.admin_handover_at
          )
        )
      )
  ), 'member');
$$;
revoke all on function public.my_role() from public;
grant execute on function public.my_role() to authenticated, service_role;

create function private.can_publish(uid uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select uid is not null
    and not exists (select 1 from private.member_restrictions where user_id = uid)
    and not exists (
      select 1 from private.account_identities i
      left join private.member_roles r on r.user_id = i.user_id
      where i.user_id = uid and i.username = 'admin' and r.admin_generation is null
    );
$$;
revoke all on function private.can_publish(uuid) from public;
grant execute on function private.can_publish(uuid) to authenticated, service_role;

create function private.record_account_identity() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  login_name text := new.raw_app_meta_data->>'moyu_username';
  version text := new.raw_app_meta_data->>'moyu_mapping_version';
  existing private.account_identities;
begin
  if tg_op = 'INSERT' and new.raw_app_meta_data->>'moyu_admin_generation' is not null then
    raise exception 'Administrator handover requires an existing account';
  end if;

  if not coalesce(new.raw_app_meta_data ?| array['moyu_username', 'moyu_mapping_version'], false) then
    return new;
  end if;

  select * into existing from private.account_identities where user_id = new.id;
  if found then
    if existing.username is distinct from login_name or existing.mapping_version is distinct from version then
      raise exception 'Account identity cannot be changed';
    end if;
  else
    insert into private.account_identities (username, user_id, mapping_version)
    values (login_name, new.id, version);

    if login_name = 'admin' then
      insert into private.member_roles (user_id, role, admin_initial_password_fingerprint)
      values (new.id, 'admin', sha256(convert_to(nullif(new.encrypted_password, ''), 'UTF8')));
    end if;
  end if;
  -- GoTrue can send the same AppMetaData again after inserting the auth user.
  new.raw_app_meta_data := new.raw_app_meta_data - 'moyu_username' - 'moyu_mapping_version';
  return new;
end;
$$;
create trigger moyu_create_identity before insert or update of raw_app_meta_data on auth.users
for each row execute function private.record_account_identity();

create function private.finish_admin_identity() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  generation text := new.raw_app_meta_data->>'moyu_admin_generation';
  password_fingerprint bytea := sha256(convert_to(nullif(new.encrypted_password, ''), 'UTF8'));
  password_xid xid8;
begin
  -- GoTrue writes the password and AppMetaData in separate statements in one transaction.
  if new.encrypted_password is distinct from old.encrypted_password and password_fingerprint is not null then
    update private.member_roles r
    set admin_password_change_xid = case
          when r.admin_initial_password_fingerprint is not null then pg_current_xact_id()
        end,
        admin_initial_password_fingerprint = coalesce(r.admin_initial_password_fingerprint, password_fingerprint)
    from private.account_identities i
    where i.username = 'admin' and i.user_id = new.id and r.user_id = i.user_id
      and r.role = 'admin' and r.admin_generation is null;
  end if;

  if generation is not distinct from old.raw_app_meta_data->>'moyu_admin_generation' then
    return new;
  end if;

  if generation is null or password_fingerprint is null then
    raise exception 'Invalid administrator handover';
  end if;

  password_xid := pg_current_xact_id();
  update private.member_roles r
  set admin_generation = generation::uuid,
      admin_handover_at = clock_timestamp(),
      admin_initial_password_fingerprint = null,
      admin_password_change_xid = null
  from private.account_identities i
  where i.username = 'admin' and i.user_id = new.id and r.user_id = i.user_id
    and r.role = 'admin' and r.admin_generation is null
    and r.admin_password_change_xid = password_xid
    and r.admin_initial_password_fingerprint <> password_fingerprint;
  if not found then
    raise exception 'Administrator handover unavailable';
  end if;

  return new;
end;
$$;
create trigger moyu_finish_admin after update of raw_app_meta_data, encrypted_password on auth.users
for each row execute function private.finish_admin_identity();

create function public.account_lookup(login_name text)
returns table(user_id uuid, mapping_version text, admin_ready boolean)
language sql stable security definer set search_path = ''
as $$
  select i.user_id, i.mapping_version, r.admin_generation is not null
  from private.account_identities i
  left join private.member_roles r on r.user_id = i.user_id
  where i.username = login_name;
$$;

create function public.account_ensure_profile(account_id uuid) returns public.profiles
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

  select nickname into selected_name from private.nickname_pool order by random() limit 1;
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

create function public.account_consume_attempt(action_name text, login_name text, source_key text)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  bucket timestamptz;
  key_name text;
  allowance integer;
  observed integer;
begin
  if action_name not in ('login', 'register') then
    return false;
  end if;
  delete from private.account_attempts where bucket_start < now() - interval '2 hours';

  bucket := date_trunc('minute', now());
  key_name := action_name || ':all';
  allowance := case when action_name = 'login' then 600 else 60 end;
  insert into private.account_attempts (scope, bucket_start, attempts) values (key_name, bucket, 1)
  on conflict (scope, bucket_start) do update set attempts = account_attempts.attempts + 1
    where account_attempts.attempts < allowance
  returning attempts into observed;
  if not found then
    return false;
  end if;

  bucket := date_bin(interval '15 minutes', now(), timestamptz '2000-01-01T00:00:00Z');
  if source_key is not null then
    key_name := action_name || ':source:' || source_key;
    allowance := case when action_name = 'login' then 60 else 12 end;
    insert into private.account_attempts (scope, bucket_start, attempts) values (key_name, bucket, 1)
    on conflict (scope, bucket_start) do update set attempts = account_attempts.attempts + 1
      where account_attempts.attempts < allowance
    returning attempts into observed;
    if not found then
      return false;
    end if;
  end if;

  key_name := action_name || ':name:' || login_name;
  allowance := case when action_name = 'login' then 12 else 5 end;
  insert into private.account_attempts (scope, bucket_start, attempts) values (key_name, bucket, 1)
  on conflict (scope, bucket_start) do update set attempts = account_attempts.attempts + 1
    where account_attempts.attempts < allowance
  returning attempts into observed;
  return found;
end;
$$;

revoke all on function public.account_lookup(text) from public, anon, authenticated;
revoke all on function public.account_ensure_profile(uuid) from public, anon, authenticated;
revoke all on function public.account_consume_attempt(text, text, text) from public, anon, authenticated;
grant execute on function public.account_lookup(text) to service_role;
grant execute on function public.account_ensure_profile(uuid) to service_role;
grant execute on function public.account_consume_attempt(text, text, text) to service_role;
