-- Phase 2: Source Registry, Rights Tracking, Ingestion Runs & Story Clustering.
-- Additive and idempotent. Does NOT alter or delete existing news_articles rows.
-- Review before applying to production.

create table if not exists public.news_sources (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 120),
  website_url text,
  allowed boolean not null default false
);

-- Additive columns so existing remote public.news_sources (id, name, website_url, allowed) is preserved intact.
alter table public.news_sources
  add column if not exists feed_url text,
  add column if not exists source_type text not null default 'rss',
  add column if not exists language text not null default 'hi',
  add column if not exists allowed_areas text[] not null default '{}',
  add column if not exists trust_state text not null default 'pending_review',
  add column if not exists excerpt_allowed boolean not null default true,
  add column if not exists image_allowed boolean not null default false,
  add column if not exists auto_publish boolean not null default false,
  add column if not exists enabled boolean not null default false,
  add column if not exists poll_interval_minutes int not null default 30,
  add column if not exists license_note text,
  add column if not exists etag text,
  add column if not exists last_modified text,
  add column if not exists last_success_at timestamptz,
  add column if not exists next_fetch_at timestamptz,
  add column if not exists error_count int not null default 0,
  add column if not exists last_error text,
  add column if not exists updated_by uuid references auth.users(id),
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

create unique index if not exists news_sources_feed_url_uidx
  on public.news_sources (feed_url)
  where feed_url is not null;

create index if not exists news_sources_poll_idx
  on public.news_sources (enabled, next_fetch_at asc nulls first);

create table if not exists public.news_ingestion_runs (
  id uuid primary key default gen_random_uuid(),
  source_id uuid references public.news_sources(id) on delete cascade,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null check (status in ('running', 'ok', 'partial', 'rate_limited', 'error')),
  fetched_count int not null default 0,
  accepted_count int not null default 0,
  duplicate_count int not null default 0,
  geo_rejected_count int not null default 0,
  sanitized_error text
);

create index if not exists news_ingestion_runs_recent_idx
  on public.news_ingestion_runs (started_at desc);

