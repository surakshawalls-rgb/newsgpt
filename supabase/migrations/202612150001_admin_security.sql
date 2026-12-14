-- Admin security layer. Review before applying (supabase db push).
-- The browser guard is only UX. These functions and policies are what enforce access.

-- 1) Role checks run server-side, in the database.
create or replace function public.has_admin_role()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.user_roles r
    where r.user_id = auth.uid() and r.role in ('super_admin', 'admin')
  );
$$;

-- is_admin() additionally requires the session to have passed MFA (aal2).
create or replace function public.is_admin()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select public.has_admin_role() and coalesce(auth.jwt() ->> 'aal', '') = 'aal2';
$$;

revoke all on function public.has_admin_role() from public, anon;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.has_admin_role() to authenticated;
grant execute on function public.is_admin() to authenticated;

-- 2) Roles can never be read or written from the client API.
revoke all on public.user_roles from anon, authenticated;

-- 3) Dashboard numbers come from one admin-only function.
create or replace function public.admin_dashboard_stats()
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'not authorised' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'published', (select count(*) from public.news_articles where publication_status = 'published'),
    'review',    (select count(*) from public.news_articles where publication_status in ('draft', 'pending_review')),
    'devices',   (select count(*) from public.user_devices),
    'errors',    (select count(*) from public.notification_queue where status = 'failed')
  );
end;
$$;
revoke all on function public.admin_dashboard_stats() from public, anon;
grant execute on function public.admin_dashboard_stats() to authenticated;

-- 4) Admin-only access to articles (reviewing drafts) and an append-only audit log.
create policy "admin read all articles" on public.news_articles
  for select to authenticated using (public.is_admin());
create policy "admin update articles" on public.news_articles
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admin read audit logs" on public.audit_logs
  for select to authenticated using (public.is_admin());
create policy "admin write own audit logs" on public.audit_logs
  for insert to authenticated with check (public.is_admin() and actor_id = auth.uid());
-- No update/delete policies on audit_logs: entries are append-only.