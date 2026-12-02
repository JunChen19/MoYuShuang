create or replace function public.set_auto_review_settings(p_enabled boolean, p_version integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_settings private.auto_review_settings%rowtype;
  v_now timestamptz;
begin
  perform private.auto_review_require_admin();
  if p_enabled is null or p_version is null then raise exception '设置无效'; end if;
  select * into v_settings from private.auto_review_settings where singleton = true for update;
  if v_settings.version <> p_version then
    return public.get_auto_review_settings() || jsonb_build_object('conflict', true);
  end if;
  if v_settings.enabled <> p_enabled then
    v_now := clock_timestamp();
    update private.auto_review_settings set enabled = p_enabled, version = version + 1,
      updated_at = v_now, updated_by = auth.uid()
      where singleton = true;
    insert into private.auto_review_setting_events
      values (v_settings.version + 1, v_settings.enabled, p_enabled, auth.uid(), v_now);
    update private.auto_review_tasks set status = 'skipped', reason = 'settings_changed',
      lease_until = null where status in ('pending','leased');
    perform private.auto_review_finish_runs();
  end if;
  return public.get_auto_review_settings() || jsonb_build_object('conflict', false);
end;
$$;
