-- Phase B: view counts, review alerts, reporter profile. Safe to run twice.

-- 1) One view per device per story per day. Only a hash is stored. No client policies.
create table if not exists public.story_views (
  article_id uuid not null references public.news_articles(id) on delete cascade,
  day date not null,
  device_hash text not null,
  primary key (article_id, day, device_hash)
);
alter table public.story_views enable row level security;

create or replace function public.record_story_view(p_article_id uuid, p_device uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_day date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if p_device is null or not exists (select 1 from public.news_articles
      where id = p_article_id and origin = 'reporter' and publication_status = 'published') then
    return;
  end if;
  -- Flood limit per story per day.
  if (select count(*) from public.story_views where article_id = p_article_id and day = v_day) >= 10000 then
    return;
  end if;
  insert into public.story_views
  values (p_article_id, v_day, md5(p_device::text || p_article_id::text || v_day::text))
  on conflict do nothing;
end $$;

-- 2) Alerts, created by a trigger when a pending story is approved or rejected.
create table if not exists public.reporter_alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  article_id uuid references public.news_articles(id) on delete cascade,
  kind text not null check (kind in ('approved', 'rejected')),
  headline text not null,
  reason text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.reporter_alerts enable row level security;

create or replace function public.notify_reporter_review()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.origin = 'reporter' and new.author_id is not null
     and old.publication_status = 'pending_review'
     and new.publication_status in ('published', 'rejected') then
    insert into public.reporter_alerts (user_id, article_id, kind, headline, reason)
    values (new.author_id, new.id,
      case when new.publication_status = 'published' then 'approved' else 'rejected' end,
      new.headline, new.rejection_reason);
  end if;
  return new;
end $$;
drop trigger if exists on_story_review on public.news_articles;
create trigger on_story_review after update of publication_status on public.news_articles
  for each row execute function public.notify_reporter_review();

-- 3) Reporter-only reads and writes, always limited to the caller.
create or replace function public.reporter_dashboard()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_reporter() then raise exception 'not authorised' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', a.id, 'headline', a.headline, 'status', a.publication_status,
      'views', (select count(*) from public.story_views v where v.article_id = a.id))
      order by a.created_at desc)
    from public.news_articles a where a.origin = 'reporter' and a.author_id = auth.uid()), '[]'::jsonb);
end $$;

create or replace function public.reporter_list_alerts()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_reporter() then raise exception 'not authorised' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from
    (select id, kind, headline, reason, read_at, created_at from public.reporter_alerts
      where user_id = auth.uid() order by created_at desc limit 50) x), '[]'::jsonb);
end $$;

create or replace function public.reporter_mark_alerts_read(p_ids uuid[])
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_reporter() then raise exception 'not authorised' using errcode = '42501'; end if;
  update public.reporter_alerts set read_at = now()
   where user_id = auth.uid() and id = any(p_ids) and read_at is null;
end $$;

-- Coverage area is deliberately not editable here: only an admin sets it.
create or replace function public.reporter_update_profile(p_name text, p_language text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_reporter() then raise exception 'not authorised' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 80 or p_language not in ('hi', 'en') then
    raise exception 'invalid profile' using errcode = '22023';
  end if;
  update public.reporter_profiles set display_name = btrim(p_name),
    preferred_language = p_language, updated_at = now() where user_id = auth.uid();
end $$;

revoke all on function public.record_story_view(uuid, uuid) from public;
grant execute on function public.record_story_view(uuid, uuid) to anon, authenticated;
revoke all on function public.notify_reporter_review() from public, anon, authenticated;
revoke all on function public.reporter_dashboard(), public.reporter_list_alerts(),
  public.reporter_mark_alerts_read(uuid[]), public.reporter_update_profile(text, text) from public, anon;
grant execute on function public.reporter_dashboard(), public.reporter_list_alerts(),
  public.reporter_mark_alerts_read(uuid[]), public.reporter_update_profile(text, text) to authenticated;
notify pgrst, 'reload schema';
