create table private.chat_room (
  room_id boolean primary key default true check (room_id),
  last_sequence bigint not null default 0
);
insert into private.chat_room default values;

-- Realtime only wakes clients. The journal and message body are both private.
create table public.chat_signal (
  room_id boolean primary key default true check (room_id),
  revision bigint not null default 0
);
insert into public.chat_signal default values;
alter table public.chat_signal enable row level security;
revoke all on public.chat_signal from public, anon, authenticated;
grant select on public.chat_signal to anon, authenticated;
create policy chat_signal_public_read on public.chat_signal for select to anon, authenticated using (true);
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.chat_signal;
  end if;
end $$;

create table private.chat_messages (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  request_id uuid not null,
  sequence bigint not null unique,
  kind text not null,
  body text,
  sticker_id text,
  created_at timestamptz not null,
  hidden boolean not null default false,
  unique (author_id, request_id),
  check (
    (kind = 'text' and body is not null and char_length(body) between 1 and 500
      and body ~ '[^[:space:]　​‌‍﻿]' and sticker_id is null)
    or (kind = 'sticker' and body is null and sticker_id is not null
      and sticker_id in ('received', 'refill', 'melon', 'nap'))
  )
);
create index chat_visible_sequence on private.chat_messages (sequence) where not hidden;
create index chat_author_rate on private.chat_messages (author_id, created_at desc);

create table private.chat_events (
  revision bigint primary key,
  message_id uuid not null,
  sequence bigint not null
);
revoke all on private.chat_room, private.chat_messages, private.chat_events from public, anon, authenticated;

create function private.record_chat_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare next_revision bigint;
begin
  if tg_op = 'UPDATE' and old.hidden = new.hidden then
    return null;
  end if;
  update public.chat_signal set revision = revision + 1 where room_id
    returning revision into next_revision;
  insert into private.chat_events (revision, message_id, sequence)
  values (next_revision, coalesce(new.id, old.id), coalesce(new.sequence, old.sequence));
  return null;
end;
$$;
revoke all on function private.record_chat_change() from public;
create trigger record_chat_change
  after insert or update of hidden or delete on private.chat_messages
  for each row execute function private.record_chat_change();

create view private.visible_chat as
select m.id, m.sequence, m.kind, m.body, m.sticker_id, m.created_at, p.nickname, p.short_id
from private.chat_messages m join public.profiles p on p.id = m.author_id
where not m.hidden;
revoke all on private.visible_chat from public, anon, authenticated;

create function public.chat_page(p_before bigint default null, p_limit integer default 50) returns jsonb
language sql stable security definer set search_path = ''
as $$
  with page_size as (
    select least(50, greatest(1, coalesce(p_limit, 50))) as n
  ), candidates as (
    select m.* from private.visible_chat m
    where p_before is null or m.sequence < p_before
    order by m.sequence desc limit (select n + 1 from page_size)
  ), page as (
    select * from candidates order by sequence desc limit (select n from page_size)
  )
  select jsonb_build_object(
    'messages', coalesce((select jsonb_agg(to_jsonb(page) order by sequence) from page), '[]'::jsonb),
    'revision', (select revision from public.chat_signal where room_id),
    'more', (select count(*) from candidates) > (select n from page_size)
  );
$$;

create function public.chat_sync(p_after bigint) returns jsonb
language sql stable security definer set search_path = ''
as $$
  with changes as (
    select * from private.chat_events where revision > greatest(coalesce(p_after, 0), 0)
    order by revision limit 100
  )
  select jsonb_build_object(
    'changes', coalesce(jsonb_agg(jsonb_build_object(
      'id', e.message_id, 'sequence', e.sequence,
      'message', case when m.id is not null then to_jsonb(m) end
    ) order by e.revision), '[]'::jsonb),
    'revision', coalesce(max(e.revision), greatest(coalesce(p_after, 0), 0)),
    'more', coalesce(max(e.revision) < (select revision from public.chat_signal where room_id), false)
  )
  from changes e left join private.visible_chat m on m.id = e.message_id;
$$;

create function public.chat_send(
  p_request_id uuid, p_kind text, p_body text default null, p_sticker_id text default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  saved private.chat_messages;
  sent_at timestamptz;
  next_sequence bigint;
begin
  if uid is null or p_request_id is null then raise exception '请登录后发送消息'; end if;
  perform 1 from public.profiles where id = uid for key share;
  if not found then raise exception '请先完成个人资料初始化'; end if;
  perform 1 from private.chat_room where room_id for update;

  select * into saved from private.chat_messages where author_id = uid and request_id = p_request_id;
  if found then
    if (p_kind, p_body, p_sticker_id) is distinct from (saved.kind, saved.body, saved.sticker_id) then
      raise exception '发送请求与已保存的消息不一致';
    end if;
  else
    if not private.can_publish(uid) then raise exception '当前账号无法发言'; end if;
    if p_kind = 'text' and (p_body is null or char_length(p_body) > 500 or p_body !~ '[^[:space:]　​‌‍﻿]') then
      raise exception '请输入 1 到 500 字的消息';
    end if;
    if p_kind is null or not (
      (p_kind = 'text' and p_sticker_id is null)
      or (p_kind = 'sticker' and p_body is null and coalesce(p_sticker_id, '') in ('received', 'refill', 'melon', 'nap'))
    ) then raise exception '消息类型或表情包无效'; end if;

    sent_at := clock_timestamp();
    if exists (
      select 1 from private.chat_messages
      where author_id = uid and created_at > sent_at - interval '2 seconds'
    ) then raise exception '发送太快，请稍后重试'; end if;

    update private.chat_room set last_sequence = last_sequence + 1 where room_id
      returning last_sequence into next_sequence;
    insert into private.chat_messages (sequence, author_id, request_id, kind, body, sticker_id, created_at)
    values (next_sequence, uid, p_request_id, p_kind, p_body, p_sticker_id, sent_at)
    returning * into saved;
  end if;

  return jsonb_build_object(
    'id', saved.id, 'sequence', saved.sequence, 'created_at', saved.created_at,
    'message', (select to_jsonb(m) from private.visible_chat m where m.id = saved.id)
  );
end;
$$;

create function private.set_chat_hidden(p_id uuid, p_hidden boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update private.chat_messages set hidden = p_hidden where id = p_id;
  if not found then raise exception '公屏消息不存在'; end if;
end;
$$;

revoke all on function public.chat_page(bigint, integer), public.chat_sync(bigint),
  public.chat_send(uuid, text, text, text), private.set_chat_hidden(uuid, boolean) from public, anon, authenticated;
grant execute on function public.chat_page(bigint, integer), public.chat_sync(bigint) to anon, authenticated;
grant execute on function public.chat_send(uuid, text, text, text) to authenticated;
