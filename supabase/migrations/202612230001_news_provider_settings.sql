-- Phase C: provider and topic settings. Safe to run twice.

-- 1) The two providers. The first run sets today's behaviour: both on, Google first.
insert into public.news_providers (slug, name) values
  ('google-news-rss', 'Google News RSS'), ('gdelt', 'GDELT')
on conflict (slug) do nothing;
update public.news_providers set enabled = true,
  priority = case slug when 'gdelt' then 2 else 1 end,
  config = config || '{"managed": true}'
where slug in ('google-news-rss', 'gdelt') and not config ? 'managed';

-- 2) Topics. interval 0 = collect on every call (today's behaviour). No client policies.
create table if not exists public.news_topics (
  topic text primary key,
  enabled boolean not null default true,
  interval_minutes integer not null default 0 check (interval_minutes between 0 and 1440),
  last_hi timestamptz,
  last_en timestamptz
);
alter table public.news_topics enable row level security;
insert into public.news_topics (topic) values ('local-news'), ('uttar-pradesh'), ('national'), ('international'), ('politics'), ('education'), ('jobs'), ('business'), ('agriculture'), ('health'), ('sports'), ('technology'), ('entertainment'), ('government-schemes')
on conflict do nothing;

-- 3) Public, harmless settings for the news API: only which providers are on, in order.
create or replace function public.news_settings()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(slug order by priority), '[]'::jsonb)
  from public.news_providers where enabled and slug in ('google-news-rss', 'gdelt')
$$;

-- 4) Admin only (password + MFA).
create or replace function public.admin_news_overview()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not authorised' using errcode = '42501'; end if;
  return jsonb_build_object(
    'providers', (select jsonb_agg(jsonb_build_object('slug', p.slug, 'name', p.name, 'enabled', p.enabled,
        'last', (select to_jsonb(l) from (select status, fetched_count, inserted_count, created_at
                  from public.news_ingestion_logs where provider_id = p.id
                  order by created_at desc limit 1) l),
        'error', (select error_message from public.news_ingestion_logs
                  where provider_id = p.id and error_message is not null order by created_at desc limit 1))
        order by p.priority)
      from public.news_providers p where p.slug in ('google-news-rss', 'gdelt')),
    'topics', (select jsonb_agg(jsonb_build_object('topic', topic, 'enabled', enabled,
        'interval_minutes', interval_minutes) order by topic) from public.news_topics));
end $$;

-- p_action: 'on', 'off' or 'first'. No providers can be added.
create or replace function public.admin_set_provider(p_slug text, p_action text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not authorised' using errcode = '42501'; end if;
  if p_slug not in ('google-news-rss', 'gdelt') or p_action not in ('on', 'off', 'first') then
    raise exception 'not allowed';
  end if;
  perform 1 from public.news_providers for update;
  if p_action = 'first' then
    update public.news_providers set priority = case when slug = p_slug then 1 else 2 end
     where slug in ('google-news-rss', 'gdelt');
  else
    update public.news_providers set enabled = (p_action = 'on') where slug = p_slug;
    if not exists (select 1 from public.news_providers where enabled and slug in ('google-news-rss', 'gdelt')) then
      raise exception 'one provider must stay on';
    end if;
  end if;
  insert into public.audit_logs (actor_id, action, entity_type, details)
  values (auth.uid(), 'provider_' || p_action, 'news_providers', jsonb_build_object('slug', p_slug));
end $$;

create or replace function public.admin_set_topic(p_topic text, p_enabled boolean, p_interval integer)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not authorised' using errcode = '42501'; end if;
  update public.news_topics set enabled = p_enabled, interval_minutes = p_interval where topic = p_topic;
  if not found then raise exception 'unknown topic'; end if;
  insert into public.audit_logs (actor_id, action, entity_type, details)
  values (auth.uid(), 'topic_changed', 'news_topics',
    jsonb_build_object('topic', p_topic, 'enabled', p_enabled, 'interval_minutes', p_interval));
end $$;

revoke all on function public.news_settings() from public;
grant execute on function public.news_settings() to anon, authenticated, service_role;
revoke all on function public.admin_news_overview(), public.admin_set_provider(text, text),
  public.admin_set_topic(text, boolean, integer) from public, anon;
grant execute on function public.admin_news_overview(), public.admin_set_provider(text, text),
  public.admin_set_topic(text, boolean, integer) to authenticated;
notify pgrst, 'reload schema';
