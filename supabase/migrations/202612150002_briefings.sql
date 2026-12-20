create extension if not exists pg_trgm with schema extensions;
create unique index if not exists news_briefing_queue_unique on public.notification_queue(article_id) where type='briefing';

-- Queues one story per language. The morning one prefers local news; otherwise the
-- story reported by the most publishers wins.
create or replace function public.queue_briefing(period text) returns void
language plpgsql security definer set search_path=public, extensions as $$
declare lang text;
begin
  foreach lang in array array['hi','en'] loop
    with recent as (
      select id, headline, feed_topic, feed_source, original_published_at,
             regexp_replace(headline, ' - [^-]+$', '') as title
      from news_articles
      where publication_status='published' and language=lang
        and original_published_at between now() - interval '12 hours' and now()
      order by original_published_at desc limit 600
    ), pick as (
      select r.id, r.headline from recent r
      where not exists (select 1 from notification_queue q where q.article_id=r.id)
      order by (period='morning' and r.feed_topic='local-news') desc,
        (select count(distinct o.feed_source) from recent o
          where o.id<>r.id and similarity(o.title, r.title) > 0.35) desc,
        r.original_published_at desc
      limit 1
    )
    insert into notification_queue(article_id,type,scheduled_at,payload)
    select id, 'briefing', now(), jsonb_build_object('language', lang, 'title', headline, 'heading',
      case when lang='hi' then case when period='morning' then 'सुबह की खबर' else 'शाम की खबर' end
           else case when period='morning' then 'Morning briefing' else 'Evening briefing' end end)
    from pick on conflict do nothing;
  end loop;
end; $$;
revoke execute on function public.queue_briefing(text) from public, anon, authenticated;

-- 02:00 and 13:30 UTC are 7:30 am and 7:00 pm in India.
do $$ begin
  if exists (select 1 from pg_extension where extname='pg_cron') then
    perform cron.schedule('newsgpt-morning', '0 2 * * *', 'select public.queue_briefing(''morning'')');
    perform cron.schedule('newsgpt-evening', '30 13 * * *', 'select public.queue_briefing(''evening'')');
  end if;
end $$;