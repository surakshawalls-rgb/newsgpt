-- Reporter stories and admin review (Phase 1, step 2 of 3).
-- Needs 202612170001_reporter_role.sql first. Safe to run more than once.
--
-- How access is enforced (the browser is only UX):
--   * Reporters get ONE row-level-security policy: read their OWN stories.
--     There is deliberately no insert/update/delete policy for them, so the API refuses
--     any direct write. They can only write through reporter_save_story(), which checks
--     every rule below inside the database.
--   * reporter_save_story() can only ever produce 'draft' or 'pending_review'. It cannot
--     publish, cannot mark a story breaking/featured, and can only touch the caller's own
--     draft or rejected stories.
--   * Only a verified admin (password + MFA, is_admin()) can approve or reject, through
--     admin_review_story(), and every decision is written to audit_logs.

-- 1) New columns. Imported stories keep working: they default to origin 'imported'.
alter table public.news_articles
  add column if not exists author_id uuid references auth.users(id) on delete set null,
  add column if not exists origin text not null default 'imported',
  add column if not exists area text,
  add column if not exists image_path text,
  add column if not exists submitted_at timestamptz,
  add column if not exists reviewed_by uuid references auth.users(id),
  add column if not exists reviewed_at timestamptz,
  add column if not exists rejection_reason text;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'news_origin_check') then
    alter table public.news_articles
      add constraint news_origin_check check (origin in ('imported', 'reporter', 'admin'));
  end if;
end $$;

create index if not exists news_articles_author_idx
  on public.news_articles (author_id, created_at desc) where author_id is not null;
create index if not exists news_articles_review_idx
  on public.news_articles (publication_status, submitted_at desc) where origin = 'reporter';

-- 2) Reporters can READ their own stories (and nothing else). No write policies.
drop policy if exists "reporter read own stories" on public.news_articles;
create policy "reporter read own stories" on public.news_articles
  for select to authenticated
  using (origin = 'reporter' and author_id = auth.uid() and public.is_reporter());

-- 3) Public address of an uploaded story image (bucket: story-images, created in the next migration).
--    If you ever move to another Supabase project, change the address here.
create or replace function public.story_image_url(path text)
returns text
language sql immutable
as $$
  select 'https://yfairppdoxbgkpvspbep.supabase.co/storage/v1/object/public/story-images/' || path;
$$;

-- 4) Create or edit a story. p_id null = new story. p_submit true = send for review.
create or replace function public.reporter_save_story(
  p_id uuid,
  p_headline text,
  p_content text,
  p_category text,
  p_area text,
  p_language text,
  p_image_path text,
  p_submit boolean default false
)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  prof public.reporter_profiles%rowtype;
  v_headline text := btrim(coalesce(p_headline, ''));
  v_content text := btrim(coalesce(p_content, ''));
  v_area text;
  v_image_path text := nullif(btrim(coalesce(p_image_path, '')), '');
  v_status text := case when coalesce(p_submit, false) then 'pending_review' else 'draft' end;
  v_summary text;
  v_id uuid;
