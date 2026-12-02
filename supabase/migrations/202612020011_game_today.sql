alter function public.submit_game_claim(date, integer, text[], uuid, integer) set schema private;
revoke all on function private.submit_game_claim(date, integer, text[], uuid, integer)
  from public, anon, authenticated, service_role;

create function public.submit_game_claim(
  p_usage_day date, p_minutes integer, p_paths text[], p_request_id uuid, p_version integer default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  if p_usage_day is distinct from (clock_timestamp() at time zone 'Asia/Shanghai')::date then
    raise exception '只可申报或修改上海时间当天的游戏时长';
  end if;
  v_result := private.submit_game_claim(p_usage_day, p_minutes, p_paths, p_request_id, p_version);
  -- Lock contention or processing can carry a request past midnight.
  if p_usage_day is distinct from (clock_timestamp() at time zone 'Asia/Shanghai')::date then
    raise exception '只可申报或修改上海时间当天的游戏时长';
  end if;
  return v_result;
end;
$$;

revoke all on function public.submit_game_claim(date, integer, text[], uuid, integer) from public, anon;
grant execute on function public.submit_game_claim(date, integer, text[], uuid, integer) to authenticated;
