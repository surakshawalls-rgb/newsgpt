insert into public.categories (slug, name_hi, name_en, sort_order) values
  ('international', 'अंतरराष्ट्रीय', 'International', 50),
  ('technology', 'प्रौद्योगिकी', 'Technology', 130),
  ('entertainment', 'मनोरंजन', 'Entertainment', 140),
  ('government-schemes', 'सरकारी योजनाएं', 'Government schemes', 150)
on conflict (slug) do update
set name_hi = excluded.name_hi,
    name_en = excluded.name_en,
    sort_order = excluded.sort_order;

create index if not exists news_article_categories_category_idx
  on public.news_article_categories(category_id, article_id);

create index if not exists news_article_locations_location_idx
  on public.news_article_locations(location_id, article_id);

alter table public.notification_queue
  add column if not exists attempt_count integer not null default 0,
  add column if not exists claimed_at timestamptz,
  add column if not exists processed_at timestamptz,
  add column if not exists last_error text;

create index if not exists notification_queue_due_idx
  on public.notification_queue(status, scheduled_at)
  where type = 'feed_update';
