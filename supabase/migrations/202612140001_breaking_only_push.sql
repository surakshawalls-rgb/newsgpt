-- Lets the Edge Functions write and the app read.
grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
grant select on public.news_articles to anon, authenticated;

-- Marks imported headlines that announce themselves as breaking news.
create or replace function public.mark_breaking_headline() returns trigger language plpgsql as $$
begin
  -- The publisher name after the last " - " is not part of the headline.
  if regexp_replace(new.headline, ' - [^-]+$', '') ~* '(^\s*breaking\M|\mbreaking news\M|ब्रेकिंग)' then
    new.is_breaking := true;
  end if;
  return new;
end; $$;
drop trigger if exists mark_breaking_headline on public.news_articles;
create trigger mark_breaking_headline before insert on public.news_articles
  for each row execute function public.mark_breaking_headline();

-- Only breaking news is queued, including stories marked as breaking by hand.
create or replace function public.queue_feed_update() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.publication_status='published' and new.is_breaking
     and new.original_published_at > now()-interval '6 hours' then
    insert into public.notification_queue(article_id,type,scheduled_at,payload)
    values(new.id,'feed_update',now(),jsonb_build_object('language',new.language,'title',new.headline))
    on conflict do nothing;
  end if;
  return new;
end; $$;
drop trigger if exists queue_feed_update on public.news_articles;
create trigger queue_feed_update after insert or update of publication_status, is_breaking on public.news_articles
  for each row execute function public.queue_feed_update();

-- Drop the waiting notifications for ordinary stories.
update public.notification_queue q
set status='skipped', processed_at=now(), last_error='Not breaking news.'
from public.news_articles a
where q.article_id=a.id and q.type='feed_update' and q.status='scheduled' and not a.is_breaking;