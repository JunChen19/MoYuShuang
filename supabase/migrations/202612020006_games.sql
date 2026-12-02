create table public.game_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  usage_day date not null,
  minutes integer not null check (minutes between 1 and 1440),
  version integer not null default 1 check (version > 0),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  evidence_paths text[] not null check (cardinality(evidence_paths) between 1 and 3),
  decision_at timestamptz,
  decision_reason text,
  actor_kind text check (actor_kind in ('user', 'system')),
  reviewer_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, usage_day)
);

create index game_claims_status_day on public.game_claims(status, usage_day);

create table private.game_uploads (
  path text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  content_type text not null,
  content_size integer not null,
  verified_at timestamptz,
  purge_at timestamptz,
  expires_at timestamptz not null default now() + interval '24 hours',
  claim_id uuid references public.game_claims(id) on delete cascade
);

create table private.game_submissions (
  user_id uuid not null references public.profiles(id) on delete cascade,
  request_id uuid not null,
  usage_day date not null,
  minutes integer not null,
  expected_version integer,
  paths text[] not null,
  result jsonb not null,
  primary key (user_id, request_id)
);

create table public.game_claim_decisions (
  id uuid primary key default gen_random_uuid(),
  claim_id uuid not null references public.game_claims(id) on delete cascade,
  usage_day date not null,
  version integer not null,
  decision text not null check (decision in ('approve', 'reject', 'revoke')),
  reason text,
  request_id uuid not null,
  actor_kind text not null check (actor_kind in ('user', 'system')),
  actor_id uuid,
  detail jsonb not null default '{}',
  points_delta integer not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  unique (claim_id, version, decision),
  unique (claim_id, actor_kind, request_id)
);

alter table public.game_claims enable row level security;
alter table public.game_claim_decisions enable row level security;
revoke all on public.game_claims, public.game_claim_decisions from anon, authenticated;
grant select on public.game_claims, public.game_claim_decisions to authenticated;

create policy game_claims_read on public.game_claims for select to authenticated
using (user_id = (select auth.uid()) or (select public.my_role()) in ('moderator', 'admin'));

create policy game_claim_decisions_read on public.game_claim_decisions for select to authenticated
using ((select public.my_role()) in ('moderator', 'admin'));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('game-evidence', 'game-evidence', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']);

create function public.game_evidence_can_access(p_path text, p_upload boolean)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from private.game_uploads g
    where g.path = p_path and g.purge_at is null
      and case when p_upload then
        g.user_id = auth.uid() and g.claim_id is null and g.expires_at > now()
      else
        g.claim_id is not null
        and (g.user_id = auth.uid() or public.my_role() in ('moderator', 'admin'))
      end
  );
$$;

revoke all on function public.game_evidence_can_access(text, boolean) from public;
grant execute on function public.game_evidence_can_access(text, boolean) to authenticated;

create policy game_evidence_upload on storage.objects for insert to authenticated
with check (bucket_id = 'game-evidence' and public.game_evidence_can_access(name, true));

create policy game_evidence_read on storage.objects for select to authenticated
using (bucket_id = 'game-evidence' and public.game_evidence_can_access(name, false));

create function public.prepare_game_upload(p_files jsonb)
returns text[] language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_file jsonb;
  v_size numeric;
  v_type text;
  v_ext text;
  v_path text;
  v_paths text[] := '{}';
begin
  if v_user is null or not exists (select 1 from public.profiles where id = v_user) then
    raise exception '请先登录并完成个人资料';
  end if;
  if p_files is null or jsonb_typeof(p_files) <> 'array' then
    raise exception '请选择 1–3 张截图';
  end if;
  if jsonb_array_length(p_files) not between 1 and 3 then
    raise exception '请选择 1–3 张截图';
  end if;
  for v_file in select value from jsonb_array_elements(p_files) loop
    v_type := v_file ->> 'type';
    v_ext := case v_type when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/webp' then 'webp' end;
    if v_ext is null or coalesce(v_file ->> 'size', '') !~ '^[0-9]{1,7}$' then
      raise exception '截图需为 JPEG、PNG 或 WebP，每张最多 5 MiB';
    end if;
    v_size := (v_file ->> 'size')::numeric;
    if v_size not between 1 and 5242880 then
      raise exception '截图大小需在 1 字节至 5 MiB 之间';
    end if;
    v_path := v_user::text || '/' || gen_random_uuid()::text || '.' || v_ext;
    insert into private.game_uploads(path, user_id, content_type, content_size)
    values (v_path, v_user, v_type, v_size::integer);
    v_paths := array_append(v_paths, v_path);
  end loop;
  return v_paths;
