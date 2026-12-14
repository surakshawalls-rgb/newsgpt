-- Run ONCE in the Supabase SQL editor, after creating the user.
-- 1) Dashboard -> Authentication -> Users -> Add user (email + a long unique password, auto-confirm).
-- 2) Replace the email below with that user's email and run this.
insert into public.user_roles (user_id, role)
select id, 'super_admin' from auth.users where email = 'praveenpandey002325@gmail.com'
on conflict do nothing;
-- 3) Sign in at /admin/login; you will be asked to enrol an authenticator app on first login.