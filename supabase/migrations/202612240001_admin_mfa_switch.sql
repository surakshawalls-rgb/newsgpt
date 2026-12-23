-- Admin two-step check: one switch in the database. Safe to run more than once.
--
-- Installing this changes NOTHING by itself: the check stays ON until the switch is
-- turned off (see supabase/setup/admin-mfa-switch.sql). If the setting is missing or
-- unreadable, the check is ON. Only an explicit "required": false pauses it.
--
-- is_admin() is what every admin policy and admin function relies on, so the database
-- stays the one place that decides.

insert into public.app_settings (key, value)
values ('admin_mfa', jsonb_build_object('required', true))
on conflict (key) do nothing;

create or replace function public.admin_mfa_required()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select coalesce(
    (select (value ->> 'required')::boolean from public.app_settings where key = 'admin_mfa'),
    true
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select public.has_admin_role()
     and (not public.admin_mfa_required() or coalesce(auth.jwt() ->> 'aal', '') = 'aal2');
$$;

revoke all on function public.admin_mfa_required() from public, anon;
grant execute on function public.admin_mfa_required() to authenticated;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

notify pgrst, 'reload schema';