-- Newsroom Identity, Staff Profiles, Credits, Promotions & Accountability Migration.
-- Safe to run more than once (idempotent). Preserves all existing data & RLS security.
--
-- Features:
--   1. Unified staff_profiles table for BOTH Reporters and Admins/Editors.
--   2. staff-avatars public bucket (EXIF-stripped JPG/PNG/WebP, max 2 MB).
--   3. Admin upload access to story-images bucket as well.
--   4. Author & Reviewer tracking columns on news_articles.
--   5. Self-service profile RPCs (cannot self-promote or self-deactivate).
--   6. Admin Team Directory + Edit/Promote/Activate/Deactivate RPCs + Audit Logs.
--   7. Safe public author credit RPC (never exposes email or phone).

-- 1) Storage bucket for staff profile photos
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('staff-avatars', 'staff-avatars', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = true,
      file_size_limit = 2097152,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "staff upload own avatar" on storage.objects;
create policy "staff upload own avatar" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'staff-avatars'
    and (public.is_reporter() or public.is_admin())
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "staff update own avatar" on storage.objects;
create policy "staff update own avatar" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'staff-avatars'
    and (public.is_reporter() or public.is_admin())
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "staff delete own avatar" on storage.objects;
create policy "staff delete own avatar" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'staff-avatars'
    and (public.is_reporter() or public.is_admin())
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Allow verified admins to upload story cover images too
drop policy if exists "admins upload story images" on storage.objects;
create policy "admins upload story images" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'story-images'
    and public.is_admin()
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create or replace function public.staff_avatar_url(path text)
returns text
language sql immutable
as $$
  select 'https://yfairppdoxbgkpvspbep.supabase.co/storage/v1/object/public/staff-avatars/' || path;
$$;

-- 2) Unified staff_profiles table
create table if not exists public.staff_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text not null check (char_length(full_name) between 2 and 80),
  designation text not null default 'Reporter' check (char_length(designation) between 2 and 80),
  department text not null default 'Local Desk' check (char_length(department) between 2 and 80),
  bio text check (bio is null or char_length(bio) <= 400),
  coverage_area text check (coverage_area is null or char_length(coverage_area) <= 80),
  preferred_language text not null default 'hi' check (preferred_language in ('hi', 'en')),
  avatar_path text,
  avatar_url text,
  phone text check (phone is null or char_length(phone) <= 24),
  is_active boolean not null default true,
  show_public_credit boolean not null default true,
  updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.staff_profiles enable row level security;
revoke all on public.staff_profiles from anon, authenticated;

-- Backfill existing admins and reporters safely (idempotent)
insert into public.staff_profiles (user_id, email, full_name, designation, department, is_active)
select u.id,
       u.email,
       coalesce(nullif(split_part(u.email, '@', 1), ''), 'Admin'),
       case when r.role = 'super_admin' then 'Chief Editor & Admin' else 'Editor & Admin' end,
       'Editorial',
       true
from public.user_roles r
join auth.users u on u.id = r.user_id
where r.role in ('super_admin', 'admin')
on conflict (user_id) do nothing;

insert into public.staff_profiles (user_id, email, full_name, designation, department, coverage_area, preferred_language, is_active)
select rp.user_id,
       u.email,
       rp.display_name,
       'Reporter',
       'Local Desk',
       rp.coverage_area,
       rp.preferred_language,
       (rp.status = 'approved')
from public.reporter_profiles rp
join auth.users u on u.id = rp.user_id
on conflict (user_id) do nothing;

-- 3) Author & Reviewer tracking columns on news_articles
alter table public.news_articles
  add column if not exists author_designation text,
  add column if not exists author_avatar_url text,
  add column if not exists posted_by_name text,
  add column if not exists reviewed_by_name text;

-- 4) Self-service profile read (both Reporters & Admins)
create or replace function public.my_staff_profile()
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  v_role text;
  v_email text;
  prof public.staff_profiles%rowtype;
  v_published int;
  v_total int;