end;
$$;

create function public.submit_game_claim(
  p_usage_day date, p_minutes integer, p_paths text[], p_request_id uuid, p_version integer default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_today date;
  v_claim public.game_claims%rowtype;
  v_prior private.game_submissions%rowtype;
  v_result jsonb;
begin
  if v_user is null or not exists (select 1 from public.profiles where id = v_user) then
    raise exception '请先登录并完成个人资料';
  end if;
  if p_usage_day is null or p_request_id is null or p_minutes is null or p_minutes not between 1 and 1440 then
    raise exception '游戏总时长需为 1 至 1440 分钟';
  end if;
  if coalesce(cardinality(p_paths), 0) not between 1 and 3
     or (select count(distinct path) from unnest(p_paths) as f(path)) <> cardinality(p_paths) then
    raise exception '请选择 1–3 张不同的截图';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('game-submit:' || v_user::text, 0));
  select * into v_prior from private.game_submissions where user_id = v_user and request_id = p_request_id;
  if found then
    if (p_usage_day, p_minutes, p_version, p_paths) is distinct from
       (v_prior.usage_day, v_prior.minutes, v_prior.expected_version, v_prior.paths) then
      raise exception '请求已用于另一份申报，请刷新后重试';
    end if;
    return v_prior.result;
  end if;
  select * into v_claim from public.game_claims where user_id = v_user and usage_day = p_usage_day for update;
  v_today := (clock_timestamp() at time zone 'Asia/Shanghai')::date;
  if found then
    if v_claim.version is distinct from p_version then
      raise exception '申报已更新，请刷新后重试';
    end if;
    if v_claim.status = 'approved' then
      raise exception '已通过的申报需由站务撤销后才能修改';
    end if;
    if not ((v_claim.status = 'pending' and p_usage_day = v_today)
        or (v_claim.status = 'rejected' and clock_timestamp() <= v_claim.decision_at + interval '48 hours')) then
      raise exception '此申报已超出修改期限';
    end if;
  elsif p_usage_day <> v_today or p_version is not null then
    raise exception '只能新建当天的申报，请刷新后重试';
  end if;

  perform 1 from private.game_uploads u where u.path = any(p_paths) order by u.path for update;
  if (select count(*)
      from private.game_uploads u
      join storage.objects o on o.bucket_id = 'game-evidence' and o.name = u.path
      where u.path = any(p_paths) and u.user_id = v_user and u.verified_at is not null
        and u.purge_at is null and coalesce(to_jsonb(o)->>'owner_id', to_jsonb(o)->>'owner') = v_user::text
        and o.metadata ->> 'size' = u.content_size::text and o.metadata ->> 'mimetype' = u.content_type
        and ((u.claim_id is null and u.expires_at > clock_timestamp())
          or (u.claim_id = v_claim.id and u.path = any(v_claim.evidence_paths)))) <> cardinality(p_paths) then
    raise exception '截图未上传、已过期或与上传声明不符，请重新选择';
  end if;

  if v_claim.id is null then
    insert into public.game_claims(user_id, usage_day, minutes, evidence_paths)
    values (v_user, p_usage_day, p_minutes, p_paths) returning * into v_claim;
  else
    update public.game_claims set minutes = p_minutes, evidence_paths = p_paths, version = version + 1,
      status = 'pending', decision_at = null, decision_reason = null, actor_kind = null, reviewer_id = null,
      updated_at = clock_timestamp() where id = v_claim.id returning * into v_claim;
  end if;
  update private.game_uploads set claim_id = v_claim.id where path = any(p_paths);
  v_result := to_jsonb(v_claim);
  insert into private.game_submissions values (v_user, p_request_id, p_usage_day, p_minutes, p_version, p_paths, v_result);
  return v_result;
end;
$$;

