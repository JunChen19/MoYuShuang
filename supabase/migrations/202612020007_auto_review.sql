create table private.auto_review_settings (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false,
  version integer not null default 1,
  updated_at timestamptz not null default clock_timestamp(),
  updated_by uuid
);
insert into private.auto_review_settings default values;

create table private.auto_review_setting_events (
  version integer primary key,
  old_enabled boolean not null,
  new_enabled boolean not null,
  actor_id uuid not null,
  occurred_at timestamptz not null
);

create table private.auto_review_runs (
  id uuid primary key default gen_random_uuid(),
  scheduled_at timestamptz not null unique,
  started_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz,
  settings_version integer not null
);

create table private.auto_review_tasks (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references private.auto_review_runs(id),
  claim_id uuid not null references public.game_claims(id) on delete cascade,
  claim_version integer not null,
  rule_version integer not null default 1,
  status text not null default 'pending' check (status in ('pending','leased','approved','manual','skipped')),
  reason text,
  attempts integer not null default 0,
  failure_count integer not null default 0,
  available_at timestamptz not null default clock_timestamp(),
  lease_token uuid,
  lease_until timestamptz,
  unique(run_id, claim_id, claim_version)
);
create index auto_review_tasks_claim on private.auto_review_tasks(claim_id, claim_version, status);
create index auto_review_tasks_run on private.auto_review_tasks(run_id, id);
create index auto_review_tasks_queue on private.auto_review_tasks(available_at, id) where status in ('pending','leased');

create function private.auto_review_require_admin() returns void
language plpgsql stable set search_path = '' as $$
begin
  if public.my_role() is distinct from 'admin' then raise exception '仅管理员可以管理自动复核' using errcode = '42501'; end if;
end;
$$;

create function private.auto_review_hour(p_time timestamptz) returns timestamptz
language sql stable set search_path = '' as $$
  select date_trunc('hour', p_time, 'Asia/Shanghai');
$$;

create function private.auto_review_finish_runs() returns void
language sql set search_path = '' as $$
  update private.auto_review_runs r set finished_at = clock_timestamp()
    where r.finished_at is null and not exists (
      select 1 from private.auto_review_tasks t where t.run_id = r.id and t.status in ('pending','leased')
    );
$$;

create function public.get_auto_review_settings() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_settings private.auto_review_settings%rowtype;
begin
  perform private.auto_review_require_admin();
  select * into v_settings from private.auto_review_settings;
  return to_jsonb(v_settings) - 'singleton' || jsonb_build_object(
    'next_run_at', case when v_settings.enabled then private.auto_review_hour(clock_timestamp()) + interval '1 hour' end
  );
end;
$$;

