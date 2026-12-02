create table private.gomoku_players (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  game_id uuid not null unique default gen_random_uuid(),
  board integer[] not null default array_fill(0, array[225])
    check (cardinality(board) = 225),
  status text not null default 'playing' check (status in ('playing', 'win', 'loss', 'draw')),
  ply integer not null default 0 check (ply between 0 and 225),
  streak integer not null default 0 check (streak >= 0),
  best integer not null default 0 check (best >= streak)
);

alter table private.gomoku_players enable row level security;
revoke all on private.gomoku_players from public, anon, authenticated;

-- Score a vacant cell for the given color. The center is the proposed stone.
create function private.gomoku_score(p_board integer[], p_cell integer, p_color integer)
returns integer
language plpgsql immutable set search_path = ''
as $$
declare
  v_rows integer[] := array[0,1,1,1];
  v_cols integer[] := array[1,0,1,-1];
  v_row integer;
  v_col integer;
  v_length integer;
  v_open integer;
  v_score integer := 0;
  v_stone integer;
begin
  for v_axis in 1..4 loop
    v_length := 1;
    v_open := 0;
    for v_sign in -1..1 by 2 loop
      v_row := p_cell / 15 + v_sign * v_rows[v_axis];
      v_col := p_cell % 15 + v_sign * v_cols[v_axis];
      while v_row between 0 and 14 and v_col between 0 and 14 loop
        v_stone := p_board[v_row * 15 + v_col + 1];
        if v_stone = 0 then
          v_open := v_open + 1;
        end if;
        exit when v_stone <> p_color;
        v_length := v_length + 1;
        v_row := v_row + v_sign * v_rows[v_axis];
        v_col := v_col + v_sign * v_cols[v_axis];
      end loop;
    end loop;
    if v_length >= 5 then
      return 100000;
    end if;
    v_score := v_score + case
      when v_open = 0 then 0
      when v_length = 4 and v_open = 2 then 1000
      when v_length = 4 then 300
      when v_length = 3 and v_open = 2 then 100
      when v_length = 3 then 20
      when v_length = 2 then 6 * v_open
      else 0
    end;
  end loop;
  return v_score;
end
$$;

create function private.gomoku_ai_cell(p_board integer[])
returns integer
language plpgsql immutable set search_path = ''
as $$
declare
  v_best_cell integer;
  v_best_score integer := -1;
  v_attack integer;
  v_defense integer;
  v_score integer;
begin
  for v_cell in 0..224 loop
    continue when p_board[v_cell + 1] <> 0;
    v_attack := private.gomoku_score(p_board, v_cell, 2);
    if v_attack = 100000 then
      return v_cell;
    end if;
    v_defense := private.gomoku_score(p_board, v_cell, 1);
    v_score := (v_attack + v_defense * 2) * 20
      + 14 - abs(v_cell / 15 - 7) - abs(v_cell % 15 - 7);
    if v_score > v_best_score then
      v_best_cell := v_cell;
      v_best_score := v_score;
    end if;
  end loop;
  return v_best_cell;
end
$$;

create function private.gomoku_snapshot(p_player private.gomoku_players)
returns jsonb
language sql immutable set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_player.game_id,
    'board', coalesce(p_player.board, array_fill(0, array[225])),
    'status', coalesce(p_player.status, 'idle'),
    'streak', coalesce(p_player.streak, 0),
    'best', coalesce(p_player.best, 0)
  )
$$;

create function public.gomoku_state()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select private.gomoku_snapshot(
    (select gp from private.gomoku_players gp where gp.user_id = auth.uid())
  )
$$;

create function public.gomoku_start()
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_player private.gomoku_players;
begin
  if v_user is null then
    raise exception '请先登录' using errcode = '42501';
  end if;

  insert into private.gomoku_players (user_id) values (v_user)
  on conflict (user_id) do update
    set game_id = excluded.game_id, board = excluded.board,
        status = excluded.status, ply = excluded.ply
    where gomoku_players.status <> 'playing';

  select * into strict v_player from private.gomoku_players where user_id = v_user;
  return private.gomoku_snapshot(v_player);
end
$$;

create function public.gomoku_move(p_game uuid, p_ply integer, p_cell integer)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_player private.gomoku_players;
  v_ai_cell integer;
begin
  if auth.uid() is null then
    raise exception '请先登录' using errcode = '42501';
  end if;

  select * into v_player from private.gomoku_players where user_id = auth.uid() for update;
  if not found or p_game is distinct from v_player.game_id
    or p_ply is distinct from v_player.ply or v_player.status <> 'playing' then
    return private.gomoku_snapshot(v_player);
  end if;

  if p_cell is null or p_cell not between 0 and 224 or v_player.board[p_cell + 1] <> 0 then
    raise exception '请选择棋盘上的空位' using errcode = '22023';
  end if;

  if private.gomoku_score(v_player.board, p_cell, 1) = 100000 then
    v_player.status := 'win';
  end if;
  v_player.board[p_cell + 1] := 1;
  v_player.ply := v_player.ply + 1;

  if v_player.status = 'playing' and v_player.ply < 225 then
    v_ai_cell := private.gomoku_ai_cell(v_player.board);
    if private.gomoku_score(v_player.board, v_ai_cell, 2) = 100000 then
      v_player.status := 'loss';
    end if;
    v_player.board[v_ai_cell + 1] := 2;
    v_player.ply := v_player.ply + 1;
  end if;

  if v_player.status = 'playing' and v_player.ply = 225 then
    v_player.status := 'draw';
  end if;

  if v_player.status = 'win' then
    v_player.streak := v_player.streak + 1;
    v_player.best := greatest(v_player.best, v_player.streak);
    perform private.add_points(v_player.user_id, 'game',
      (statement_timestamp() at time zone 'Asia/Shanghai')::date,
      5, 'gomoku:' || v_player.game_id, '五子棋胜利',
      jsonb_build_object('kind', 'gomoku', 'game_id', v_player.game_id));
  elsif v_player.status in ('loss', 'draw') then
    v_player.streak := 0;
  end if;

  update private.gomoku_players
  set board = v_player.board, status = v_player.status, ply = v_player.ply,
      streak = v_player.streak, best = v_player.best
  where user_id = v_player.user_id;
  return private.gomoku_snapshot(v_player);
end
$$;

create function public.gomoku_rankings()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('nickname', p.nickname,
    'short_id', p.short_id, 'best', gp.best) order by gp.best desc, p.short_id), '[]'::jsonb)
  from private.gomoku_players gp
  join public.profiles p on p.id = gp.user_id
  where gp.best > 0
$$;

revoke all on function private.gomoku_score(integer[], integer, integer) from public, anon, authenticated;
revoke all on function private.gomoku_ai_cell(integer[]) from public, anon, authenticated;
revoke all on function private.gomoku_snapshot(private.gomoku_players) from public, anon, authenticated;

revoke all on function public.gomoku_state(), public.gomoku_start(),
  public.gomoku_move(uuid, integer, integer), public.gomoku_rankings() from public, anon, authenticated;
grant execute on function public.gomoku_state(), public.gomoku_start(),
  public.gomoku_move(uuid, integer, integer) to authenticated;
grant execute on function public.gomoku_rankings() to anon, authenticated;
