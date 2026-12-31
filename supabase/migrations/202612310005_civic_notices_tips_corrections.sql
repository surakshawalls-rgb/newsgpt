-- Phase 4 & 5: Civic/Public Notices (with expiry), Citizen Local News Tips, and Report Corrections.
-- Additive and idempotent. Does NOT alter or delete existing news_articles rows.
-- Local only: push together with 202612310004_source_registry_and_clusters.sql when ready.

-- 1) Structured Civic / Public Notices
create table if not exists public.civic_notices (
  id uuid primary key default gen_random_uuid(),
  area_id text not null references public.geo_areas(id),
  category text not null check (category in (
    'water', 'power', 'road', 'holiday', 'scheme', 'exam', 'job', 'agriculture', 'event', 'other'
  )),
  title text not null check (char_length(title) between 4 and 180),
  body text not null check (char_length(body) between 10 and 2000),
  authority text not null check (char_length(authority) between 2 and 120),
  official_url text check (official_url is null or official_url ~ '^https?://'),
  language text not null default 'hi' check (language in ('hi', 'en')),
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  status text not null default 'draft' check (status in ('draft', 'published', 'expired', 'withdrawn')),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (expires_at > issued_at)
);

create index if not exists civic_notices_active_area_idx
  on public.civic_notices (area_id, expires_at desc)
  where status = 'published';

alter table public.civic_notices enable row level security;
revoke all on public.civic_notices from anon, authenticated;
grant select on public.civic_notices to anon, authenticated;

drop policy if exists "public read active civic notices" on public.civic_notices;
create policy "public read active civic notices" on public.civic_notices
  for select to anon, authenticated
  using (status = 'published' and expires_at > now());

