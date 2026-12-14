-- Admin master switch for push notifications.
-- Safe to run more than once (everything is "create or replace" / "on conflict do nothing").

-- 1) The switch itself lives in app_settings. New installs start PAUSED.
insert into public.app_settings (key, value)
values ('notifications', jsonb_build_object('enabled', false))
on conflict (key) do nothing;

-- 2) The app (and the push worker) read the switch through this one function.
--    It returns only true/false, so app_settings itself stays closed to the public.
create or replace function public.notifications_enabled()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select coalesce(
    (select (value ->> 'enabled')::boolean from public.app_settings where key = 'notifications'),
    false
  );
$$;
revoke all on function public.notifications_enabled() from public;
grant execute on function public.notifications_enabled() to anon, authenticated, service_role;

-- 3) Only a verified admin (password + MFA) can flip the switch. Every change is logged.
create or replace function public.admin_set_notifications(allow_notifications boolean)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'not authorised' using errcode = '42501';
  end if;

  insert into public.app_settings (key, value, updated_at)
  values ('notifications', jsonb_build_object('enabled', allow_notifications), now())
  on conflict (key) do update
    set value = jsonb_build_object('enabled', allow_notifications), updated_at = now();

  insert into public.audit_logs (actor_id, action, entity_type, details)
  values (
    auth.uid(),
    case when allow_notifications then 'notifications_allowed' else 'notifications_paused' end,
    'app_settings',
    jsonb_build_object('enabled', allow_notifications)
  );

  return jsonb_build_object('enabled', allow_notifications);
end;
$$;
revoke all on function public.admin_set_notifications(boolean) from public, anon;
grant execute on function public.admin_set_notifications(boolean) to authenticated;

-- 4) What the admin Notifications page shows: the switch, 7-day totals, and recent items.
create or replace function public.admin_notification_overview(recent_limit integer default 20)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  setting record;
begin
  if not public.is_admin() then
    raise exception 'not authorised' using errcode = '42501';
  end if;

  select value, updated_at into setting from public.app_settings where key = 'notifications';

  return jsonb_build_object(
    'enabled', coalesce((setting.value ->> 'enabled')::boolean, false),
    'updated_at', setting.updated_at,
    'counts', (
      select coalesce(jsonb_object_agg(s.status, s.n), '{}'::jsonb)
      from (
        select status, count(*) as n
        from public.notification_queue
        where created_at > now() - interval '7 days'
        group by status
      ) s
    ),
    'recent', (
      select coalesce(jsonb_agg(r order by r.created_at desc), '[]'::jsonb)
      from (
        select id, type, status,
               payload ->> 'title' as title,
               payload ->> 'language' as language,
               created_at, processed_at, last_error
        from public.notification_queue
        order by created_at desc
        limit greatest(1, least(recent_limit, 100))
      ) r
    )
  );
end;
$$;
revoke all on function public.admin_notification_overview(integer) from public, anon;
grant execute on function public.admin_notification_overview(integer) to authenticated;

notify pgrst, 'reload schema';