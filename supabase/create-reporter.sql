-- Run in the Supabase SQL editor, after creating the user.
-- 1) Dashboard -> Authentication -> Users -> Add user (email + password, auto-confirm).
-- 2) Replace the email, name and area below, then run this.
--    Status 'approved' lets the reporter sign in and write.
--    Status 'pending'  shows "waiting for approval" at sign-in (use it to test that screen).
--    Status 'suspended' blocks the account (sees "Invalid email or password").
insert into public.reporter_profiles (user_id, display_name, status, coverage_area, approved_by, approved_at)
select id, 'Test Reporter', 'approved', 'भदोही', null, now()
from auth.users
where email = 'newsgptreporter@gmail.com'
on conflict (user_id) do update
  set display_name = excluded.display_name,
      status = excluded.status,
      coverage_area = excluded.coverage_area,
      updated_at = now();