begin
  if uid is null then
    raise exception 'not authorised' using errcode = '42501';
  end if;

  v_role := public.get_my_role();
  if v_role not in ('admin', 'reporter') then
    raise exception 'not authorised' using errcode = '42501';
  end if;

  select email into v_email from auth.users where id = uid;
  select * into prof from public.staff_profiles where user_id = uid;

  if not found then
    insert into public.staff_profiles (user_id, email, full_name, designation, department, is_active)
    values (
      uid,
      v_email,
      coalesce(nullif(split_part(v_email, '@', 1), ''), 'NewsGPT Staff'),
      case when v_role = 'admin' then 'Editor & Admin' else 'Reporter' end,
      case when v_role = 'admin' then 'Editorial' else 'Local Desk' end,
      true
    )
    returning * into prof;
  end if;

  select count(*) filter (where publication_status = 'published'), count(*)
    into v_published, v_total
    from public.news_articles
   where author_id = uid;

  return jsonb_build_object(
    'user_id', prof.user_id,
    'email', v_email,
    'role', v_role,
    'full_name', prof.full_name,
    'designation', prof.designation,
    'department', prof.department,
    'bio', prof.bio,
    'coverage_area', prof.coverage_area,
    'preferred_language', prof.preferred_language,
    'avatar_path', prof.avatar_path,
    'avatar_url', prof.avatar_url,
    'phone', prof.phone,
    'is_active', prof.is_active,
    'show_public_credit', prof.show_public_credit,
    'published_count', coalesce(v_published, 0),
    'total_stories', coalesce(v_total, 0),
    'updated_at', prof.updated_at
  );
end;
$$;

-- 5) Self-service profile save (cannot self-promote or self-deactivate!)
create or replace function public.save_my_staff_profile(
  p_full_name text,
  p_designation text,
  p_department text,
  p_bio text default null,
  p_coverage_area text default null,
  p_preferred_language text default 'hi',
  p_avatar_path text default null,
  p_phone text default null,
  p_show_public_credit boolean default true
)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  v_role text;
  v_email text;
  v_name text := btrim(coalesce(p_full_name, ''));
  v_desig text := btrim(coalesce(p_designation, ''));
  v_dept text := coalesce(nullif(btrim(coalesce(p_department, '')), ''), 'Local Desk');
  v_bio text := nullif(btrim(coalesce(p_bio, '')), '');
  v_area text := nullif(btrim(coalesce(p_coverage_area, '')), '');
  v_avatar_path text := nullif(btrim(coalesce(p_avatar_path, '')), '');
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_avatar_url text;
  prof public.staff_profiles%rowtype;
begin
  if uid is null then
    raise exception 'not authorised' using errcode = '42501';
  end if;

  v_role := public.get_my_role();
  if v_role not in ('admin', 'reporter') then
    raise exception 'not authorised' using errcode = '42501';
  end if;

  if char_length(v_name) not between 2 and 80 then
    raise exception 'invalid name' using errcode = '22023';
  end if;
  if char_length(v_desig) not between 2 and 80 then
    raise exception 'invalid designation' using errcode = '22023';
  end if;
  if v_bio is not null and char_length(v_bio) > 400 then
    raise exception 'bio too long' using errcode = '22023';
  end if;
  if coalesce(p_preferred_language, '') not in ('hi', 'en') then
    raise exception 'invalid language' using errcode = '22023';
  end if;
  if v_avatar_path is not null
     and v_avatar_path !~ ('^' || uid::text || '/[A-Za-z0-9._-]{1,100}\.(jpg|jpeg|png|webp)$') then
    raise exception 'invalid avatar' using errcode = '22023';
  end if;

  v_avatar_url := case when v_avatar_path is null then null else public.staff_avatar_url(v_avatar_path) end;
  select email into v_email from auth.users where id = uid;

  insert into public.staff_profiles (
    user_id, email, full_name, designation, department, bio, coverage_area,
    preferred_language, avatar_path, avatar_url, phone, show_public_credit, updated_by, updated_at
  ) values (
    uid, v_email, v_name, v_desig, v_dept, v_bio, v_area,
    p_preferred_language, v_avatar_path, v_avatar_url, v_phone, coalesce(p_show_public_credit, true), uid, now()
  )
  on conflict (user_id) do update set
    email = excluded.email,
    full_name = excluded.full_name,
    designation = excluded.designation,
    department = excluded.department,
    bio = excluded.bio,
    coverage_area = excluded.coverage_area,
    preferred_language = excluded.preferred_language,
    avatar_path = excluded.avatar_path,
    avatar_url = excluded.avatar_url,
    phone = excluded.phone,
    show_public_credit = excluded.show_public_credit,
    updated_by = uid,
    updated_at = now()
  returning * into prof;

  -- Keep reporter_profiles synced if this user is a reporter
  update public.reporter_profiles set
    display_name = v_name,
    preferred_language = p_preferred_language,
    coverage_area = coalesce(coverage_area, v_area),
    updated_at = now()
  where user_id = uid;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (
    uid,
    'staff_profile_updated',
    'staff_profiles',
    uid,
    jsonb_build_object('full_name', v_name, 'designation', v_desig)
  );

  return public.my_staff_profile();
