create table private.user_feedback (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  request_id uuid not null,
  content text not null check (char_length(content) between 1 and 1000),
  created_at timestamptz not null default clock_timestamp(),
  unique (author_id, request_id)
);
alter table private.user_feedback enable row level security;
revoke all on private.user_feedback from public, anon, authenticated;
create index user_feedback_recent on private.user_feedback (created_at desc, id desc);

create function public.submit_feedback(p_content text, p_request_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  author uuid := auth.uid();
  message text := regexp_replace(p_content, '^[[:space:]　]+|[[:space:]　]+$', '', 'g');
  receipt private.user_feedback;
begin
  if author is null or not exists (select 1 from public.profiles where id = author) then
    raise exception '请登录后提交反馈' using errcode = '42501';
  end if;
  if message is null or char_length(message) not between 1 and 1000 then
    raise exception '请输入 1–1000 个字符的反馈内容' using errcode = '22023';
  end if;
  if p_request_id is null then
    raise exception '反馈请求无效' using errcode = '22023';
  end if;

  insert into private.user_feedback (author_id, request_id, content)
    values (author, p_request_id, message)
    on conflict (author_id, request_id) do nothing returning * into receipt;
  if not found then
    select * into receipt from private.user_feedback
      where author_id = author and request_id = p_request_id;
    if receipt.content is distinct from message then
      raise exception '反馈请求已用于其他内容' using errcode = '22023';
    end if;
  end if;
  return receipt.id;
end;
$$;

create function public.admin_feedback(
  p_limit integer default 25,
  p_after_time timestamptz default null,
  p_after_id uuid default null
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_staff(true);
  return (
    select coalesce(jsonb_agg(to_jsonb(entries) order by queue_time desc, queue_id desc), '[]'::jsonb)
    from (
      select f.id as queue_id, f.created_at as queue_time, p.nickname, p.short_id, f.content
      from private.user_feedback f join public.profiles p on p.id = f.author_id
      where p_after_time is null or (f.created_at, f.id) < (p_after_time, p_after_id)
      order by f.created_at desc, f.id desc
      limit least(greatest(coalesce(p_limit, 25), 1), 50)
    ) as entries
  );
end;
$$;

revoke all on function public.submit_feedback(text, uuid), public.admin_feedback(integer, timestamptz, uuid)
  from public, anon, authenticated;
grant execute on function public.submit_feedback(text, uuid), public.admin_feedback(integer, timestamptz, uuid)
  to authenticated;
