-- Phase A: reporter applications and admin management. Safe to run twice.

-- 1) A sign-up flagged as a reporter application gets a 'pending' profile.
--    The status is fixed here; nothing the client sends can change it.
create or replace function public.handle_reporter_application()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_name text := btrim(coalesce(new.raw_user_meta_data->>'display_name', ''));
  v_lang text := new.raw_user_meta_data->>'preferred_language';
begin
  if coalesce(new.raw_user_meta_data->>'reporter_application', '') <> 'true' then
    return new;
  end if;
  -- Rate limit: 20 applications per hour in total.
  perform pg_advisory_xact_lock(hashtext('reporter_application'));
  if (select count(*) from public.reporter_profiles
       where status = 'pending' and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'too many applications';
  end if;
  if char_length(v_name) not between 2 and 80 then
    raise exception 'invalid name';
  end if;
  insert into public.reporter_profiles (user_id, display_name, status, preferred_language)
  values (new.id, v_name, 'pending', case when v_lang = 'en' then 'en' else 'hi' end)
  on conflict (user_id) do nothing;
  return new;
end $$;
revoke all on function public.handle_reporter_application() from public, anon, authenticated;
drop trigger if exists on_reporter_application on auth.users;
create trigger on_reporter_application after insert on auth.users
  for each row execute function public.handle_reporter_application();

-- 2) Admin only (password + MFA): list reporters.
create or replace function public.admin_list_reporters()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'not authorised' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'user_id', p.user_id, 'name', p.display_name, 'email', u.email,
      'status', p.status, 'area', p.coverage_area,
      'confirmed', u.email_confirmed_at is not null) order by p.created_at desc)
    from public.reporter_profiles p join auth.users u on u.id = p.user_id
  ), '[]'::jsonb);
end $$;

-- 3) Admin only: approve, suspend, reinstate or set area. Every action is audited.
create or replace function public.admin_manage_reporter(p_user_id uuid, p_action text, p_area text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  p public.reporter_profiles%rowtype;
  v_area text := nullif(btrim(coalesce(p_area, '')), '');
begin
  if not public.is_admin() then
    raise exception 'not authorised' using errcode = '42501';
  end if;
  select * into p from public.reporter_profiles where user_id = p_user_id for update;
  if not found then
    raise exception 'reporter not found';
  end if;
  if p_action = 'approve' and p.status = 'pending' then
    update public.reporter_profiles set status = 'approved', approved_by = auth.uid(),
      approved_at = now(), updated_at = now() where user_id = p_user_id;
  elsif p_action = 'suspend' and p.status in ('pending', 'approved') then
    update public.reporter_profiles set status = 'suspended', updated_at = now() where user_id = p_user_id;
  elsif p_action = 'reinstate' and p.status = 'suspended' then
    update public.reporter_profiles set status = 'approved', approved_by = auth.uid(),
      approved_at = now(), updated_at = now() where user_id = p_user_id;
  elsif p_action = 'set_area' and coalesce(char_length(v_area), 0) <= 80 then
    update public.reporter_profiles set coverage_area = v_area, updated_at = now() where user_id = p_user_id;
  else
    raise exception 'action not allowed';
  end if;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'reporter_' || p_action, 'reporter_profiles', p_user_id,
          jsonb_build_object('previous_status', p.status, 'previous_area', p.coverage_area, 'area', v_area));
end $$;

revoke all on function public.admin_list_reporters() from public, anon;
revoke all on function public.admin_manage_reporter(uuid, text, text) from public, anon;
grant execute on function public.admin_list_reporters() to authenticated;
grant execute on function public.admin_manage_reporter(uuid, text, text) to authenticated;
notify pgrst, 'reload schema';