begin
  if uid is null or not public.is_reporter() then
    raise exception 'not authorised' using errcode = '42501';
  end if;
  select * into prof from public.reporter_profiles where user_id = uid;

  if char_length(v_headline) not between 5 and 200 then
    raise exception 'invalid headline' using errcode = '22023';
  end if;
  if char_length(v_content) not between 50 and 20000 then
    raise exception 'invalid content' using errcode = '22023';
  end if;
  if coalesce(p_language, '') not in ('hi', 'en') then
    raise exception 'invalid language' using errcode = '22023';
  end if;
  -- Category must be a real, active category. 'breaking' is reserved for admins.
  if not exists (
    select 1 from public.categories c
    where c.slug = coalesce(p_category, '') and c.active and c.slug <> 'breaking'
  ) then
    raise exception 'invalid category' using errcode = '22023';
  end if;
  -- A reporter with an assigned coverage area can only write for that area.
  v_area := coalesce(prof.coverage_area, nullif(btrim(coalesce(p_area, '')), ''));
  if v_area is null or char_length(v_area) > 80 then
    raise exception 'invalid area' using errcode = '22023';
  end if;
  -- An image must sit in the reporter's own folder of the story-images bucket.
  if v_image_path is not null
     and v_image_path !~ ('^' || uid::text || '/[A-Za-z0-9._-]{1,100}\.(jpg|jpeg|png|webp)$') then
    raise exception 'invalid image' using errcode = '22023';
  end if;

  v_summary := left(regexp_replace(v_content, '\s+', ' ', 'g'), 240);

  if p_id is null then
    if (select count(*) from public.news_articles
         where author_id = uid and created_at > now() - interval '24 hours') >= 30 then
      raise exception 'daily limit reached' using errcode = '54000';
    end if;

    insert into public.news_articles (
      headline, slug, summary, content, language, author, author_id, origin,
      publication_status, feed_topic, area, image_path, image_url, submitted_at
    ) values (
      v_headline, 'r-' || replace(gen_random_uuid()::text, '-', ''), v_summary, v_content,
      p_language, prof.display_name, uid, 'reporter',
      v_status, p_category, v_area, v_image_path,
      case when v_image_path is null then null else public.story_image_url(v_image_path) end,
      case when v_status = 'pending_review' then now() end
    )
    returning id into v_id;
  else
    update public.news_articles set
      headline = v_headline,
      summary = v_summary,
      content = v_content,
      language = p_language,
      author = prof.display_name,
      feed_topic = p_category,
      area = v_area,
      image_path = v_image_path,
      image_url = case when v_image_path is null then null else public.story_image_url(v_image_path) end,
      publication_status = v_status,
      submitted_at = case when v_status = 'pending_review' then now() else null end,
      rejection_reason = case when v_status = 'pending_review' then null else rejection_reason end,
      updated_at = now()
    where id = p_id
      and author_id = uid
      and origin = 'reporter'
      and publication_status in ('draft', 'rejected')
    returning id into v_id;

    if v_id is null then
      raise exception 'story not found or locked' using errcode = 'P0002';
    end if;
  end if;

  return jsonb_build_object('id', v_id, 'status', v_status);
end;
$$;

-- 5) Admin decision on a reporter story: 'approve' or 'reject' (reject needs a reason).
create or replace function public.admin_review_story(
  p_id uuid,
  p_decision text,
  p_reason text default null
)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  a public.news_articles%rowtype;
  v_status text;
begin
  if not public.is_admin() then
    raise exception 'not authorised' using errcode = '42501';
  end if;
  if coalesce(p_decision, '') not in ('approve', 'reject') then
    raise exception 'invalid decision' using errcode = '22023';
  end if;

  select * into a from public.news_articles
   where id = p_id and origin = 'reporter' for update;
  if not found or a.publication_status <> 'pending_review' then
    raise exception 'story is not waiting for review' using errcode = 'P0002';
  end if;

  if p_decision = 'reject' and (v_reason is null or char_length(v_reason) not between 3 and 500) then
    raise exception 'a reason of 3 to 500 characters is required' using errcode = '22023';
  end if;

  if p_decision = 'approve' then
    v_status := 'published';
    update public.news_articles set
      publication_status = 'published',
      published_at = now(),
      original_published_at = now(),
      reviewed_by = uid,
      reviewed_at = now(),
      rejection_reason = null,
      updated_at = now()
    where id = p_id;
  else
    v_status := 'rejected';
    update public.news_articles set
      publication_status = 'rejected',
      reviewed_by = uid,
      reviewed_at = now(),
      rejection_reason = v_reason,
      updated_at = now()
    where id = p_id;
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (
    uid,
    case when p_decision = 'approve' then 'story_approved' else 'story_rejected' end,
    'news_articles',
    p_id,
    jsonb_build_object('headline', a.headline, 'author_id', a.author_id, 'reason', v_reason)
  );

  return jsonb_build_object('id', p_id, 'status', v_status);
end;
$$;

revoke all on function public.story_image_url(text) from public, anon;
revoke all on function public.reporter_save_story(uuid, text, text, text, text, text, text, boolean) from public, anon;
revoke all on function public.admin_review_story(uuid, text, text) from public, anon;
grant execute on function public.story_image_url(text) to authenticated;
grant execute on function public.reporter_save_story(uuid, text, text, text, text, text, text, boolean) to authenticated;
grant execute on function public.admin_review_story(uuid, text, text) to authenticated;

notify pgrst, 'reload schema';
