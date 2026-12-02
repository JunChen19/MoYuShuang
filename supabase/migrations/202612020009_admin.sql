create table private.content_reports (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('chat', 'story')),
  target_id uuid not null,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null,
  version integer not null default 1,
  status text not null default 'open' check (status in ('open', 'dismissed', 'removed', 'restored')),
  created_at timestamptz not null default clock_timestamp(),
  closed_at timestamptz
);
create unique index content_reports_one_open on private.content_reports (reporter_id, kind, target_id) where status = 'open';
create index content_reports_queue on private.content_reports (status, created_at, id);
create index content_reports_target on private.content_reports (kind, target_id);
create index content_reports_closed_today on private.content_reports (closed_at) where closed_at is not null;
create index game_decisions_handled_today on public.game_claim_decisions (created_at) where decision in ('approve', 'reject');

create table private.staff_actions (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null,
  action text not null,
  target text not null,
  reason text not null,
  before_state jsonb not null,
  after_state jsonb not null,
  request_id uuid not null,
  arguments jsonb not null,
  occurred_at timestamptz not null default clock_timestamp(),
  unique (actor_id, request_id)
);
create index staff_actions_recent on private.staff_actions (occurred_at desc, id desc);

create function private.require_staff(p_admin boolean default false) returns void
language plpgsql stable set search_path = '' as $$
begin
  if public.my_role() not in ('admin', 'moderator')
     or (p_admin and public.my_role() <> 'admin') then
    raise exception '无权访问站务数据' using errcode = '42501';
  end if;
end;
$$;

-- Lock the target before reading or changing any associated reports.
create function private.lock_report_target(p_kind text, p_target uuid)
returns table(author_id uuid, visibility text)
language plpgsql set search_path = '' as $$
begin
  if p_kind = 'chat' then
    return query
      select m.author_id, case when m.hidden then 'hidden' else 'visible' end
      from private.chat_messages m where m.id = p_target for update;
  elsif p_kind = 'story' then
    return query
      select s.author_id, s.status from private.stories s where s.id = p_target for update;
  end if;
end;
$$;

