create extension if not exists pgcrypto;

create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.user_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  preferred_language text not null default 'hi',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_roles (
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('super_admin','admin','editor','reporter','reader')),
  primary key (user_id, role)
);

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name_hi text not null,
  name_en text,
  sort_order integer not null default 0,
  active boolean not null default true
);

create table if not exists public.locations (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.locations(id),
  name_hi text not null,
  name_en text,
  level text not null,
  active boolean not null default true,
  unique (name_hi, level, parent_id)
);

create table if not exists public.news_sources (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  website_url text,
  allowed boolean not null default false
);

create table if not exists public.news_providers (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  enabled boolean not null default false,
  config jsonb not null default '{}'::jsonb,
  priority integer not null default 0
);

create table if not exists public.news_articles (
  id uuid primary key default gen_random_uuid(),
  headline text not null,
  slug text unique not null,
  summary text,
  content text,
  language text not null default 'hi',
  canonical_url text,
  original_source_url text,
  source_id uuid references public.news_sources(id),
  external_provider_id text,
  original_published_at timestamptz,
  published_at timestamptz,
  author text,
  verification_status text not null default 'pending',
  publication_status text not null default 'draft',
  is_breaking boolean not null default false,
  is_featured boolean not null default false,
  content_hash text,
  image_url text,
  video_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint news_publication_status check (publication_status in ('draft','pending_review','published','archived','rejected'))
);

create table if not exists public.news_article_categories (
  article_id uuid references public.news_articles(id) on delete cascade,
  category_id uuid references public.categories(id) on delete cascade,
  primary key (article_id, category_id)
);

create table if not exists public.news_article_locations (
  article_id uuid references public.news_articles(id) on delete cascade,
  location_id uuid references public.locations(id) on delete cascade,
  primary key (article_id, location_id)
);

create table if not exists public.news_ingestion_logs (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid references public.news_providers(id),
  status text not null,
  fetched_count integer not null default 0,
  inserted_count integer not null default 0,
  error_message text,
  created_at timestamptz not null default now()
);

create table if not exists public.user_bookmarks (
  user_id uuid references auth.users(id) on delete cascade,
  article_id uuid references public.news_articles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, article_id)
);

create table if not exists public.user_read_history (
  user_id uuid references auth.users(id) on delete cascade,
  article_id uuid references public.news_articles(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (user_id, article_id)
);

create table if not exists public.user_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  platform text not null,
  push_token text unique not null,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  breaking_news boolean not null default false,
  daily_briefing boolean not null default true,
  randomized_updates boolean not null default true,
  quiet_hours_start time,
  quiet_hours_end time
);

create table if not exists public.notification_queue (
  id uuid primary key default gen_random_uuid(),
  article_id uuid references public.news_articles(id),
  type text not null,
  scheduled_at timestamptz not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'scheduled',
  created_at timestamptz not null default now()
);

create table if not exists public.notification_logs (
  id uuid primary key default gen_random_uuid(),
  queue_id uuid references public.notification_queue(id),
  device_id uuid references public.user_devices(id),
  status text not null,
  provider_response jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.notification_inbox (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  article_id uuid references public.news_articles(id),
  title text not null,
  body text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.analytics_events (
  id uuid primary key default gen_random_uuid(),
  event_name text not null,
  article_id uuid references public.news_articles(id),
  user_id uuid references auth.users(id),
  properties jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id),
  action text not null,
  entity_type text,
  entity_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.user_reports (
  id uuid primary key default gen_random_uuid(),
  article_id uuid references public.news_articles(id),
  reporter_id uuid references auth.users(id),
  reason text not null,
  details text,
  status text not null default 'open',
  created_at timestamptz not null default now()
);

create index if not exists idx_news_articles_published_at on public.news_articles(published_at desc);
create index if not exists idx_news_articles_status on public.news_articles(publication_status, published_at desc);
create index if not exists idx_news_articles_slug on public.news_articles(slug);
create index if not exists idx_news_articles_canonical on public.news_articles(canonical_url);
create index if not exists idx_news_articles_external on public.news_articles(external_provider_id);
create index if not exists idx_news_articles_search on public.news_articles using gin (to_tsvector('simple', coalesce(headline,'') || ' ' || coalesce(summary,'')));

alter table public.app_settings enable row level security;
alter table public.user_profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.categories enable row level security;
alter table public.locations enable row level security;
alter table public.news_sources enable row level security;
alter table public.news_providers enable row level security;
alter table public.news_articles enable row level security;
alter table public.news_article_categories enable row level security;
alter table public.news_article_locations enable row level security;
alter table public.news_ingestion_logs enable row level security;
alter table public.user_bookmarks enable row level security;
alter table public.user_read_history enable row level security;
alter table public.user_devices enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.notification_queue enable row level security;
alter table public.notification_logs enable row level security;
alter table public.notification_inbox enable row level security;
alter table public.analytics_events enable row level security;
alter table public.audit_logs enable row level security;
alter table public.user_reports enable row level security;

create policy "public published news" on public.news_articles for select using (publication_status='published');
create policy "public categories" on public.categories for select using (active=true);
create policy "public locations" on public.locations for select using (active=true);
create policy "own profile" on public.user_profiles for all using (auth.uid()=id) with check (auth.uid()=id);
create policy "own bookmarks" on public.user_bookmarks for all using (auth.uid()=user_id) with check (auth.uid()=user_id);
create policy "own history" on public.user_read_history for all using (auth.uid()=user_id) with check (auth.uid()=user_id);
create policy "own devices" on public.user_devices for all using (auth.uid()=user_id) with check (auth.uid()=user_id);
create policy "own notification preferences" on public.notification_preferences for all using (auth.uid()=user_id) with check (auth.uid()=user_id);
create policy "own notification inbox" on public.notification_inbox for all using (auth.uid()=user_id) with check (auth.uid()=user_id);

insert into public.categories (slug,name_hi,name_en,sort_order) values
('local-news','स्थानीय समाचार','Local News',10),
('breaking','ब्रेकिंग न्यूज़','Breaking News',20),
('uttar-pradesh','उत्तर प्रदेश','Uttar Pradesh',30),
('national','राष्ट्रीय','National',40),
('international','अंतरराष्ट्रीय','International',50),
('politics','राजनीति','Politics',60),
('education','शिक्षा','Education',70),
('jobs','रोजगार','Jobs',80),
('business','व्यापार','Business',90),
('agriculture','कृषि','Agriculture',100),
('health','स्वास्थ्य','Health',110),
('sports','खेल','Sports',120)
on conflict (slug) do update set name_hi=excluded.name_hi, name_en=excluded.name_en, sort_order=excluded.sort_order;