-- 2) Citizen Local News Tips (private moderation queue — NO public SELECT)
create table if not exists public.news_tips (
  id uuid primary key default gen_random_uuid(),
  area_id text references public.geo_areas(id),
  title text not null check (char_length(title) between 5 and 160),
  description text not null check (char_length(description) between 15 and 2000),
  contact_optional text check (contact_optional is null or char_length(contact_optional) <= 120),
  consent_given boolean not null check (consent_given = true),
  status text not null default 'pending' check (status in ('pending', 'reviewing', 'assigned', 'accepted', 'rejected')),
  review_note text check (review_note is null or char_length(review_note) <= 400),
  reviewed_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create index if not exists news_tips_status_idx
  on public.news_tips (status, created_at desc);

alter table public.news_tips enable row level security;
revoke all on public.news_tips from anon, authenticated;

-- 3) Correction / Wrong-Location / Broken-Link Reports (NO public SELECT)
create table if not exists public.article_corrections (
  id uuid primary key default gen_random_uuid(),
  article_id text not null check (char_length(article_id) between 1 and 500),
  area_id text references public.geo_areas(id),
  issue_type text not null check (issue_type in (
    'correction', 'wrong_location', 'duplicate', 'outdated', 'broken_link', 'misleading'
  )),
  note text not null check (char_length(note) between 5 and 1000),
  source_url text check (source_url is null or source_url ~ '^https?://'),
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  reviewed_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create index if not exists article_corrections_status_idx
  on public.article_corrections (status, created_at desc);

alter table public.article_corrections enable row level security;
revoke all on public.article_corrections from anon, authenticated;

-- 4) Public Submission RPCs (validated, consent-checked, no broad table grants)
create or replace function public.submit_news_tip(
  p_area_id text,
  p_title text,
  p_description text,
  p_contact text default null,
  p_consent boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if not coalesce(p_consent, false) then
    raise exception 'Consent is required before submitting a news tip.';
  end if;
  if char_length(trim(coalesce(p_title, ''))) < 5 or char_length(trim(p_title)) > 160 then
    raise exception 'Title must be between 5 and 160 characters.';
  end if;
  if char_length(trim(coalesce(p_description, ''))) < 15 or char_length(trim(p_description)) > 2000 then
    raise exception 'Description must be between 15 and 2000 characters.';
  end if;
  if p_area_id is not null and not exists (select 1 from public.geo_areas where id = p_area_id) then
    raise exception 'Unknown area identifier.';
  end if;

  insert into public.news_tips (area_id, title, description, contact_optional, consent_given)
  values (
    p_area_id,
    trim(p_title),
    trim(p_description),
    nullif(trim(coalesce(p_contact, '')), ''),
    true
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.submit_news_tip(text, text, text, text, boolean) from public;
grant execute on function public.submit_news_tip(text, text, text, text, boolean) to anon, authenticated;

create or replace function public.submit_article_correction(
  p_article_id text,
  p_issue_type text,
  p_note text,
  p_source_url text default null,
  p_area_id text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_url text := nullif(trim(coalesce(p_source_url, '')), '');
begin
  if char_length(trim(coalesce(p_article_id, ''))) < 1 then
    raise exception 'Article identifier is required.';
  end if;
  if p_issue_type not in ('correction', 'wrong_location', 'duplicate', 'outdated', 'broken_link', 'misleading') then
    raise exception 'Invalid issue type.';
  end if;
  if char_length(trim(coalesce(p_note, ''))) < 5 or char_length(trim(p_note)) > 1000 then
    raise exception 'Note must be between 5 and 1000 characters.';
  end if;
  if v_url is not null and v_url !~ '^https?://' then
    raise exception 'Reference URL must start with http:// or https://';
  end if;

  insert into public.article_corrections (article_id, area_id, issue_type, note, source_url)
  values (trim(p_article_id), p_area_id, p_issue_type, trim(p_note), v_url)
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.submit_article_correction(text, text, text, text, text) from public;
grant execute on function public.submit_article_correction(text, text, text, text, text) to anon, authenticated;

-- 5) Admin Management RPCs (require public.is_admin())
create or replace function public.admin_upsert_civic_notice(
  p_id uuid default null,
  p_area_id text default null,
  p_category text default 'other',
  p_title text default '',
  p_body text default '',
  p_authority text default '',
  p_official_url text default null,
  p_language text default 'hi',
  p_expires_at timestamptz default null,
  p_status text default 'draft'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;
  if p_expires_at is null or p_expires_at <= now() then
    raise exception 'Expiry time must be in the future.';
  end if;

  if p_id is null then
    insert into public.civic_notices (
      area_id, category, title, body, authority, official_url, language, expires_at, status, created_by
    ) values (
      p_area_id, p_category, trim(p_title), trim(p_body), trim(p_authority),
      nullif(trim(coalesce(p_official_url, '')), ''), p_language, p_expires_at, p_status, auth.uid()
    ) returning id into v_id;
  else
    update public.civic_notices
    set area_id = p_area_id,
        category = p_category,
        title = trim(p_title),
        body = trim(p_body),
        authority = trim(p_authority),
        official_url = nullif(trim(coalesce(p_official_url, '')), ''),
        language = p_language,
        expires_at = p_expires_at,
        status = p_status,
        updated_at = now()
    where id = p_id
    returning id into v_id;
  end if;

  return v_id;
end;
$$;

revoke all on function public.admin_upsert_civic_notice(uuid, text, text, text, text, text, text, text, timestamptz, text) from public;
grant execute on function public.admin_upsert_civic_notice(uuid, text, text, text, text, text, text, text, timestamptz, text) to authenticated;

create or replace function public.admin_list_news_tips(p_limit int default 50)
returns setof public.news_tips
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;
  return query
    select * from public.news_tips
    order by created_at desc
    limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

revoke all on function public.admin_list_news_tips(int) from public;
grant execute on function public.admin_list_news_tips(int) to authenticated;

create or replace function public.admin_list_corrections(p_limit int default 50)
returns setof public.article_corrections
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;
  return query
    select * from public.article_corrections
    order by created_at desc
    limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

revoke all on function public.admin_list_corrections(int) from public;
grant execute on function public.admin_list_corrections(int) to authenticated;