create table if not exists public.story_clusters (
  id uuid primary key default gen_random_uuid(),
  canonical_title text not null,
  area_id text references public.geo_areas(id),
  language text not null check (language in ('hi', 'en')),
  source_count int not null default 1,
  latest_published_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists public.cluster_members (
  cluster_id uuid not null references public.story_clusters(id) on delete cascade,
  article_id uuid not null references public.news_articles(id) on delete cascade,
  confidence numeric(4, 3) not null default 0.500 check (confidence >= 0 and confidence <= 1),
  evidence_text text,
  primary key (cluster_id, article_id)
);

alter table public.news_sources enable row level security;
alter table public.news_ingestion_runs enable row level security;
alter table public.story_clusters enable row level security;
alter table public.cluster_members enable row level security;

revoke all on public.news_sources from anon, authenticated;
revoke all on public.news_ingestion_runs from anon, authenticated;

drop policy if exists "public read story clusters" on public.story_clusters;
create policy "public read story clusters" on public.story_clusters
  for select to anon, authenticated using (true);

drop policy if exists "public read cluster members" on public.cluster_members;
create policy "public read cluster members" on public.cluster_members
  for select to anon, authenticated using (true);

-- Admin RPCs (verified password + MFA via is_admin())
create or replace function public.admin_list_news_sources()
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

  select coalesce(jsonb_agg(row_to_json(s) order by s.enabled desc, s.name asc), '[]'::jsonb)
    into result
    from (
      select id, name, feed_url, source_type, language, allowed_areas, trust_state,
             excerpt_allowed, image_allowed, auto_publish, enabled, poll_interval_minutes,
             license_note, last_success_at, error_count, last_error, updated_at
        from public.news_sources
    ) s;

  return result;
end;
$$;

create or replace function public.admin_upsert_news_source(
  p_id uuid,
  p_name text,
  p_feed_url text,
  p_source_type text,
  p_language text,
  p_allowed_areas text[],
  p_trust_state text,
  p_excerpt_allowed boolean,
  p_image_allowed boolean,
  p_auto_publish boolean,
  p_enabled boolean,
  p_poll_interval_minutes int,
  p_license_note text default null
)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_url text := btrim(coalesce(p_feed_url, ''));
  v_auto boolean := coalesce(p_auto_publish, false);
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'not authorised' using errcode = '42501';
  end if;
  if char_length(v_name) not between 2 and 120 then
    raise exception 'invalid source name' using errcode = '22023';
  end if;
  if v_url !~ '^https?://' then
    raise exception 'invalid feed url' using errcode = '22023';
  end if;
  -- Never allow auto-publishing from unverified/restricted sources!
  if v_auto and coalesce(p_trust_state, 'pending_review') not in ('verified', 'approved') then
    raise exception 'auto_publish requires verified or approved trust state' using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.news_sources (
      name, website_url, allowed, feed_url, source_type, language, allowed_areas, trust_state,
      excerpt_allowed, image_allowed, auto_publish, enabled, poll_interval_minutes,
      license_note, updated_by, updated_at
    ) values (
      v_name, v_url, coalesce(p_enabled, false), v_url, p_source_type, p_language, coalesce(p_allowed_areas, '{}'), p_trust_state,
      coalesce(p_excerpt_allowed, true), coalesce(p_image_allowed, false), v_auto,
      coalesce(p_enabled, false), least(greatest(coalesce(p_poll_interval_minutes, 30), 15), 1440),
      nullif(btrim(coalesce(p_license_note, '')), ''), uid, now()
    ) returning id into v_id;
  else
    update public.news_sources set
      name = v_name,
      website_url = v_url,
      allowed = coalesce(p_enabled, false),
      feed_url = v_url,
      source_type = p_source_type,
      language = p_language,
      allowed_areas = coalesce(p_allowed_areas, '{}'),
      trust_state = p_trust_state,
      excerpt_allowed = coalesce(p_excerpt_allowed, true),
      image_allowed = coalesce(p_image_allowed, false),
      auto_publish = v_auto,
      enabled = coalesce(p_enabled, false),
      poll_interval_minutes = least(greatest(coalesce(p_poll_interval_minutes, 30), 15), 1440),
      license_note = nullif(btrim(coalesce(p_license_note, '')), ''),
      updated_by = uid,
      updated_at = now()
    where id = p_id
    returning id into v_id;
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (uid, 'news_source_saved', 'news_sources', v_id, jsonb_build_object('name', v_name, 'enabled', coalesce(p_enabled, false), 'trust_state', p_trust_state));

  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

create or replace function public.admin_toggle_news_source(p_id uuid, p_enabled boolean)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
begin
  if not public.is_admin() then
    raise exception 'not authorised' using errcode = '42501';
  end if;
  update public.news_sources set enabled = coalesce(p_enabled, false), allowed = coalesce(p_enabled, false), updated_by = uid, updated_at = now() where id = p_id;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (uid, 'news_source_toggled', 'news_sources', p_id, jsonb_build_object('enabled', coalesce(p_enabled, false)));
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.admin_recent_ingestion_runs(p_limit int default 30)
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
        'id', r.id,
        'source_name', coalesce(s.name, 'Unknown'),
        'started_at', r.started_at,
        'finished_at', r.finished_at,
        'status', r.status,
        'fetched_count', r.fetched_count,
        'accepted_count', r.accepted_count,
        'duplicate_count', r.duplicate_count,
        'geo_rejected_count', r.geo_rejected_count,
        'sanitized_error', r.sanitized_error
      ) as item
      from public.news_ingestion_runs r
      left join public.news_sources s on s.id = r.source_id
      order by r.started_at desc
      limit least(greatest(coalesce(p_limit, 30), 1), 100)
    ) t;
  return result;
end;
$$;

revoke all on function public.admin_list_news_sources() from public, anon;
revoke all on function public.admin_upsert_news_source(uuid, text, text, text, text, text[], text, boolean, boolean, boolean, boolean, int, text) from public, anon;
revoke all on function public.admin_toggle_news_source(uuid, boolean) from public, anon;
revoke all on function public.admin_recent_ingestion_runs(int) from public, anon;

grant execute on function public.admin_list_news_sources() to authenticated;
grant execute on function public.admin_upsert_news_source(uuid, text, text, text, text, text[], text, boolean, boolean, boolean, boolean, int, text) to authenticated;
grant execute on function public.admin_toggle_news_source(uuid, boolean) to authenticated;
grant execute on function public.admin_recent_ingestion_runs(int) to authenticated;

notify pgrst, 'reload schema';