end;
$$;

-- 6) Admin Team Directory (all admins, reporters, pending, inactive)
create or replace function public.admin_list_staff_profiles()
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  result jsonb;
begin
  if not public.is_admin() then
    raise exception 'not authorised' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(row_data order by row_data->>'role', row_data->>'full_name'), '[]'::jsonb)
    into result
    from (
      select jsonb_build_object(
        'user_id', u.id,
        'email', u.email,
        'role', case
          when exists (select 1 from public.user_roles r where r.user_id = u.id and r.role = 'super_admin') then 'super_admin'
          when exists (select 1 from public.user_roles r where r.user_id = u.id and r.role = 'admin') then 'admin'
          when exists (select 1 from public.reporter_profiles rp where rp.user_id = u.id and rp.status = 'approved') then 'reporter'
          when exists (select 1 from public.reporter_profiles rp where rp.user_id = u.id and rp.status = 'pending') then 'pending'
          when exists (select 1 from public.reporter_profiles rp where rp.user_id = u.id and rp.status = 'suspended') then 'suspended'
          else 'none'
        end,
        'full_name', coalesce(sp.full_name, rp.display_name, split_part(u.email, '@', 1)),
        'designation', coalesce(sp.designation, case when exists (select 1 from public.user_roles r where r.user_id = u.id) then 'Editor & Admin' else 'Reporter' end),
        'department', coalesce(sp.department, case when exists (select 1 from public.user_roles r where r.user_id = u.id) then 'Editorial' else 'Local Desk' end),
        'bio', sp.bio,
        'coverage_area', coalesce(sp.coverage_area, rp.coverage_area),
        'preferred_language', coalesce(sp.preferred_language, rp.preferred_language, 'hi'),
        'avatar_url', sp.avatar_url,
        'phone', sp.phone,
        'is_active', coalesce(sp.is_active, rp.status = 'approved', true),
        'show_public_credit', coalesce(sp.show_public_credit, true),
        'published_count', (select count(*) from public.news_articles a where a.author_id = u.id and a.publication_status = 'published'),
        'pending_count', (select count(*) from public.news_articles a where a.author_id = u.id and a.publication_status = 'pending_review'),
        'updated_at', coalesce(sp.updated_at, rp.updated_at, u.created_at)
      ) as row_data
      from auth.users u
      left join public.staff_profiles sp on sp.user_id = u.id
      left join public.reporter_profiles rp on rp.user_id = u.id
      where exists (select 1 from public.user_roles r where r.user_id = u.id)
         or rp.user_id is not null
         or sp.user_id is not null
    ) t;

  return result;
end;
$$;

-- 7) Admin update / promote / activate / deactivate ANY staff profile
create or replace function public.admin_update_staff_profile(
  p_target_user_id uuid,
  p_full_name text,
  p_designation text,
  p_department text,
  p_coverage_area text default null,
  p_bio text default null,
  p_is_active boolean default true,
  p_show_public_credit boolean default true,
  p_role text default null
)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  v_email text;
  v_name text := btrim(coalesce(p_full_name, ''));
  v_desig text := btrim(coalesce(p_designation, ''));
  v_dept text := coalesce(nullif(btrim(coalesce(p_department, '')), ''), 'Local Desk');
  v_area text := nullif(btrim(coalesce(p_coverage_area, '')), '');
  v_bio text := nullif(btrim(coalesce(p_bio, '')), '');
  v_active boolean := coalesce(p_is_active, true);
