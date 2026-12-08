-- Preserve existing editorial workflow; imported headlines are explicitly unverified.
alter table public.news_articles add column if not exists feed_topic text not null default 'local-news';
alter table public.news_articles add column if not exists feed_source text;
create index if not exists news_feed_lookup on public.news_articles(language,feed_topic,published_at desc) where publication_status='published';
create unique index if not exists news_import_slug_unique on public.news_articles(slug);
create unique index if not exists news_update_queue_unique on public.notification_queue(article_id,type) where type='feed_update';
create or replace function public.queue_feed_update() returns trigger language plpgsql security definer set search_path=public as $$
begin
 if new.publication_status='published' and new.original_published_at > now()-interval '6 hours' then
 insert into public.notification_queue(article_id,type,scheduled_at,payload) values(new.id,'feed_update',now(),jsonb_build_object('language',new.language,'title',new.headline)) on conflict do nothing;
 end if; return new;
end; $$;
drop trigger if exists queue_feed_update on public.news_articles;
create trigger queue_feed_update after insert or update of publication_status on public.news_articles for each row execute function public.queue_feed_update();
