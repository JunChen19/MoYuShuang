create schema if not exists private;

create table private.points_ledger (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  category text not null check (category in ('checkin', 'story', 'game')),
  business_day date not null,
  amount integer not null,
  event text not null unique,
  reason text not null,
  detail jsonb not null default '{}',
  original_event text references private.points_ledger(event),
  created_at timestamptz not null default clock_timestamp()
);

create index points_ledger_day_category on private.points_ledger (business_day, category, user_id);
create index points_ledger_personal on private.points_ledger (user_id, id desc);
alter table private.points_ledger enable row level security;
revoke all on private.points_ledger from public, anon, authenticated;

create function private.add_points(
  p_user uuid, p_category text, p_day date, p_amount integer, p_event text,
  p_reason text, p_detail jsonb default '{}'
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_original private.points_ledger%rowtype;
  v_detail jsonb := coalesce(p_detail, '{}'::jsonb);
begin
  if v_detail ? 'original_event' then
    select * into v_original from private.points_ledger
      where event = v_detail->>'original_event';
    if not found or v_original.user_id is distinct from p_user
      or v_original.category is distinct from p_category
      or v_original.business_day is distinct from p_day then
      raise exception 'Invalid original points event';
    end if;
    v_detail := v_original.detail || v_detail;
  end if;

  insert into private.points_ledger
    (user_id, category, business_day, amount, event, reason, detail, original_event)
  values (p_user, p_category, p_day, p_amount, p_event, p_reason, v_detail, v_detail->>'original_event')
  on conflict (event) do nothing;
end
$$;

create function private.points_summary(p_user uuid, p_day date)
returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'total', coalesce(sum(amount), 0),
    'checkin', coalesce(sum(amount) filter (where category = 'checkin'), 0),
    'story', coalesce(sum(amount) filter (where category = 'story'), 0),
    'game', coalesce(sum(amount) filter (where category = 'game'), 0)
  )
  from private.points_ledger
  where user_id = p_user and (p_day is null or business_day = p_day)
$$;

create function public.my_points_summary()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select private.points_summary(auth.uid(), null)
$$;

create function public.my_points_history(
  p_day date default null, p_category text default null,
  p_cursor bigint default null, p_limit integer default 20
) returns jsonb
language sql stable security definer set search_path = ''
as $$
  with settings as (
    select greatest(1, least(coalesce(p_limit, 20), 100)) as page_size
  ), candidates as (
    select id, category, business_day as day, amount, reason, created_at
    from private.points_ledger
    where user_id = auth.uid()
      and (p_day is null or business_day = p_day)
      and (p_category is null or category = p_category)
      and (p_cursor is null or id < p_cursor)
    order by id desc
    limit (select page_size + 1 from settings)
  ), page as (
    select * from candidates order by id desc limit (select page_size from settings)
  )
  select jsonb_build_object(
    'totals', private.points_summary(auth.uid(), p_day),
    'rows', coalesce((select jsonb_agg(to_jsonb(page) order by id desc) from page), '[]'::jsonb),
    'next_cursor', case when (select count(*) from candidates) > (select page_size from settings)
      then (select min(id) from page) end
  )
$$;

create function public.get_rankings(
  p_board text default 'total', p_day date default null,
  p_cursor jsonb default null, p_limit integer default 20
) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_day date := coalesce(p_day, (p_cursor->>'day')::date, (statement_timestamp() at time zone 'Asia/Shanghai')::date);
  v_limit integer := greatest(1, least(coalesce(p_limit, 20), 100));
begin
  if p_board is null or p_board not in ('total', 'checkin', 'story', 'game') then
    raise exception 'Invalid ranking board' using errcode = '22023';
  end if;

  return (
    with sums as (
      select l.user_id,
        sum(l.amount) as points,
        coalesce(sum(l.amount) filter (where l.category = 'checkin'), 0) as checkin,
        coalesce(sum(l.amount) filter (where l.category = 'story'), 0) as story,
        coalesce(sum(l.amount) filter (where l.category = 'game'), 0) as game,
        coalesce(sum(l.amount) filter (
          where l.category = 'story' and coalesce(l.detail->>'kind',
            case when l.amount in (5, -5) then 'post' else 'like' end) = 'post'
        ), 0) as post_points,
        min((l.detail->>'rank')::bigint) filter (where p_board = 'checkin') as checkin_rank,
        min(coalesce((l.detail->>'time')::timestamptz, l.created_at))
          filter (where p_board = 'checkin') as checkin_time,
        coalesce(sum(sign(l.amount) * (l.detail->>'minutes')::integer)
          filter (where p_board = 'game'), 0)::bigint as minutes
      from private.points_ledger l
      where p_board = 'total' or (l.category = p_board and l.business_day = v_day)
      group by l.user_id
      having sum(l.amount) <> 0
    ), ranked as (
      select s.*, p.nickname, p.short_id,
        case when p_board = 'checkin' then s.checkin_rank else rank() over (order by s.points desc) end as rank,
        case when p_board = 'checkin' then s.checkin_rank else -s.points end as sort_key
      from sums s
      join public.profiles p on p.id = s.user_id
    ), visible as (
      select *, to_jsonb(ranked) - 'user_id' - 'sort_key'
        || jsonb_build_object('like_points', story - post_points) as public_row
      from ranked
    ), candidates as (
      select * from visible
      where p_cursor is null or (sort_key, short_id::text) >
        ((p_cursor->>'sort_key')::bigint, p_cursor->>'short_id')
      order by sort_key, short_id::text
      limit v_limit + 1
    ), page as (
      select * from candidates order by sort_key, short_id::text limit v_limit
    )
    select jsonb_build_object(
      'day', case when p_board <> 'total' then v_day end,
      'as_of', statement_timestamp(),
      'rows', coalesce((select jsonb_agg(public_row order by sort_key, short_id::text) from page), '[]'::jsonb),
      'mine', (select public_row from visible where user_id = auth.uid()),
      'next_cursor', case when (select count(*) from candidates) > v_limit then (
        select jsonb_build_object(
          'sort_key', sort_key, 'short_id', short_id::text, 'day', case when p_board <> 'total' then v_day end
        )
        from page order by sort_key desc, short_id::text desc limit 1
      ) end
    )
  );
end
$$;

revoke all on function private.add_points(uuid, text, date, integer, text, text, jsonb) from public, anon, authenticated;
revoke all on function private.points_summary(uuid, date) from public, anon, authenticated;
revoke all on function public.my_points_summary() from public, anon;
revoke all on function public.my_points_history(date, text, bigint, integer) from public, anon;
revoke all on function public.get_rankings(text, date, jsonb, integer) from public;
grant execute on function public.my_points_summary() to authenticated;
grant execute on function public.my_points_history(date, text, bigint, integer) to authenticated;
grant execute on function public.get_rankings(text, date, jsonb, integer) to anon, authenticated;