begin
  if not public.is_admin() then
    raise exception 'not authorised' using errcode = '42501';
  end if;
  if p_target_user_id is null then
    raise exception 'target user required' using errcode = '22023';
  end if;
  if char_length(v_name) not between 2 and 80 or char_length(v_desig) not between 2 and 80 then
    raise exception 'invalid name or designation' using errcode = '22023';
  end if;
  if p_target_user_id = uid and not v_active then
    raise exception 'cannot deactivate your own account' using errcode = '22023';
  end if;

  select email into v_email from auth.users where id = p_target_user_id;
  if v_email is null then
    raise exception 'user not found' using errcode = 'P0002';
  end if;

  insert into public.staff_profiles (
    user_id, email, full_name, designation, department, coverage_area, bio,
    is_active, show_public_credit, updated_by, updated_at
  ) values (
    p_target_user_id, v_email, v_name, v_desig, v_dept, v_area, v_bio,
    v_active, coalesce(p_show_public_credit, true), uid, now()
  )
  on conflict (user_id) do update set
    email = excluded.email,
    full_name = excluded.full_name,
    designation = excluded.designation,
    department = excluded.department,
    coverage_area = excluded.coverage_area,
    bio = excluded.bio,
    is_active = excluded.is_active,
    show_public_credit = excluded.show_public_credit,
    updated_by = uid,
    updated_at = now();

  -- Role promotion / status management
  if p_role = 'admin' then
    insert into public.user_roles (user_id, role)
    values (p_target_user_id, 'admin')
    on conflict (user_id, role) do nothing;
    -- Keep reporter profile active if they also have one
    update public.reporter_profiles set status = case when v_active then 'approved' else 'suspended' end, updated_at = now()
    where user_id = p_target_user_id;
  elsif p_role = 'reporter' then
    if p_target_user_id <> uid then
      delete from public.user_roles where user_id = p_target_user_id and role = 'admin';
    end if;
    insert into public.reporter_profiles (user_id, display_name, status, coverage_area, approved_by, approved_at)
    values (p_target_user_id, v_name, case when v_active then 'approved' else 'suspended' end, v_area, uid, now())
    on conflict (user_id) do update set
      display_name = excluded.display_name,
      status = case when v_active then 'approved' else 'suspended' end,
      coverage_area = excluded.coverage_area,
      approved_by = uid,
      updated_at = now();
  elsif p_role = 'pending' then
    update public.reporter_profiles set status = 'pending', updated_at = now() where user_id = p_target_user_id;
  elsif p_role = 'suspended' or not v_active then
    update public.reporter_profiles set status = 'suspended', updated_at = now() where user_id = p_target_user_id;
  elsif v_active then
    update public.reporter_profiles set status = 'approved', updated_at = now() where user_id = p_target_user_id;
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (
    uid,
    'staff_profile_admin_updated',
    'staff_profiles',
    p_target_user_id,
    jsonb_build_object(
      'full_name', v_name,
      'designation', v_desig,
      'role', coalesce(p_role, 'unchanged'),
      'is_active', v_active
    )
  );

  return jsonb_build_object('ok', true, 'user_id', p_target_user_id);
end;
$$;

-- 8) Audit log feed for Admin accountability
create or replace function public.admin_recent_audit_logs(p_limit int default 40)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  result jsonb;
begin
  if not public.is_admin() then
    raise exception 'not authorised' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(item), '[]'::jsonb)
    into result
    from (
      select jsonb_build_object(
        'id', l.id,
        'action', l.action,
        'entity_type', l.entity_type,
        'details', l.details,
        'created_at', l.created_at,
        'actor_name', coalesce(sp.full_name, u.email, 'System')
      ) as item
      from public.audit_logs l
      left join public.staff_profiles sp on sp.user_id = l.actor_id
      left join auth.users u on u.id = l.actor_id
      order by l.created_at desc
      limit least(greatest(coalesce(p_limit, 40), 1), 100)
    ) s;

  return result;
end;
$$;

-- 9) Safe public author credit endpoint (NO email, NO phone)
create or replace function public.public_author_profile(p_author_id uuid)
returns jsonb
language sql stable security definer
set search_path = public
as $$
  select jsonb_build_object(
    'user_id', sp.user_id,
    'full_name', sp.full_name,
    'designation', sp.designation,
    'department', sp.department,
    'bio', sp.bio,
    'coverage_area', sp.coverage_area,
    'avatar_url', sp.avatar_url,
    'published_count', (
      select count(*) from public.news_articles a
      where a.author_id = sp.user_id and a.publication_status = 'published'
    )
  )
  from public.staff_profiles sp
  where sp.user_id = p_author_id
    and sp.show_public_credit = true
    and sp.is_active = true;
$$;

-- 10) Upgrade admin_publish_story to stamp real staff attribution & check active status
create or replace function public.admin_publish_story(
  p_headline text,
  p_content text,
  p_category text,
  p_area text,
  p_language text,
  p_image_path text default null,
  p_source_url text default null,
  p_is_breaking boolean default false,
  p_publish boolean default true
)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  sp public.staff_profiles%rowtype;
  v_headline text := btrim(coalesce(p_headline, ''));
  v_content text := btrim(coalesce(p_content, ''));
  v_area text := coalesce(nullif(btrim(coalesce(p_area, '')), ''), 'भदोही');
  v_image_path text := nullif(btrim(coalesce(p_image_path, '')), '');
  v_source_url text := nullif(btrim(coalesce(p_source_url, '')), '');
  v_status text := case when coalesce(p_publish, true) then 'published' else 'draft' end;
  v_author_name text;
  v_author_desig text;
  v_author_avatar text;
  v_summary text;
  v_id uuid;
