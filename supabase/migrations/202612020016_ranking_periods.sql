create function public.get_rankings(
  p_board text, p_day date, p_cursor jsonb, p_limit integer, p_period text
) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_day date := coalesce(p_day, (p_cursor->>'day')::date, (statement_timestamp() at time zone 'Asia/Shanghai')::date);
  v_start_day date;
  v_end_day date;
  v_checkin_order boolean := p_board = 'checkin' and p_period = 'day';
  v_limit integer := greatest(1, least(coalesce(p_limit, 20), 100));
begin
  if p_board is null or p_board not in ('total', 'checkin', 'story', 'game') then
    raise exception 'Invalid ranking board' using errcode = '22023';
  end if;

  case p_period
    when 'day' then
      v_start_day := v_day;
      v_end_day := v_day;
    when 'week' then
      v_start_day := v_day - (extract(isodow from v_day)::integer - 1);
      v_end_day := v_start_day + 6;
    when 'month' then
      v_start_day := date_trunc('month', v_day::timestamp)::date;
      v_end_day := (v_start_day + interval '1 month')::date - 1;
    when 'all' then
      v_day := null;
    else
      raise exception 'Invalid ranking period' using errcode = '22023';
  end case;

  if p_cursor ? 'period' and (
    p_cursor->>'period' is distinct from p_period
    or p_cursor->>'board' is distinct from p_board
    or (p_cursor->>'start_day')::date is distinct from v_start_day
  ) then
    raise exception 'Cursor does not match ranking selection' using errcode = '22023';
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
        min((l.detail->>'rank')::bigint) filter (where v_checkin_order) as checkin_rank,
        min(coalesce((l.detail->>'time')::timestamptz, l.created_at))
          filter (where v_checkin_order) as checkin_time,
        count(distinct l.business_day) filter (where l.category = 'checkin' and l.amount > 0) as checkin_days,
        coalesce(sum(sign(l.amount) * (l.detail->>'minutes')::integer)
          filter (where p_board = 'game'), 0)::bigint as minutes
      from private.points_ledger l
      where (p_board = 'total' or l.category = p_board)
        and (v_start_day is null or l.business_day between v_start_day and v_end_day)
      group by l.user_id
      having sum(l.amount) <> 0
    ), ranked as (
      select s.*, p.nickname, p.short_id,
        case when v_checkin_order then s.checkin_rank else rank() over (order by s.points desc) end as rank,
        case when v_checkin_order then s.checkin_rank else -s.points end as sort_key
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
      'day', v_day,
      'period', p_period,
      'start_day', v_start_day,
      'end_day', v_end_day,
      'as_of', statement_timestamp(),
      'rows', coalesce((select jsonb_agg(public_row order by sort_key, short_id::text) from page), '[]'::jsonb),
      'mine', (select public_row from visible where user_id = auth.uid()),
      'next_cursor', case when (select count(*) from candidates) > v_limit then (
        select jsonb_build_object(
          'sort_key', sort_key, 'short_id', short_id::text, 'day', v_day,
          'period', p_period, 'board', p_board, 'start_day', v_start_day
        )
        from page order by sort_key desc, short_id::text desc limit 1
      ) end
    )
  );
end
$$;

revoke all on function public.get_rankings(text, date, jsonb, integer, text) from public;
grant execute on function public.get_rankings(text, date, jsonb, integer, text) to anon, authenticated;

-- Keep the original defaults for the lobby, profile, and older clients.
create or replace function public.get_rankings(
  p_board text default 'total', p_day date default null,
  p_cursor jsonb default null, p_limit integer default 20
) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select public.get_rankings(p_board, p_day, p_cursor, p_limit,
    case when p_board = 'total' then 'all' else 'day' end)
$$;
