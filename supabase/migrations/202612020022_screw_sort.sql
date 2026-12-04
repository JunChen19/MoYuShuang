create table private.screw_sort_players (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  completed integer not null default 0 check (completed between 0 and 5)
);

alter table private.screw_sort_players enable row level security;
revoke all on private.screw_sort_players from public, anon, authenticated;

-- The geometry in model.ts determines which screws keep a blocking plate alive.
-- The database test checks this snapshot against that geometry and the color queues.
create function private.screw_sort_layout(p_level integer)
returns jsonb
language sql immutable set search_path = ''
as $$
  select layout from (values
    (1, '{
      "queue": ["amber","teal","violet","rose"],
      "screws": {
        "a1": {"color":"violet","blockers":["c1","c2","c3","c4"]},
        "a2": {"color":"rose","blockers":["c1","c2","c3","c4"]},
        "a3": {"color":"rose","blockers":[]},
        "a4": {"color":"violet","blockers":[]},
        "b1": {"color":"amber","blockers":[]},
        "b2": {"color":"teal","blockers":["c1","c2","c3","c4"]},
        "b3": {"color":"amber","blockers":[]},
        "b4": {"color":"teal","blockers":[]},
        "c1": {"color":"amber","blockers":[]},
        "c2": {"color":"teal","blockers":[]},
        "c3": {"color":"violet","blockers":[]},
        "c4": {"color":"rose","blockers":[]}
      }
    }'::jsonb),
    (2, '{
      "queue": ["teal","rose","amber","violet"],
      "screws": {
        "a1": {"color":"amber","blockers":["b1","b2","b3","b4","c1","c2","c3","c4"]},
        "a2": {"color":"violet","blockers":["c1","c2","c3","c4"]},
        "a3": {"color":"violet","blockers":["c1","c2","c3","c4"]},
        "a4": {"color":"amber","blockers":["b1","b2","b3","b4","c1","c2","c3","c4"]},
        "b1": {"color":"teal","blockers":["c1","c2","c3","c4"]},
        "b2": {"color":"rose","blockers":[]},
        "b3": {"color":"teal","blockers":[]},
        "b4": {"color":"rose","blockers":[]},
        "c1": {"color":"amber","blockers":[]},
        "c2": {"color":"teal","blockers":[]},
        "c3": {"color":"rose","blockers":[]},
        "c4": {"color":"violet","blockers":[]}
      }
    }'::jsonb),
    (3, '{
      "queue": ["violet","amber","rose","teal"],
      "screws": {
        "a1": {"color":"rose","blockers":[]},
        "a2": {"color":"teal","blockers":["c1","c2","c3"]},
        "a3": {"color":"amber","blockers":[]},
        "b1": {"color":"teal","blockers":["c1","c2","c3"]},
        "b2": {"color":"violet","blockers":["c1","c2","c3","d1","d2","d3"]},
        "b3": {"color":"rose","blockers":["d1","d2","d3"]},
        "c1": {"color":"violet","blockers":[]},
        "c2": {"color":"teal","blockers":["d1","d2","d3"]},
        "c3": {"color":"amber","blockers":[]},
        "d1": {"color":"amber","blockers":[]},
        "d2": {"color":"rose","blockers":[]},
        "d3": {"color":"violet","blockers":[]}
      }
    }'::jsonb),
    (4, '{
      "queue": ["teal","amber","sky","rose","violet"],
      "screws": {
        "a1": {"color":"sky","blockers":[]},
        "a2": {"color":"violet","blockers":["c1","c2","c3","d1","d2","d3"]},
        "a3": {"color":"amber","blockers":["d1","d2","d3","e1","e2","e3"]},
        "b1": {"color":"teal","blockers":["c1","c2","c3"]},
        "b2": {"color":"violet","blockers":["c1","c2","c3"]},
        "b3": {"color":"rose","blockers":["d1","d2","d3","e1","e2","e3"]},
        "c1": {"color":"amber","blockers":[]},
        "c2": {"color":"sky","blockers":["e1","e2","e3"]},
        "c3": {"color":"rose","blockers":["d1","d2","d3"]},
        "d1": {"color":"sky","blockers":[]},
        "d2": {"color":"rose","blockers":["e1","e2","e3"]},
        "d3": {"color":"violet","blockers":[]},
        "e1": {"color":"teal","blockers":[]},
        "e2": {"color":"teal","blockers":[]},
        "e3": {"color":"amber","blockers":[]}
      }
    }'::jsonb),
    (5, '{
      "queue": ["rose","violet","lime","sky","teal","amber"],
      "screws": {
        "a1": {"color":"sky","blockers":["d1","d2","d3","e1","e2","e3"]},
        "a2": {"color":"amber","blockers":["c1","c2","c3","e1","e2","e3"]},
        "a3": {"color":"teal","blockers":["c1","c2","c3"]},
        "b1": {"color":"amber","blockers":["f1","f2","f3"]},
        "b2": {"color":"sky","blockers":["c1","c2","c3","d1","d2","d3","f1","f2","f3"]},
        "b3": {"color":"teal","blockers":[]},
        "c1": {"color":"lime","blockers":["d1","d2","d3"]},
        "c2": {"color":"amber","blockers":["e1","e2","e3","f1","f2","f3"]},
        "c3": {"color":"rose","blockers":[]},
        "d1": {"color":"lime","blockers":[]},
        "d2": {"color":"violet","blockers":["e1","e2","e3","f1","f2","f3"]},
        "d3": {"color":"teal","blockers":["e1","e2","e3"]},
        "e1": {"color":"sky","blockers":[]},
        "e2": {"color":"rose","blockers":[]},
        "e3": {"color":"violet","blockers":["f1","f2","f3"]},
        "f1": {"color":"rose","blockers":[]},
        "f2": {"color":"lime","blockers":[]},
        "f3": {"color":"violet","blockers":[]}
      }
    }'::jsonb)
  ) as levels(level, layout) where level = p_level
