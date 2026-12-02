create table private.stories (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  request_id uuid not null,
  title text not null check (char_length(title) between 2 and 40),
  body text not null check (char_length(body) between 10 and 3000),
  published_at timestamptz not null,
  business_day date not null,
  status text not null default 'visible' check (status in ('visible', 'hidden', 'deleted')),
  visibility_version bigint not null default 0,
  unique (author_id, request_id)
);
create index stories_feed on private.stories (published_at desc, id desc) where status = 'visible';
create index stories_author_publish on private.stories (author_id, published_at desc);

create table private.story_likes (
  story_id uuid not null references private.stories(id) on delete cascade,
  user_id uuid not null references public.profiles(id),
  event_id uuid not null default gen_random_uuid(),
  business_day date not null,
  primary key (story_id, user_id)
);
create table private.story_like_requests (
  story_id uuid not null references private.stories(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  request_id uuid not null,
  liked boolean not null,
  primary key (story_id, user_id, request_id)
);
alter table private.stories enable row level security;
alter table private.story_likes enable row level security;
alter table private.story_like_requests enable row level security;
revoke all on private.stories, private.story_likes, private.story_like_requests from public, anon, authenticated;

create function private.story_view(p_story private.stories, p_full boolean) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_story.id, 'title', p_story.title,
    'body', case when p_full or char_length(p_story.body) <= 120 then p_story.body else left(p_story.body, 120) || '…' end,
    'published_at', p_story.published_at, 'nickname', p.nickname, 'short_id', p.short_id,
    'is_author', coalesce(p_story.author_id = auth.uid(), false),
    'like_count', likes.total, 'liked', likes.mine
  )
  from public.profiles p
  cross join lateral (
    select count(*) as total, coalesce(bool_or(user_id = auth.uid()), false) as mine
    from private.story_likes l where l.story_id = p_story.id
  ) likes
  where p.id = p_story.author_id and p_story.status = 'visible'
$$;

create function public.get_story(p_id uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select private.story_view(s, true) from private.stories s where id = p_id and status = 'visible'
$$;

create function public.list_stories(
  p_cursor_at timestamptz default null, p_cursor_id uuid default null, p_limit integer default 20
) returns jsonb
language sql stable security definer set search_path = ''
as $$
  with settings as (
    select greatest(1, least(coalesce(p_limit, 20), 50)) as page_size
  ), candidates as (
    select s as story, s.id, s.published_at from private.stories s
    where status = 'visible' and (
      (p_cursor_at is null and p_cursor_id is null)
      or (s.published_at, s.id) < (p_cursor_at, p_cursor_id)
    )
    order by published_at desc, id desc
    limit (select page_size + 1 from settings)
  ), page as (
    select * from candidates order by published_at desc, id desc limit (select page_size from settings)
  )
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(private.story_view(story, false) order by published_at desc, id desc) from page), '[]'::jsonb),
    'next_cursor', case when (select count(*) from candidates) > (select page_size from settings)
      then (select jsonb_build_object('at', published_at, 'id', id) from page order by published_at, id limit 1) end
  )
$$;