create function public.set_auto_review_settings(p_enabled boolean, p_version integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_settings private.auto_review_settings%rowtype;
  v_now timestamptz;
begin
  perform private.auto_review_require_admin();
  if p_enabled is null or p_version is null then raise exception '设置无效'; end if;
  select * into v_settings from private.auto_review_settings for update;
  if v_settings.version <> p_version then
    return public.get_auto_review_settings() || jsonb_build_object('conflict', true);
  end if;
  if v_settings.enabled <> p_enabled then
    v_now := clock_timestamp();
    update private.auto_review_settings set enabled = p_enabled, version = version + 1,
      updated_at = v_now, updated_by = auth.uid();
    insert into private.auto_review_setting_events
      values (v_settings.version + 1, v_settings.enabled, p_enabled, auth.uid(), v_now);
    update private.auto_review_tasks set status = 'skipped', reason = 'settings_changed',
      lease_until = null where status in ('pending','leased');
    perform private.auto_review_finish_runs();
  end if;
  return public.get_auto_review_settings() || jsonb_build_object('conflict', false);
end;
$$;

create function private.auto_review_tick() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_settings private.auto_review_settings%rowtype;
  v_hour timestamptz;
  v_run uuid;
begin
  select * into v_settings from private.auto_review_settings for update;
  if not v_settings.enabled then return; end if;

  update private.auto_review_tasks t set status = 'skipped', reason = 'claim_changed',
    lease_until = null
    where t.status in ('pending','leased') and not exists (
      select 1 from public.game_claims c
      where c.id = t.claim_id and c.version = t.claim_version and c.status = 'pending'
    );

  update private.auto_review_tasks set
    status = case when attempts >= 3 then 'manual' else 'pending' end,
    reason = 'lease_expired', failure_count = failure_count + 1, lease_token = null, lease_until = null
    where status = 'leased' and lease_until <= clock_timestamp();

  v_hour := private.auto_review_hour(clock_timestamp());
  if v_hour > private.auto_review_hour(v_settings.updated_at) then
    insert into private.auto_review_runs(scheduled_at, settings_version) values (v_hour, v_settings.version)
      on conflict (scheduled_at) do nothing returning id into v_run;
    if v_run is not null then
      insert into private.auto_review_tasks(run_id, claim_id, claim_version)
      select v_run, c.id, c.version from public.game_claims c
      where c.status = 'pending' and c.updated_at <= v_hour
        and not exists (
          select 1 from private.auto_review_tasks t
          where t.claim_id = c.id and t.claim_version = c.version and t.status <> 'skipped'
        );
    end if;
  end if;
  perform private.auto_review_finish_runs();
end;
$$;

create function public.claim_auto_review_task() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  perform private.auto_review_tick();
  with candidate as (
    select t.id, c.usage_day, c.minutes
    from private.auto_review_tasks t
    join private.auto_review_runs r on r.id = t.run_id
    join private.auto_review_settings s on s.enabled and s.version = r.settings_version
    join public.game_claims c on c.id = t.claim_id and c.version = t.claim_version and c.status = 'pending'
    where t.status = 'pending' and t.available_at <= clock_timestamp()
    order by r.scheduled_at, t.available_at, t.id
    limit 1
    for update of t skip locked
  )
  update private.auto_review_tasks t set status = 'leased', attempts = attempts + 1,
    lease_token = gen_random_uuid(), lease_until = clock_timestamp() + interval '3 minutes'
  from candidate c where t.id = c.id returning jsonb_build_object(
    'id', t.id, 'lease_token', t.lease_token, 'lease_until', t.lease_until,
    'usage_day', c.usage_day, 'minutes', c.minutes, 'rule_version', t.rule_version
  ) into v_result;
  return v_result;
end;
$$;

create function public.auto_review_evidence_paths(p_task_id uuid, p_lease_token uuid) returns text[]
language sql security definer set search_path = '' as $$
  select c.evidence_paths
  from private.auto_review_tasks t
  join private.auto_review_runs r on r.id = t.run_id
  join private.auto_review_settings s on s.enabled and s.version = r.settings_version
  join public.game_claims c on c.id = t.claim_id and c.version = t.claim_version and c.status = 'pending'
  where t.id = p_task_id and t.lease_token = p_lease_token and t.status = 'leased'
    and t.lease_until > clock_timestamp() + interval '35 seconds';
$$;

create function public.submit_auto_review_result(
  p_task_id uuid, p_lease_token uuid, p_outcome text, p_reason text, p_recognized_minutes integer default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_settings private.auto_review_settings%rowtype;
  v_task private.auto_review_tasks%rowtype;
  v_claim public.game_claims%rowtype;
  v_version integer;
  v_status text;
  v_reason text;
begin
  select * into v_settings from private.auto_review_settings for update;
  select * into v_task from private.auto_review_tasks where id = p_task_id for update;
  if v_task.id is null or p_lease_token is null or v_task.lease_token is distinct from p_lease_token then
    return jsonb_build_object('status', 'skipped', 'reason', 'lease_invalid');
  end if;
  if v_task.status <> 'leased' then
    return jsonb_build_object('status', v_task.status, 'reason', v_task.reason);
  end if;
  if v_task.lease_until <= clock_timestamp() then
    return jsonb_build_object('status', 'skipped', 'reason', 'lease_expired');
  end if;
  select settings_version into v_version from private.auto_review_runs where id = v_task.run_id;
  select * into v_claim from public.game_claims where id = v_task.claim_id for update;
  if v_task.lease_until <= clock_timestamp() then
    return jsonb_build_object('status', 'skipped', 'reason', 'lease_expired');
  end if;
  if not v_settings.enabled or v_settings.version <> v_version then
    v_status := 'skipped';
    v_reason := 'settings_changed';
  elsif v_claim.id is null or v_claim.version <> v_task.claim_version or v_claim.status <> 'pending' then
    v_status := 'skipped';
    v_reason := 'claim_changed';
  elsif p_outcome = 'approve' and p_recognized_minutes = v_claim.minutes then
    perform private.decide_game_claim(v_task.claim_id, v_task.claim_version, 'approve', '系统自动通过',
      md5('auto-review:' || v_task.claim_id::text || ':' || v_task.claim_version::text)::uuid,
      'system', null, jsonb_build_object('run_id', v_task.run_id, 'task_id', v_task.id,
        'settings_version', v_version, 'rule_version', v_task.rule_version, 'recognized_minutes', p_recognized_minutes));
    v_status := 'approved';
    v_reason := 'matched';
  elsif p_outcome = 'manual' and p_reason in (
    'unsupported_layout','low_confidence','ambiguous_date','wrong_date','unknown_app','ambiguous_duration',
    'duplicate_evidence','minutes_mismatch','invalid_image','unsupported_rules'
  ) then
    v_status := 'manual';
    v_reason := p_reason;
  elsif p_outcome = 'retry' and p_reason in ('storage_unavailable','ocr_unavailable') then
    v_status := case when v_task.attempts < 3 then 'pending' else 'manual' end;
    v_reason := p_reason;
  else
    raise exception '无效的识图结论';
  end if;
  update private.auto_review_tasks set status = v_status, reason = v_reason,
    failure_count = failure_count + case when p_outcome = 'retry' and v_status <> 'skipped' then 1 else 0 end,
    available_at = case when v_status = 'pending' then clock_timestamp() + interval '1 minute' else available_at end,
    lease_until = null where id = p_task_id;
  perform private.auto_review_finish_runs();
  return jsonb_build_object('status', v_status, 'reason', v_reason);
end;
$$;

create function public.get_game_auto_review_status(p_claim_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_staff boolean := public.my_role() in ('admin', 'moderator');
  v_status text;
  v_reason text;
begin
  select case when t.status = 'manual' then 'manual' else 'pending' end, t.reason
    into v_status, v_reason from public.game_claims c
    left join private.auto_review_tasks t on t.claim_id = c.id and t.claim_version = c.version and t.status = 'manual'
    where c.id = p_claim_id and c.status = 'pending' and (c.user_id = auth.uid() or v_staff);
  return jsonb_build_object('status', v_status, 'reason', case when v_staff then v_reason end);
end;
$$;

create function public.list_auto_review_runs(p_limit integer default 30, p_before timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.auto_review_require_admin();
  return (
    select coalesce(jsonb_agg(to_jsonb(summary) order by summary.scheduled_at desc), '[]')
    from (
      select r.id, r.scheduled_at, r.started_at, r.finished_at,
        case when r.finished_at is null then 'running'
          when count(t.id) filter (where t.failure_count > 0) > 0 then 'partial_failure'
          else 'completed' end as status,
        count(t.id) as candidate_count,
        count(t.id) filter (where t.status = 'approved') as approved_count,
        count(t.id) filter (where t.status = 'manual') as manual_count,
        count(t.id) filter (where t.status = 'skipped') as skipped_count,
        count(t.id) filter (where t.failure_count > 0) as error_count
      from (select * from private.auto_review_runs where p_before is null or scheduled_at < p_before
        order by scheduled_at desc limit greatest(1, least(100, p_limit))) r
      left join private.auto_review_tasks t on t.run_id = r.id
      group by r.id, r.scheduled_at, r.started_at, r.finished_at
    ) summary
  );
end;
$$;

create function public.list_auto_review_tasks(p_run_id uuid, p_limit integer default 100, p_after uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.auto_review_require_admin();
  return (
    select coalesce(jsonb_agg(to_jsonb(tasks) order by tasks.id), '[]')
    from (select id, claim_id, claim_version, status, reason, attempts, failure_count, rule_version
      from private.auto_review_tasks where run_id = p_run_id and (p_after is null or id > p_after)
      order by id limit greatest(1, least(200, p_limit))) tasks
  );
end;
$$;

revoke all on function private.auto_review_require_admin(), private.auto_review_hour(timestamptz),
  private.auto_review_finish_runs(), private.auto_review_tick() from public, anon, authenticated;
revoke all on function public.get_auto_review_settings(), public.set_auto_review_settings(boolean, integer),
  public.list_auto_review_runs(integer, timestamptz), public.list_auto_review_tasks(uuid, integer, uuid),
  public.get_game_auto_review_status(uuid) from public, anon, authenticated;
grant execute on function public.get_auto_review_settings(), public.set_auto_review_settings(boolean, integer),
  public.list_auto_review_runs(integer, timestamptz), public.list_auto_review_tasks(uuid, integer, uuid),
  public.get_game_auto_review_status(uuid) to authenticated;
revoke all on function public.claim_auto_review_task(), public.auto_review_evidence_paths(uuid, uuid),
  public.submit_auto_review_result(uuid, uuid, text, text, integer) from public, anon, authenticated;
grant execute on function public.claim_auto_review_task(), public.auto_review_evidence_paths(uuid, uuid),
  public.submit_auto_review_result(uuid, uuid, text, text, integer) to service_role;

-- Production installs pg_cron before migration. The private tick is also called by worker polling.
do $$
begin
  if to_regprocedure('cron.schedule(text,text,text)') is not null then
    execute 'select cron.schedule($1, $2, $3)'
      using 'moyu-game-auto-review', '* * * * *', 'select private.auto_review_tick()';
  end if;
end;
$$;