begin
  if uid is null or not public.is_admin() then
    raise exception 'not authorised' using errcode = '42501';
  end if;
  select * into sp from public.staff_profiles where user_id = uid;
  if found and not sp.is_active then
    raise exception 'account inactive' using errcode = '42501';
  end if;
  if char_length(v_headline) not between 5 and 200 or char_length(v_content) not between 50 and 20000 then
    raise exception 'invalid content' using errcode = '22023';
  end if;
  if coalesce(p_language, '') not in ('hi', 'en') then
    raise exception 'invalid language' using errcode = '22023';
  end if;
  if not exists (select 1 from public.categories c where c.slug = coalesce(p_category, '') and c.active) then
    raise exception 'invalid category' using errcode = '22023';
  end if;
  if v_source_url is not null and v_source_url !~ '^https?://' then
    raise exception 'invalid source url' using errcode = '22023';
  end if;

  v_author_name := case when sp.user_id is not null and sp.show_public_credit then sp.full_name else 'NewsGPT Desk' end;
  v_author_desig := case when sp.user_id is not null and sp.show_public_credit then sp.designation else 'Editorial Desk' end;
  v_author_avatar := case when sp.user_id is not null and sp.show_public_credit then sp.avatar_url else null end;
  v_summary := left(regexp_replace(v_content, '\s+', ' ', 'g'), 240);

  insert into public.news_articles (
    headline, slug, summary, content, language,
    author, author_id, author_designation, author_avatar_url,
    posted_by_name, reviewed_by_name, origin,
    publication_status, feed_topic, area, image_path, image_url,
    original_source_url, is_breaking,
    published_at, original_published_at, reviewed_by, reviewed_at
  ) values (
    v_headline,
    'a-' || replace(gen_random_uuid()::text, '-', ''),
    v_summary, v_content, p_language,
    v_author_name, uid, v_author_desig, v_author_avatar,
    coalesce(sp.full_name, 'Admin'), coalesce(sp.full_name, 'Admin'), 'admin',
    v_status, p_category, v_area, v_image_path,
    case when v_image_path is null then null else public.story_image_url(v_image_path) end,
    coalesce(v_source_url, 'https://newsgpt.local/news'),
    coalesce(p_is_breaking, false),
    case when v_status = 'published' then now() end,
    case when v_status = 'published' then now() end,
    uid, now()
  )
  returning id into v_id;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (
    uid,
    case when v_status = 'published' then 'admin_story_published' else 'admin_story_drafted' end,
    'news_articles',
    v_id,
    jsonb_build_object('headline', v_headline, 'posted_by', coalesce(sp.full_name, 'Admin'), 'is_breaking', coalesce(p_is_breaking, false))
  );

  return jsonb_build_object('id', v_id, 'status', v_status);
end;
$$;

-- Grants
revoke all on function public.staff_avatar_url(text) from public, anon;
revoke all on function public.my_staff_profile() from public, anon;
revoke all on function public.save_my_staff_profile(text, text, text, text, text, text, text, text, boolean) from public, anon;
revoke all on function public.admin_list_staff_profiles() from public, anon;
revoke all on function public.admin_update_staff_profile(uuid, text, text, text, text, text, boolean, boolean, text) from public, anon;
revoke all on function public.admin_recent_audit_logs(int) from public, anon;
revoke all on function public.admin_publish_story(text, text, text, text, text, text, text, boolean, boolean) from public, anon;

grant execute on function public.staff_avatar_url(text) to authenticated;
grant execute on function public.my_staff_profile() to authenticated;
grant execute on function public.save_my_staff_profile(text, text, text, text, text, text, text, text, boolean) to authenticated;
grant execute on function public.admin_list_staff_profiles() to authenticated;
grant execute on function public.admin_update_staff_profile(uuid, text, text, text, text, text, boolean, boolean, text) to authenticated;
grant execute on function public.admin_recent_audit_logs(int) to authenticated;
grant execute on function public.admin_publish_story(text, text, text, text, text, text, text, boolean, boolean) to authenticated;
grant execute on function public.public_author_profile(uuid) to anon, authenticated;

notify pgrst, 'reload schema';