create function public.publish_story(p_title text, p_body text, p_request_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_title text := regexp_replace(p_title, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  v_body text := regexp_replace(p_body, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  v_story private.stories%rowtype;
  v_now timestamptz;
begin
  if not private.can_publish(v_user) or not exists (select 1 from public.profiles where id = v_user) then
    raise exception '当前账号无法发帖';
  end if;
  if v_title is null or v_body is null or p_request_id is null
    or char_length(v_title) not between 2 and 40 or char_length(v_body) not between 10 and 3000 then
    raise exception '请填写 2–40 字的标题和 10–3000 字的正文';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('story-publish:' || v_user::text, 0));
  select * into v_story from private.stories where author_id = v_user and request_id = p_request_id;
  if found then
    if v_story.title is distinct from v_title or v_story.body is distinct from v_body then
      raise exception '请求标识已用于另一篇故事';
    end if;
    return jsonb_build_object('id', v_story.id, 'points', 5);
  end if;

  v_now := clock_timestamp();
  if exists (select 1 from private.stories where author_id = v_user and published_at > v_now - interval '1 minute') then
    raise exception '每分钟可发一篇故事，请稍后再试';
  end if;
  insert into private.stories (author_id, request_id, title, body, published_at, business_day)
  values (v_user, p_request_id, v_title, v_body, v_now, (v_now at time zone 'Asia/Shanghai')::date)
  returning * into v_story;
  perform private.add_points(v_user, 'story', v_story.business_day, 5, 'story:post:' || v_story.id,
    '发布吃瓜故事', jsonb_build_object('kind', 'post', 'story_id', v_story.id));
  return jsonb_build_object('id', v_story.id, 'points', 5);
end
$$;

create function public.set_story_like(p_id uuid, p_liked boolean, p_request_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_story private.stories%rowtype;
  v_like private.story_likes%rowtype;
  v_original text;
  v_previous boolean;
begin
  if v_user is null or not exists (select 1 from public.profiles where id = v_user) then
    raise exception '请先登录';
  end if;
  if p_liked is null or p_request_id is null then raise exception '缺少点赞请求参数'; end if;
  select * into v_story from private.stories where id = p_id for update;
  if not found or v_story.status <> 'visible' then raise exception '故事已不可见'; end if;
  if v_story.author_id = v_user then raise exception '不能给自己的故事点赞'; end if;

  select liked into v_previous from private.story_like_requests
  where story_id = p_id and user_id = v_user and request_id = p_request_id;
  if found then
    if v_previous <> p_liked then raise exception '请求标识已用于另一项操作'; end if;
    return private.story_view(v_story, true);
  end if;
  if p_liked and not private.can_publish(v_user) then raise exception '当前账号无法点赞'; end if;

  if p_liked then
    insert into private.story_likes (story_id, user_id, business_day)
    values (p_id, v_user, (clock_timestamp() at time zone 'Asia/Shanghai')::date)
    on conflict (story_id, user_id) do nothing returning * into v_like;
    if found then
      perform private.add_points(v_story.author_id, 'story', v_like.business_day, 1, 'story:like:' || v_like.event_id,
        '吃瓜故事获赞', jsonb_build_object('kind', 'like', 'story_id', p_id));
    end if;
  else
    delete from private.story_likes where story_id = p_id and user_id = v_user returning * into v_like;
    if found then
      v_original := 'story:like:' || v_like.event_id;
      perform private.add_points(v_story.author_id, 'story', v_like.business_day, -1, v_original || ':undo',
        '吃瓜故事撤赞', jsonb_build_object('original_event', v_original));
    end if;
  end if;
  insert into private.story_like_requests values (p_id, v_user, p_request_id, p_liked);
  return private.story_view(v_story, true);
end
$$;

create function private.adjust_story_points(p_story private.stories, p_sign integer, p_reason text) returns void
language plpgsql set search_path = ''
as $$
declare
  v_item record;
begin
  for v_item in
    select p_story.business_day as day, 5 as amount, 'story:post:' || p_story.id as event
    union all
    select l.business_day, 1, 'story:like:' || l.event_id from private.story_likes l where l.story_id = p_story.id
  loop
    perform private.add_points(p_story.author_id, 'story', v_item.day, p_sign * v_item.amount,
      v_item.event || ':visibility:' || p_story.visibility_version, p_reason,
      jsonb_build_object('original_event', v_item.event));
  end loop;
end
$$;

create function private.set_story_hidden(p_id uuid, p_hidden boolean) returns void
language plpgsql set search_path = ''
as $$
declare
  v_story private.stories%rowtype;
  v_status text := case when p_hidden then 'hidden' else 'visible' end;
begin
  if p_hidden is null then raise exception '缺少故事状态'; end if;
  select * into v_story from private.stories where id = p_id for update;
  if not found or v_story.status = 'deleted' then raise exception '故事不存在或已删除'; end if;
  if v_story.status = v_status then return; end if;
  update private.stories set status = v_status, visibility_version = visibility_version + 1
    where id = p_id returning * into v_story;
  if p_hidden then
    perform private.adjust_story_points(v_story, -1, '吃瓜故事下架');
  else
    perform private.adjust_story_points(v_story, 1, '吃瓜故事恢复');
  end if;
end
$$;

create function public.delete_story(p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_story private.stories%rowtype;
  v_was_visible boolean;
begin
  select * into v_story from private.stories where id = p_id and author_id = auth.uid() for update;
  if not found then raise exception '故事不存在或无权删除'; end if;
  if v_story.status = 'deleted' then return; end if;
  v_was_visible := v_story.status = 'visible';
  update private.stories set status = 'deleted', visibility_version = visibility_version + 1
    where id = p_id returning * into v_story;
  if v_was_visible then
    perform private.adjust_story_points(v_story, -1, '删除吃瓜故事');
  end if;
end
$$;

revoke all on function private.story_view(private.stories, boolean),
  private.adjust_story_points(private.stories, integer, text), private.set_story_hidden(uuid, boolean)
  from public, anon, authenticated;
revoke all on function public.list_stories(timestamptz, uuid, integer), public.get_story(uuid),
  public.publish_story(text, text, uuid), public.set_story_like(uuid, boolean, uuid), public.delete_story(uuid)
  from public, anon, authenticated;
grant execute on function public.list_stories(timestamptz, uuid, integer), public.get_story(uuid) to anon, authenticated;
grant execute on function public.publish_story(text, text, uuid), public.set_story_like(uuid, boolean, uuid),
  public.delete_story(uuid) to authenticated;
