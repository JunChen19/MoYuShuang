alter table private.member_roles
  add column if not exists restore_moderator boolean not null default false
  constraint restore_moderator_requires_admin check (not restore_moderator or role = 'admin');

-- Grant only to the existing registered account. A later registration does not inherit this grant.
insert into private.member_roles (user_id, role)
select i.user_id, 'admin' from private.account_identities i
where i.username = 'ml1453724' and not exists (
  select 1 from private.staff_actions a where a.target = i.username and a.action = 'role.revoke_admin'
)
on conflict (user_id) do update set role = 'admin', restore_moderator = true
where private.member_roles.role = 'moderator';

create or replace function public.admin_users(p_search text default null, p_after_username text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_search text := lower(btrim(coalesce(p_search, '')));
begin
  perform private.require_staff(true);
  if length(v_search) > 64 then raise exception '搜索内容最多 64 字'; end if;
  return (
    select coalesce(jsonb_agg(to_jsonb(q) order by q.username), '[]') from (
      select i.username, p.nickname, p.short_id, coalesce(r.role, 'member') as role,
        i.user_id = auth.uid() as is_self, i.username = 'admin' as is_reserved
      from private.account_identities i
      left join public.profiles p on p.id = i.user_id
      left join private.member_roles r on r.user_id = i.user_id
      where (p_after_username is null or i.username > p_after_username)
        and (v_search = '' or strpos(i.username, v_search) > 0
          or strpos(lower(p.nickname), v_search) > 0 or strpos(lower(p.short_id), v_search) > 0)
      order by i.username
      limit 26
    ) q
  );
end;
$$;

create or replace function public.admin_set_user_admin(
  p_username text, p_expected_role text, p_grant boolean, p_reason text, p_request_id uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_username text := lower(btrim(p_username));
  v_reason text := nullif(btrim(p_reason), '');
  v_args jsonb := jsonb_build_array(v_username, p_expected_role, p_grant, v_reason);
  v_action text := case when p_grant then 'role.grant_admin' else 'role.revoke_admin' end;
  v_prior private.staff_actions%rowtype;
  v_target uuid;
  v_role text;
  v_restore_moderator boolean;
  v_next_role text;
  v_result jsonb;
begin
  perform private.require_staff(true);
  if v_username is null or v_username !~ '^[a-z0-9_]{3,32}$'
    or p_expected_role is null or p_expected_role not in ('member', 'moderator', 'admin')
    or p_grant is null or p_request_id is null then
    raise exception '权限变更参数无效';
  end if;
  if v_reason is null or length(v_reason) > 500 then
    raise exception '请填写 1 至 500 字的权限变更理由';
  end if;
  if v_username = 'admin' then raise exception '不能修改保留管理员账号的权限'; end if;

  -- Serialize permission changes and check the actor again after any concurrent revocation.
  perform pg_advisory_xact_lock(hashtextextended('moyu:admin_permissions', 0));
  perform private.require_staff(true);
  perform pg_advisory_xact_lock(hashtextextended(v_actor::text || ':' || p_request_id::text, 0));
  select * into v_prior from private.staff_actions where actor_id = v_actor and request_id = p_request_id;
  if found then
    if v_prior.action <> v_action or v_prior.arguments <> v_args then
      raise exception '请求已用于另一项站务操作';
    end if;
    return v_prior.after_state;
  end if;

  select i.user_id into v_target from private.account_identities i where i.username = v_username for key share;
  if not found then raise exception '找不到该登录账号'; end if;
  if v_target = v_actor then raise exception '不能修改自己的管理员权限'; end if;

  select r.role, r.restore_moderator into v_role, v_restore_moderator
  from private.member_roles r where r.user_id = v_target;
  v_role := coalesce(v_role, 'member');
  if p_expected_role <> v_role then raise exception '该用户的角色已变化，请查看最新状态'; end if;
  if p_grant = (v_role = 'admin') then return jsonb_build_object('role', v_role); end if;

  if p_grant then
    insert into private.member_roles (user_id, role, restore_moderator)
    values (v_target, 'admin', v_role = 'moderator')
    on conflict (user_id) do update set role = excluded.role, restore_moderator = excluded.restore_moderator;
    v_next_role := 'admin';
  elsif v_restore_moderator then
    update private.member_roles set role = 'moderator', restore_moderator = false where user_id = v_target;
    v_next_role := 'moderator';
  else
    delete from private.member_roles where user_id = v_target;
    v_next_role := 'member';
  end if;

  v_result := jsonb_build_object('role', v_next_role);
  insert into private.staff_actions (actor_id, action, target, reason, before_state, after_state, request_id, arguments)
  values (v_actor, v_action, v_username, v_reason, jsonb_build_object('role', v_role), v_result, p_request_id, v_args);
  return v_result;
end;
$$;

revoke all on function public.admin_users(text, text), public.admin_set_user_admin(text, text, boolean, text, uuid)
  from public, anon, authenticated;
grant execute on function public.admin_users(text, text), public.admin_set_user_admin(text, text, boolean, text, uuid)
  to authenticated;
