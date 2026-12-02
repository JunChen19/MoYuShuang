create function private.validate_nickname(p_nickname text) returns text
language plpgsql immutable set search_path = ''
as $$
declare
  v_name text;
  v_visible text;
begin
  if p_nickname is null or octet_length(p_nickname) > 1024 then
    raise exception '昵称须为 2–16 个可见字符' using errcode = '22023';
  end if;

  v_name := normalize(regexp_replace(p_nickname,
    U&'^[\0009-\000D\0020\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]+|[\0009-\000D\0020\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]+$', '', 'g'));

  if v_name ~ U&'[\0001-\001F\007F-\009F\00AD\034F\061C\180E\200B\200C\200E\200F\2028-\202E\2060-\206F\FEFF]' then
    raise exception '昵称不能包含控制字符' using errcode = '22023';
  end if;

  if lower(normalize(v_name, NFKC)) ~ '管理员|审核员|官方|客服|系统|admin|moderator|official|support|system' then
    raise exception '昵称不能使用官方保留称谓' using errcode = '22023';
  end if;

  -- Ignore modifiers attached to a preceding character and count common emoji sequences as one.
  v_visible := regexp_replace(v_name,
    U&'([^\200D])[\0300-\036F\1AB0-\1AFF\1DC0-\1DFF\20D0-\20FF\FE00-\FE0F\FE20-\FE2F\+01F3FB-\+01F3FF]+', '\1', 'g');
  v_visible := regexp_replace(v_visible, U&'[\+01F1E6-\+01F1FF]{2}', '旗', 'g');
  v_visible := regexp_replace(v_visible,
    U&'([\2600-\27FF\+01F300-\+01FAFF])(\200D[\2600-\27FF\+01F300-\+01FAFF])+', '\1', 'g');
  if v_visible ~ U&'[\200D\0300-\036F\1AB0-\1AFF\1DC0-\1DFF\20D0-\20FF\FE00-\FE0F\FE20-\FE2F]'
    or char_length(v_visible) > 16
    or char_length(regexp_replace(v_visible, U&'[\0020\00A0\1680\2000-\200A\202F\205F\3000]', '', 'g')) < 2 then
    raise exception '昵称须为 2–16 个可见字符' using errcode = '22023';
  end if;
  return v_name;
end
$$;

create function public.update_my_nickname(p_nickname text) returns public.profiles
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_profile public.profiles;
begin
  if v_user is null then
    raise exception '请先登录' using errcode = '42501';
  end if;

  update public.profiles
  set nickname = private.validate_nickname(p_nickname)
  where id = v_user
  returning * into v_profile;
  if not found then
    raise exception '个人资料尚未开通';
  end if;
  return v_profile;
end
$$;

revoke all on function private.validate_nickname(text) from public, anon, authenticated;
revoke all on function public.update_my_nickname(text) from public, anon, authenticated;
grant execute on function public.update_my_nickname(text) to authenticated;