create function private.decide_game_claim(
  p_claim_id uuid, p_version integer, p_decision text, p_reason text, p_request_id uuid,
  p_actor_kind text, p_actor_id uuid, p_detail jsonb default '{}'
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_claim public.game_claims%rowtype;
  v_prior public.game_claim_decisions%rowtype;
  v_reason text := nullif(btrim(p_reason), '');
  v_result jsonb;
  v_score integer := 0;
  v_event_prefix text := 'game:' || p_claim_id::text || ':' || p_version::text || ':';
  v_point_detail jsonb;
begin
  if p_claim_id is null or p_version is null or p_request_id is null
     or p_decision is null or p_decision not in ('approve', 'reject', 'revoke') then
    raise exception '审核请求无效';
  end if;
  if p_actor_kind = 'user' and p_actor_id is not null then
    if p_actor_id is distinct from auth.uid() or coalesce(public.my_role(), '') not in ('moderator', 'admin') then
      raise exception '无权审核申报';
    end if;
  elsif p_actor_kind is distinct from 'system' or p_actor_id is not null or p_decision <> 'approve' then
    raise exception '审核身份无效';
  end if;
  if (p_decision in ('reject', 'revoke') and v_reason is null) or length(v_reason) > 500 then
    raise exception '请填写 1 至 500 字的原因';
  end if;

  select * into v_claim from public.game_claims where id = p_claim_id for update;
  if not found then raise exception '申报不存在'; end if;
  if v_claim.user_id = p_actor_id then raise exception '不能审核自己的申报'; end if;

  select * into v_prior from public.game_claim_decisions
  where claim_id = p_claim_id and actor_kind = p_actor_kind and request_id = p_request_id;
  if found then
    if (p_version, p_decision, v_reason, p_actor_id) is distinct from
       (v_prior.version, v_prior.decision, v_prior.reason, v_prior.actor_id) then
      raise exception '请求已用于另一项审核决定';
    end if;
    return v_prior.result;
  end if;
  if v_claim.version <> p_version then raise exception '申报已修订，请刷新后重新审核'; end if;

  if (p_decision = 'revoke' and v_claim.status <> 'approved')
     or (p_decision <> 'revoke' and v_claim.status <> 'pending') then
    raise exception '申报状态已变化，请刷新后重试';
  end if;

  if p_decision in ('approve', 'revoke') then
    v_score := 2 * ((v_claim.minutes + 59) / 60);
    v_point_detail := jsonb_build_object('claim_id', p_claim_id, 'version', p_version, 'minutes', v_claim.minutes);
    if p_decision = 'revoke' then
      v_score := -v_score;
      v_point_detail := v_point_detail || jsonb_build_object('original_event', v_event_prefix || 'approve');
    end if;
    perform private.add_points(v_claim.user_id, 'game', v_claim.usage_day, v_score, v_event_prefix || p_decision,
      coalesce(v_reason, case when p_actor_kind = 'system' then '系统自动通过' else '人工通过' end), v_point_detail);
  end if;

  update public.game_claims set status = case when p_decision = 'approve' then 'approved' else 'rejected' end,
    decision_at = clock_timestamp(), decision_reason = v_reason, actor_kind = p_actor_kind, reviewer_id = p_actor_id,
    updated_at = clock_timestamp() where id = p_claim_id returning * into v_claim;
  v_result := to_jsonb(v_claim) || jsonb_build_object('points_delta', v_score);
  insert into public.game_claim_decisions
    (claim_id, usage_day, version, decision, reason, request_id, actor_kind, actor_id, detail, points_delta, result)
  values (p_claim_id, v_claim.usage_day, p_version, p_decision, v_reason, p_request_id, p_actor_kind, p_actor_id,
    coalesce(p_detail, '{}'), v_score, v_result);
  return v_result;
end;
$$;

create function public.review_game_claim(
  p_claim_id uuid, p_version integer, p_decision text, p_reason text, p_request_id uuid
)
returns jsonb language sql security definer set search_path = '' as $$
  select private.decide_game_claim(p_claim_id, p_version, p_decision, p_reason, p_request_id, 'user', auth.uid());
$$;

revoke all on function private.decide_game_claim(uuid, integer, text, text, uuid, text, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.prepare_game_upload(jsonb), public.submit_game_claim(date, integer, text[], uuid, integer),
  public.review_game_claim(uuid, integer, text, text, uuid) from public;
grant execute on function public.prepare_game_upload(jsonb), public.submit_game_claim(date, integer, text[], uuid, integer),
  public.review_game_claim(uuid, integer, text, text, uuid) to authenticated;
