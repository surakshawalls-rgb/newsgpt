-- Canonical Indian Geo Area Registry & Evidence-Based Local Feed (Phase 1).
-- Additive and idempotent. Does NOT alter or delete existing news_articles rows.
-- Review before applying to production.

create table if not exists public.geo_areas (
  id text primary key,
  kind text not null check (kind in ('country', 'state', 'district', 'city', 'locality')),
  parent_id text references public.geo_areas(id),
  state_id text references public.geo_areas(id),
  district_id text references public.geo_areas(id),
  name_hi text not null,
  name_en text not null,
  stable_external_code text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.geo_area_aliases (
  area_id text not null references public.geo_areas(id) on delete cascade,
  normalized_alias text not null,
  language text not null check (language in ('hi', 'en', 'any')),
  priority int not null default 10,
  primary key (area_id, normalized_alias, language)
);

create index if not exists geo_area_aliases_lookup_idx
  on public.geo_area_aliases (normalized_alias);

create table if not exists public.article_areas (
  article_id uuid not null references public.news_articles(id) on delete cascade,
  area_id text not null references public.geo_areas(id) on delete cascade,
  role text not null default 'event_location' check (role in ('event_location', 'coverage_area')),
  confidence numeric(4, 3) not null default 0.500 check (confidence >= 0 and confidence <= 1),
  evidence_type text not null check (evidence_type in ('editorial', 'metadata', 'alias_match', 'unverified')),
  evidence_text text,
  created_at timestamptz not null default now(),
  primary key (article_id, area_id, role)
);

create index if not exists article_areas_area_idx
  on public.article_areas (area_id, role, confidence desc);

-- Index supporting deterministic keyset local/topic feeds
create index if not exists news_articles_feed_keyset_idx
  on public.news_articles (language, publication_status, published_at desc, id desc);

alter table public.geo_areas enable row level security;
alter table public.geo_area_aliases enable row level security;
alter table public.article_areas enable row level security;

drop policy if exists "public read geo areas" on public.geo_areas;
create policy "public read geo areas" on public.geo_areas
  for select to anon, authenticated using (active = true);

drop policy if exists "public read geo aliases" on public.geo_area_aliases;
create policy "public read geo aliases" on public.geo_area_aliases
  for select to anon, authenticated using (true);

drop policy if exists "public read article areas" on public.article_areas;
create policy "public read article areas" on public.article_areas
  for select to anon, authenticated using (true);

-- Seed core hierarchy (India -> UP + key metros + Bhadohi/Gyanpur verified parent/child)
insert into public.geo_areas (id, kind, parent_id, state_id, district_id, name_hi, name_en) values
  ('in', 'country', null, null, null, 'भारत', 'India'),
  ('in-up', 'state', 'in', 'in-up', null, 'उत्तर प्रदेश', 'Uttar Pradesh'),
  ('in-mh', 'state', 'in', 'in-mh', null, 'महाराष्ट्र', 'Maharashtra'),
  ('in-dl', 'state', 'in', 'in-dl', null, 'दिल्ली', 'Delhi'),
  ('in-tn', 'state', 'in', 'in-tn', null, 'तमिलनाडु', 'Tamil Nadu'),
  ('in-up-bhadohi', 'district', 'in-up', 'in-up', 'in-up-bhadohi', 'भदोही', 'Bhadohi'),
  ('in-up-bhadohi-gyanpur', 'locality', 'in-up-bhadohi', 'in-up', 'in-up-bhadohi', 'ज्ञानपुर', 'Gyanpur'),
  ('in-up-varanasi', 'district', 'in-up', 'in-up', 'in-up-varanasi', 'वाराणसी', 'Varanasi'),
  ('in-up-prayagraj', 'district', 'in-up', 'in-up', 'in-up-prayagraj', 'प्रयागराज', 'Prayagraj'),
  ('in-up-mirzapur', 'district', 'in-up', 'in-up', 'in-up-mirzapur', 'मिर्ज़ापुर', 'Mirzapur'),
  ('in-up-jaunpur', 'district', 'in-up', 'in-up', 'in-up-jaunpur', 'जौनपुर', 'Jaunpur'),
  ('in-up-lucknow', 'district', 'in-up', 'in-up', 'in-up-lucknow', 'लखनऊ', 'Lucknow'),
  ('in-mh-mumbai', 'district', 'in-mh', 'in-mh', 'in-mh-mumbai', 'मुंबई', 'Mumbai'),
  ('in-dl-delhi', 'district', 'in-dl', 'in-dl', 'in-dl-delhi', 'नई दिल्ली', 'New Delhi'),
  ('in-tn-chennai', 'district', 'in-tn', 'in-tn', 'in-tn-chennai', 'चेन्नई', 'Chennai')
on conflict (id) do nothing;

insert into public.geo_area_aliases (area_id, normalized_alias, language, priority) values
  ('in-up-bhadohi', 'bhadohi', 'en', 1),
  ('in-up-bhadohi', 'भदोही', 'hi', 1),
  ('in-up-bhadohi', 'sant ravidas nagar', 'en', 2),
  ('in-up-bhadohi', 'संत रविदास नगर', 'hi', 2),
  ('in-up-bhadohi-gyanpur', 'gyanpur', 'en', 1),
  ('in-up-bhadohi-gyanpur', 'ज्ञानपुर', 'hi', 1),
  ('in-up-varanasi', 'varanasi', 'en', 1),
  ('in-up-varanasi', 'वाराणसी', 'hi', 1),
  ('in-up-varanasi', 'banaras', 'en', 2),
  ('in-up-varanasi', 'बनारस', 'hi', 2),
  ('in-up-prayagraj', 'prayagraj', 'en', 1),
  ('in-up-prayagraj', 'प्रयागराज', 'hi', 1),
  ('in-up-prayagraj', 'allahabad', 'en', 2),
  ('in-up-lucknow', 'lucknow', 'en', 1),
  ('in-up-lucknow', 'लखनऊ', 'hi', 1),
  ('in-mh-mumbai', 'mumbai', 'en', 1),
  ('in-mh-mumbai', 'मुंबई', 'hi', 1),
  ('in-tn-chennai', 'chennai', 'en', 1),
  ('in-tn-chennai', 'चेन्नई', 'hi', 1)
on conflict do nothing;

notify pgrst, 'reload schema';
