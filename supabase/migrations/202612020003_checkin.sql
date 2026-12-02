create table private.checkin_days (
  business_day date primary key,
  last_rank bigint not null default 0 check (last_rank >= 0)
);

create table private.checkins (
  business_day date not null references private.checkin_days(business_day),
  user_id uuid not null references public.profiles(id) on delete cascade,
  rank bigint not null check (rank > 0),
  checked_at timestamptz not null,
  points integer not null,
  primary key (business_day, user_id),
  unique (business_day, rank)
);

alter table private.checkin_days enable row level security;
alter table private.checkins enable row level security;
revoke all on private.checkin_days, private.checkins from public, anon, authenticated;

create function public.get_checkin_status()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with today as (
    select statement_timestamp() as now,
      (statement_timestamp() at time zone 'Asia/Shanghai')::date as day
  )
  select jsonb_build_object(
    'server_time', today.now,
    'day', today.day,
    'opens_at', (today.day + time '06:00') at time zone 'Asia/Shanghai',
    'count', (select count(*) from private.checkins c where c.business_day = today.day),
    'mine', (
      select jsonb_build_object('rank', c.rank, 'time', c.checked_at, 'points', c.points)
      from private.checkins c where c.business_day = today.day and c.user_id = auth.uid()
    )
  )
  from today
$$;

create function public.submit_checkin(p_day date)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_time timestamptz := statement_timestamp();
  v_local timestamp := v_time at time zone 'Asia/Shanghai';
  v_day date := v_local::date;
  v_rank bigint;
  v_result private.checkins%rowtype;
begin
  if v_user is null then
    raise exception '请登录后签到' using errcode = '42501';
  end if;
  if p_day is distinct from v_day then
    raise exception '签到日期已更新，请刷新后重试' using errcode = '22023';
  end if;
  if v_local::time < time '06:00' then
    raise exception '今天 06:00 开放签到' using errcode = '22023';
  end if;

  insert into private.checkin_days(business_day) values (v_day)
  on conflict (business_day) do nothing;
  perform 1 from private.checkin_days where business_day = v_day for update;

  select * into v_result from private.checkins
  where business_day = v_day and user_id = v_user;

  if not found then
    update private.checkin_days set last_rank = last_rank + 1
    where business_day = v_day returning last_rank into v_rank;

    insert into private.checkins(business_day, user_id, rank, checked_at, points)
    values (v_day, v_user, v_rank, v_time, case when v_rank <= 5 then (12 - 2 * v_rank)::integer else 1 end)
    returning * into v_result;

    perform private.add_points(
      v_user, 'checkin', v_day, v_result.points,
      'checkin:' || v_day::text || ':' || v_user::text,
      '每日签到', jsonb_build_object('rank', v_result.rank, 'time', v_result.checked_at)
    );
  end if;

  return jsonb_build_object('rank', v_result.rank, 'time', v_result.checked_at, 'points', v_result.points);
end
$$;

revoke all on function public.get_checkin_status() from public;
grant execute on function public.get_checkin_status() to anon, authenticated;
revoke all on function public.submit_checkin(date) from public, anon;
grant execute on function public.submit_checkin(date) to authenticated;
