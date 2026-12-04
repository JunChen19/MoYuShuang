-- The client polygon geometry determines which screws keep a blocking plate alive.
-- Only changed levels need a new snapshot. The database test checks all eight.
create function private.screw_sort_layout_v3(p_level integer)
returns jsonb
language sql immutable set search_path = ''
as $$
  select coalesce((select layout from (values
    (1, '{
      "queue": ["rose","sky","amber","teal"],
      "screws": {
        "a1": {"color":"rose","blockers":[]},
        "a2": {"color":"sky","blockers":[]},
        "a3": {"color":"amber","blockers":[]},
        "b1": {"color":"rose","blockers":[]},
        "b2": {"color":"amber","blockers":[]},
        "b3": {"color":"sky","blockers":[]},
        "c1": {"color":"teal","blockers":[]},
        "c2": {"color":"rose","blockers":[]},
        "d1": {"color":"sky","blockers":[]},
        "d2": {"color":"teal","blockers":[]},
        "e1": {"color":"teal","blockers":[]},
        "e2": {"color":"amber","blockers":[]}
      }
    }'::jsonb),
    (8, '{
      "queue": ["sky","violet","amber","rose","teal","lime","rose","sky","teal","violet","amber"],
      "screws": {
        "a1": {"color":"teal","blockers":["b1","b2","b3"]},
        "a2": {"color":"lime","blockers":["b1","b2","b3"]},
        "a3": {"color":"amber","blockers":["b1","b2","b3"]},
        "b1": {"color":"teal","blockers":["c1","c2","d1","d2"]},
        "b2": {"color":"teal","blockers":["c1","c2","d1","d2"]},
        "b3": {"color":"violet","blockers":[]},
        "c1": {"color":"sky","blockers":["d1","d2"]},
        "c2": {"color":"amber","blockers":[]},
        "d1": {"color":"sky","blockers":[]},
        "d2": {"color":"teal","blockers":[]},
        "e1": {"color":"sky","blockers":[]},
        "e2": {"color":"rose","blockers":["f1","f2"]},
        "e3": {"color":"amber","blockers":[]},
        "e4": {"color":"violet","blockers":[]},
        "f1": {"color":"rose","blockers":[]},
        "f2": {"color":"lime","blockers":[]},
        "g1": {"color":"rose","blockers":[]},
        "g2": {"color":"violet","blockers":["h1","h2"]},
        "g3": {"color":"teal","blockers":[]},
        "g4": {"color":"sky","blockers":[]},
        "h1": {"color":"violet","blockers":[]},
        "h2": {"color":"violet","blockers":[]},
        "i1": {"color":"lime","blockers":["j1","j2","j3"]},
        "i2": {"color":"sky","blockers":["j1","j2","j3"]},
        "i3": {"color":"teal","blockers":["j1","j2","j3"]},
        "j1": {"color":"rose","blockers":[]},
        "j2": {"color":"violet","blockers":[]},
        "j3": {"color":"amber","blockers":[]},
        "k1": {"color":"amber","blockers":[]},
        "k2": {"color":"rose","blockers":[]},
        "k3": {"color":"rose","blockers":[]},
        "l1": {"color":"amber","blockers":[]},
        "l2": {"color":"sky","blockers":[]}
      }
    }'::jsonb)
  ) as levels(level, layout) where level = p_level), private.screw_sort_layout_v2(p_level))
$$;

create function private.screw_sort_replay(p_layout jsonb, p_moves text[])
returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  v_screws jsonb := p_layout->'screws';
  v_queue jsonb := p_layout->'queue';
  v_boxes text[] := array[v_queue->>0, v_queue->>1, v_queue->>2];
  v_counts integer[] := array[0, 0, 0];
  v_next integer := 3;
  v_tray text[] := array[]::text[];
  v_move text;
  v_screw jsonb;
  v_color text;
  v_box integer;
  v_size integer;
  v_tray_color text;
  v_kept text[];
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
        v_counts[v_box] := 0;
        v_kept := array[]::text[];
        foreach v_tray_color in array v_tray loop
          if v_tray_color = v_color and v_counts[v_box] < 3 then
            v_counts[v_box] := v_counts[v_box] + 1;
          else
            v_kept := array_append(v_kept, v_tray_color);
          end if;
        end loop;
        v_tray := v_kept;
      end loop;
    end if;
  end loop;

  return cardinality(v_tray) = 0 and v_boxes = array[null, null, null]::text[];
end
$$;

create or replace function private.screw_sort_is_win_v2(p_level integer, p_moves text[])
returns boolean
language sql immutable set search_path = ''
as $$
  select private.screw_sort_replay(private.screw_sort_layout_v2(p_level), p_moves)
$$;

create function private.screw_sort_is_win_v3(p_level integer, p_moves text[])
returns boolean
language sql immutable set search_path = ''
as $$
  select private.screw_sort_replay(private.screw_sort_layout_v3(p_level), p_moves)
$$;

create function private.screw_sort_award(p_level integer, p_moves text[], p_version integer)
returns jsonb
language plpgsql set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_completed integer;
begin
  if v_user is null then
    raise exception '请先登录' using errcode = '42501';
  end if;
  if p_level is null or p_level not between 1 and (case when p_version = 1 then 5 else 8 end) then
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
  if not (case p_version
    when 1 then private.screw_sort_is_win(p_level, p_moves)
    when 2 then private.screw_sort_is_win_v2(p_level, p_moves)
    when 3 then private.screw_sort_is_win_v3(p_level, p_moves)
    else false
  end) then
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

-- Prior RPCs still select the same verifier and share the progression ledger.
create or replace function private.screw_sort_award(p_level integer, p_moves text[], p_three_boxes boolean)
returns jsonb
language sql set search_path = ''
as $$
  select private.screw_sort_award(p_level, p_moves, case when p_three_boxes then 2 else 1 end)
$$;

create function public.screw_sort_complete_v3(p_level integer, p_moves text[])
returns jsonb
language sql security definer set search_path = ''
as $$
  select private.screw_sort_award(p_level, p_moves, 3)
$$;

revoke all on function private.screw_sort_layout_v3(integer), private.screw_sort_replay(jsonb, text[]),
  private.screw_sort_is_win_v3(integer, text[]), private.screw_sort_award(integer, text[], integer),
  public.screw_sort_complete_v3(integer, text[]) from public, anon, authenticated;
grant execute on function public.screw_sort_complete_v3(integer, text[]) to authenticated;
