-- Reporter role (Phase 1, step 1 of 3). Review before applying (supabase db push).
-- Safe to run more than once. Nothing here changes the admin functions.
--
-- Who is a reporter?  A row in reporter_profiles.
--   pending   = signed up / added, waiting for an admin to approve
--   approved  = may write stories
--   suspended = blocked (sees the same generic "Invalid email or password")
-- The table is closed to the client API, exactly like user_roles. The app can only
-- ask the functions below.

create table if not exists public.reporter_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 2 and 80),
  status text not null default 'pending' check (status in ('pending', 'approved', 'suspended')),
  coverage_area text check (coverage_area is null or char_length(coverage_area) <= 80),
  preferred_language text not null default 'hi' check (preferred_language in ('hi', 'en')),
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.reporter_profiles enable row level security;
revoke all on public.reporter_profiles from anon, authenticated;
-- No policies on purpose: with RLS on and no policy, the client API sees nothing.

-- True only for an approved reporter. Used by RLS policies and the story functions.
create or replace function public.is_reporter()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.reporter_profiles p
    where p.user_id = auth.uid() and p.status = 'approved'
  );
$$;

-- The one answer the app routes by: admin, reporter, reporter_pending or none.
-- 'none' also covers suspended reporters and accounts with no role at all.
-- 'admin' here only means "has the admin role"; the admin area still needs MFA (is_admin()).
create or replace function public.get_my_role()
returns text
language sql stable security definer
set search_path = public
as $$
  select case
    when auth.uid() is null then 'none'
    when public.has_admin_role() then 'admin'
    when exists (select 1 from public.reporter_profiles p
                 where p.user_id = auth.uid() and p.status = 'approved') then 'reporter'
    when exists (select 1 from public.reporter_profiles p
                 where p.user_id = auth.uid() and p.status = 'pending') then 'reporter_pending'
    else 'none'
  end;
$$;

-- What the reporter portal shows about the signed-in reporter.
create or replace function public.reporter_my_profile()
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  result jsonb;
begin
  if not public.is_reporter() then
    raise exception 'not authorised' using errcode = '42501';
  end if;

  select jsonb_build_object(
           'display_name', p.display_name,
           'coverage_area', p.coverage_area,
           'preferred_language', p.preferred_language
         )
    into result
    from public.reporter_profiles p
   where p.user_id = auth.uid();

  return result;
end;
$$;

revoke all on function public.is_reporter() from public, anon;
revoke all on function public.get_my_role() from public, anon;
revoke all on function public.reporter_my_profile() from public, anon;
grant execute on function public.is_reporter() to authenticated;
grant execute on function public.get_my_role() to authenticated;
grant execute on function public.reporter_my_profile() to authenticated;

notify pgrst, 'reload schema';
