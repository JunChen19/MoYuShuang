create function private.is_chat_sticker(p_id text) returns boolean
language sql immutable set search_path = ''
as $$
  select coalesce(p_id in ('received', 'refill', 'melon', 'nap', 'game_on', 'cheer', 'slacking', 'clock_out'), false);
$$;
revoke all on function private.is_chat_sticker(text) from public, anon, authenticated;

alter table private.chat_messages
  drop constraint chat_messages_check,
  add constraint chat_messages_payload_check check (
    (kind = 'text' and body is not null and char_length(body) between 1 and 500
      and body ~ '[^[:space:]　​‌‍﻿]' and sticker_id is null)
    or (kind = 'sticker' and body is null and sticker_id is not null
      and private.is_chat_sticker(sticker_id))
  );

create or replace function public.chat_send(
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
      or (p_kind = 'sticker' and p_body is null and private.is_chat_sticker(p_sticker_id))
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