$$;

create function private.screw_sort_is_win(p_level integer, p_moves text[])
returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  v_layout jsonb := private.screw_sort_layout(p_level);
  v_screws jsonb := v_layout->'screws';
  v_queue jsonb := v_layout->'queue';
  v_boxes text[] := array[v_queue->>0, v_queue->>1];
  v_counts integer[] := array[0, 0];
  v_next integer := 2;
  v_tray text[] := array[]::text[];
  v_move text;
  v_screw jsonb;
  v_color text;
  v_box integer;
  v_size integer;
begin
  if v_screws is null or array_ndims(p_moves) is distinct from 1 then
    return false;
  end if;
  select count(*) into v_size from jsonb_object_keys(v_screws);
  if cardinality(p_moves) <> v_size then
    return false;
  end if;

  foreach v_move in array p_moves loop
    v_screw := v_screws->v_move;
    if v_screw is null or v_screws ?| array(select jsonb_array_elements_text(v_screw->'blockers')) then
      return false;
    end if;
    v_screws := v_screws - v_move;
    v_color := v_screw->>'color';
    v_box := array_position(v_boxes, v_color);
    if v_box is null then
      v_tray := array_append(v_tray, v_color);
      if cardinality(v_tray) >= 5 then
        return false;
      end if;
    else
      v_counts[v_box] := v_counts[v_box] + 1;
      while v_counts[v_box] = 3 loop
        v_color := v_queue->>v_next;
        v_boxes[v_box] := v_color;
        exit when v_color is null;
        v_next := v_next + 1;
        v_size := cardinality(v_tray);
        v_tray := array_remove(v_tray, v_color);
        v_counts[v_box] := v_size - cardinality(v_tray);
      end loop;
    end if;
  end loop;

  return cardinality(v_tray) = 0 and v_boxes = array[null, null]::text[];
end
$$;

create function public.screw_sort_state()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('completed', coalesce(
    (select completed from private.screw_sort_players where user_id = auth.uid()), 0))
$$;

create function public.screw_sort_complete(p_level integer, p_moves text[])
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_completed integer;
begin
  if v_user is null then
    raise exception '请先登录' using errcode = '42501';
  end if;
  if p_level is null or p_level not between 1 and 5 then
    raise exception '关卡不存在' using errcode = '22023';
  end if;

  insert into private.screw_sort_players (user_id) values (v_user)
  on conflict (user_id) do nothing;
  select completed into v_completed from private.screw_sort_players where user_id = v_user for update;

  if p_level <= v_completed then
    return jsonb_build_object('completed', v_completed, 'awarded', 0);
  end if;
  if p_level <> v_completed + 1 then
    raise exception '请先完成前一关' using errcode = '22023';
  end if;
  if not private.screw_sort_is_win(p_level, p_moves) then
    raise exception '拆螺丝通关记录无效' using errcode = '22023';
  end if;

  update private.screw_sort_players set completed = p_level where user_id = v_user;
  perform private.add_points(
    v_user, 'game', (statement_timestamp() at time zone 'Asia/Shanghai')::date,
    3, 'screw-sort:' || v_user || ':' || p_level, '拆螺丝通关',
    jsonb_build_object('kind', 'screw-sort', 'level', p_level)
  );
  return jsonb_build_object('completed', p_level, 'awarded', 3);
end
$$;

revoke all on function private.screw_sort_layout(integer), private.screw_sort_is_win(integer, text[]),
  public.screw_sort_state(), public.screw_sort_complete(integer, text[]) from public, anon, authenticated;
grant execute on function public.screw_sort_state(), public.screw_sort_complete(integer, text[]) to authenticated;