create function public.report_content(p_kind text, p_target uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_reason text := nullif(btrim(p_reason), '');
  v_target record;
  v_id uuid;
begin
  if v_uid is null or exists (
    select 1 from private.account_identities where user_id = v_uid and username = 'admin'
    and public.my_role() <> 'admin'
  ) then
    raise exception '请先完成登录' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('chat','story') or p_target is null
     or v_reason is null or length(v_reason) > 500 then
    raise exception '请填写 1 至 500 字的举报理由';
  end if;
  select * into v_target from private.lock_report_target(p_kind, p_target);
  if not found or v_target.visibility <> 'visible' then raise exception '该内容已不可举报'; end if;
  if v_target.author_id = v_uid then raise exception '不能举报自己的内容'; end if;
  select id into v_id from private.content_reports
    where reporter_id = v_uid and kind = p_kind and target_id = p_target and status = 'open';
  if found then return v_id; end if;

  insert into private.content_reports (kind, target_id, reporter_id, reason)
    values (p_kind, p_target, v_uid, v_reason) returning id into v_id;
  return v_id;
end;
$$;

create function public.admin_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_day timestamptz := date_trunc('day', now(), 'Asia/Shanghai');
begin
  perform private.require_staff();
  return jsonb_build_object(
    'games', (select count(*) from public.game_claims where status = 'pending'),
    'reports', (select count(*) from private.content_reports where status = 'open'),
    'handled',
      (select count(distinct (claim_id, version)) from public.game_claim_decisions
       where decision in ('approve', 'reject') and created_at >= v_day)
      + (select count(*) from private.content_reports where closed_at >= v_day)
  );
end;
$$;

create function public.admin_game_queue(
  p_status text, p_offset integer default 0, p_manual boolean default false,
  p_claim_id uuid default null, p_today boolean default false, p_claim_version integer default null,
  p_after_time timestamptz default null, p_after_id uuid default null
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_staff();
  if p_status = 'handled' and (p_claim_id is null or p_claim_version is not null) then
    return (
      select coalesce(jsonb_agg(to_jsonb(q)), '[]')
      from (
        select c.id, c.user_id, d.usage_day, (d.result->>'minutes')::integer as minutes,
          d.version, current_decision.result->>'status' as status, d.result->'evidence_paths' as evidence_paths,
          current_decision.created_at as decision_at, current_decision.reason as decision_reason,
          current_decision.actor_kind, d.created_at as updated_at, c.created_at,
          owner.nickname, reviewer.nickname as reviewer, false as needs_manual, null::text as manual_reason,
          d.version = c.version as current_version, current_decision.decision,
          d.created_at as queue_time, d.id as queue_id
        from public.game_claim_decisions d
        join public.game_claims c on c.id = d.claim_id
        join public.profiles owner on owner.id = c.user_id
        join lateral (
          select rev.* from public.game_claim_decisions rev
          where rev.claim_id = d.claim_id and rev.version = d.version
          order by (rev.decision = 'revoke') desc limit 1
        ) current_decision on true
        left join public.profiles reviewer on reviewer.id = current_decision.actor_id
        where d.decision in ('approve', 'reject')
          and (p_claim_id is null or (c.id = p_claim_id and d.version = p_claim_version))
          and (not p_today or d.created_at >= date_trunc('day', now(), 'Asia/Shanghai'))
          and (p_after_time is null or (d.created_at, d.id) < (p_after_time, p_after_id))
        order by d.created_at desc, d.id desc
        offset greatest(0, p_offset) limit 25
      ) q
    );
  end if;
  return (
    select coalesce(jsonb_agg(to_jsonb(q)), '[]')
    from (
      select c.id, c.user_id, c.usage_day, c.minutes, c.version, c.status, c.evidence_paths,
        c.decision_at, c.decision_reason, c.actor_kind, c.updated_at, c.created_at,
        owner.nickname, reviewer.nickname as reviewer,
        manual.reason as manual_reason, manual.claim_id is not null as needs_manual, true as current_version,
        c.updated_at as queue_time, c.id as queue_id
      from public.game_claims c
      join public.profiles owner on owner.id = c.user_id
      left join public.profiles reviewer on reviewer.id = c.reviewer_id
      left join lateral (
        select t.claim_id, t.reason from private.auto_review_tasks t
        join private.auto_review_runs r on r.id = t.run_id
        where t.claim_id = c.id and t.claim_version = c.version and t.status = 'manual' and c.status = 'pending'
        order by r.scheduled_at desc limit 1
      ) manual on true
      where (p_claim_id is null or c.id = p_claim_id)
        and (p_claim_id is not null or (
          p_status = 'pending' and c.status = 'pending'
          and (not p_manual or manual.claim_id is not null)
        ))
        and (p_after_time is null or (c.updated_at, c.id) > (p_after_time, p_after_id))
      order by c.updated_at, c.id
      offset greatest(0, p_offset) limit 25
    ) q
  );
end;
$$;

create function public.admin_report_queue(
  p_status text, p_kind text default null, p_offset integer default 0, p_today boolean default false,
  p_after_time timestamptz default null, p_after_id uuid default null
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_staff();
  return (
    select coalesce(jsonb_agg(to_jsonb(q)), '[]')
    from (
      select r.id, r.kind, r.status, r.version, r.created_at, r.closed_at,
        left(coalesce(s.title, m.body, m.sticker_id, '内容已删除'), 90) as summary,
        coalesce(r.closed_at, r.created_at) as queue_time, r.id as queue_id
      from private.content_reports r
      left join private.stories s on r.kind = 'story' and s.id = r.target_id
      left join private.chat_messages m on r.kind = 'chat' and m.id = r.target_id
      where (p_kind is null or r.kind = p_kind)
        and case p_status when 'open' then r.status = 'open'
          when 'handled' then r.status <> 'open' else false end
        and (not p_today or r.closed_at >= date_trunc('day', now(), 'Asia/Shanghai'))
        and (p_after_time is null or case p_status
          when 'open' then (r.created_at, r.id) > (p_after_time, p_after_id)
          else (r.closed_at, r.id) < (p_after_time, p_after_id) end)
      order by case when p_status = 'open' then r.created_at end asc, r.closed_at desc nulls last,
        case when p_status = 'open' then r.id end asc, r.id desc
      offset greatest(0, p_offset) limit 25
    ) q
  );
end;
$$;

create function public.admin_report_detail(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_report private.content_reports%rowtype;
  v_target jsonb;
  v_context jsonb;
begin
  perform private.require_staff();
  select * into v_report from private.content_reports where id = p_id;
  if not found then raise exception '举报不存在'; end if;
  if v_report.kind = 'chat' then
    select jsonb_build_object(
      'author_id', m.author_id, 'author', p.nickname, 'body', m.body, 'sticker_id', m.sticker_id,
      'visibility', case when m.hidden then 'hidden' else 'visible' end, 'created_at', m.created_at
    ) into v_target from private.chat_messages m join public.profiles p on p.id = m.author_id
    where m.id = v_report.target_id;
    select coalesce(jsonb_agg(to_jsonb(c) order by c.sequence), '[]') into v_context
    from (
      select m.id, m.sequence, m.created_at, m.body, m.sticker_id, p.nickname as author
      from private.chat_messages target
      join private.chat_messages m on m.sequence between target.sequence - 3 and target.sequence + 3
      join public.profiles p on p.id = m.author_id
      where target.id = v_report.target_id and m.id <> target.id and not m.hidden
    ) c;
  else
    select jsonb_build_object(
      'author_id', s.author_id, 'author', p.nickname, 'title', s.title, 'body', s.body,
      'visibility', s.status, 'created_at', s.published_at
    ) into v_target from private.stories s join public.profiles p on p.id = s.author_id
    where s.id = v_report.target_id;
  end if;
  return (to_jsonb(v_report) - 'reporter_id') || jsonb_build_object('target', v_target, 'context', v_context);
end;
$$;

create function public.admin_review_report(
  p_id uuid, p_version integer, p_decision text, p_reason text, p_request_id uuid
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_reason text := nullif(btrim(p_reason), '');
  v_report private.content_reports%rowtype;
  v_prior private.staff_actions%rowtype;
  v_target record;
  v_args jsonb := jsonb_build_array(p_id, p_version, p_decision, v_reason);
  v_before jsonb;
  v_after jsonb;
  v_visibility text;
begin
  perform private.require_staff();
  if p_id is null or p_version is null or p_decision is null
     or p_decision not in ('dismiss', 'remove', 'restore') or p_request_id is null
     or v_reason is null or length(v_reason) > 500 then
    raise exception '请填写 1 至 500 字的处置理由';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_actor::text || ':' || p_request_id::text, 0));
  select * into v_prior from private.staff_actions where actor_id = v_actor and request_id = p_request_id;
  if found then
    if v_prior.action <> 'report.' || p_decision or v_prior.arguments <> v_args then
      raise exception '请求已用于另一项站务操作';
    end if;
    return v_prior.after_state;
  end if;
  select * into v_report from private.content_reports where id = p_id;
  if not found then raise exception '举报不存在'; end if;
  select * into v_target from private.lock_report_target(v_report.kind, v_report.target_id);
  v_visibility := coalesce(v_target.visibility, 'deleted');
  select * into v_report from private.content_reports where id = p_id for update;
  if not found then raise exception '举报不存在'; end if;
  if v_target.author_id = v_actor then raise exception '不能处理涉及自己内容的举报'; end if;
  if v_report.version <> p_version then raise exception '举报状态已变化，请刷新后重试'; end if;
  v_before := jsonb_build_object('report_id', p_id, 'status', v_report.status, 'visibility', v_visibility, 'version', p_version);

  if p_decision = 'dismiss' and v_report.status = 'open' then
    update private.content_reports set version = version + 1, status = 'dismissed', closed_at = clock_timestamp()
      where id = p_id;
  elsif p_decision = 'remove' and v_report.status = 'open' and v_visibility = 'visible' then
    if v_report.kind = 'chat' then
      perform private.set_chat_hidden(v_report.target_id, true);
    else
      perform private.set_story_hidden(v_report.target_id, true);
    end if;
    update private.content_reports set version = version + 1, status = 'removed', closed_at = clock_timestamp()
      where kind = v_report.kind and target_id = v_report.target_id and status = 'open';
    v_visibility := 'hidden';
  elsif p_decision = 'restore' and v_report.status = 'removed' and v_visibility = 'hidden' then
    if v_report.kind = 'chat' then
      perform private.set_chat_hidden(v_report.target_id, false);
    else
      perform private.set_story_hidden(v_report.target_id, false);
    end if;
    update private.content_reports set version = version + 1, status = 'restored'
      where kind = v_report.kind and target_id = v_report.target_id and status = 'removed';
    v_visibility := 'visible';
  else
    raise exception '举报或内容状态已变化，请刷新后重试';
  end if;
  select * into v_report from private.content_reports where id = p_id;
  v_after := jsonb_build_object('report_id', p_id, 'status', v_report.status, 'visibility', v_visibility, 'version', v_report.version);
  insert into private.staff_actions (actor_id, action, target, reason, before_state, after_state, request_id, arguments)
    values (v_actor, 'report.' || p_decision, v_report.kind || ':' || v_report.target_id, v_reason,
      v_before, v_after, p_request_id, v_args);
  return v_after;
end;
$$;

create function public.admin_lookup_member(p_short_id text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_staff(true);
  return (
    select jsonb_build_object('short_id', p.short_id, 'nickname', p.nickname, 'restricted', mr.user_id is not null, 'reason', mr.reason)
    from public.profiles p left join private.member_restrictions mr on mr.user_id = p.id
    where p.short_id = btrim(p_short_id)
  );
end;
$$;

create function public.admin_restrict_member(
  p_short_id text, p_restricted boolean, p_reason text, p_request_id uuid
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_reason text := nullif(btrim(p_reason), '');
  v_target uuid;
  v_prior private.staff_actions%rowtype;
  v_args jsonb := jsonb_build_array(btrim(p_short_id), p_restricted, v_reason);
  v_action text := case when p_restricted then 'member.restrict' else 'member.release' end;
  v_before jsonb;
  v_after jsonb;
begin
  perform private.require_staff(true);
  if p_short_id is null or p_restricted is null or p_request_id is null
     or v_reason is null or length(v_reason) > 500 then
    raise exception '请填写 1 至 500 字的处置理由';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_actor::text || ':' || p_request_id::text, 0));
  select * into v_prior from private.staff_actions where actor_id = v_actor and request_id = p_request_id;
  if found then
    if v_prior.action <> v_action or v_prior.arguments <> v_args then
      raise exception '请求已用于另一项站务操作';
    end if;
    return v_prior.after_state;
  end if;
  select id into v_target from public.profiles where short_id = btrim(p_short_id) for no key update;
  if not found then raise exception '找不到该短号的成员'; end if;
  if v_target = v_actor then raise exception '不能限制自己的发言权限'; end if;
  v_before := public.admin_lookup_member(p_short_id);
  if p_restricted = (v_before->>'restricted')::boolean then return v_before; end if;
  if p_restricted then
    insert into private.member_restrictions (user_id, reason) values (v_target, v_reason);
  else
    delete from private.member_restrictions where user_id = v_target;
  end if;
  v_after := public.admin_lookup_member(p_short_id);
  insert into private.staff_actions (actor_id, action, target, reason, before_state, after_state, request_id, arguments)
    values (v_actor, v_action, btrim(p_short_id), v_reason, v_before, v_after, p_request_id, v_args);
  return v_after;
end;
$$;

create function public.admin_audit(
  p_category text default null, p_offset integer default 0,
  p_after_time timestamptz default null, p_after_id text default null
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_staff(true);
  return (
    select coalesce(jsonb_agg(to_jsonb(q)), '[]') from (
      select a.*, p.nickname as actor, a.occurred_at as queue_time, a.id as queue_id from (
        select id::text, split_part(action, '.', 1) as category, action, target, reason, actor_id,
          before_state, after_state, occurred_at from private.staff_actions
        union all
        select id::text, 'game', 'game.' || decision, claim_id::text, reason, actor_id,
          jsonb_build_object('version', version, 'status', case when decision = 'revoke' then 'approved' else 'pending' end),
          jsonb_build_object('version', version, 'status', result->>'status', 'points_delta', points_delta), created_at
          from public.game_claim_decisions
        union all
        select 'setting:' || version, 'setting', 'setting.auto_review', '自动复核', null, actor_id,
          jsonb_build_object('enabled', old_enabled, 'version', version - 1),
          jsonb_build_object('enabled', new_enabled, 'version', version), occurred_at
          from private.auto_review_setting_events
      ) a left join public.profiles p on p.id = a.actor_id
      where (p_category is null or a.category = p_category)
        and (p_after_time is null or (a.occurred_at, a.id) < (p_after_time, p_after_id))
      order by a.occurred_at desc, a.id desc offset greatest(0, p_offset) limit 25
    ) q
  );
end;
$$;

revoke all on private.content_reports, private.staff_actions from public, anon, authenticated;
revoke all on function private.require_staff(boolean), private.lock_report_target(text, uuid) from public, anon, authenticated;
revoke all on function public.report_content(text, uuid, text), public.admin_overview(),
  public.admin_game_queue(text, integer, boolean, uuid, boolean, integer, timestamptz, uuid),
  public.admin_report_queue(text, text, integer, boolean, timestamptz, uuid),
  public.admin_report_detail(uuid), public.admin_review_report(uuid, integer, text, text, uuid),
  public.admin_lookup_member(text), public.admin_restrict_member(text, boolean, text, uuid),
  public.admin_audit(text, integer, timestamptz, text) from public, anon, authenticated;
grant execute on function public.report_content(text, uuid, text), public.admin_overview(),
  public.admin_game_queue(text, integer, boolean, uuid, boolean, integer, timestamptz, uuid),
  public.admin_report_queue(text, text, integer, boolean, timestamptz, uuid),
  public.admin_report_detail(uuid), public.admin_review_report(uuid, integer, text, text, uuid),
  public.admin_lookup_member(text), public.admin_restrict_member(text, boolean, text, uuid),
  public.admin_audit(text, integer, timestamptz, text) to authenticated;
