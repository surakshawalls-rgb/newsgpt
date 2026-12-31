-- Admin direct publish RPC for NewsGPT AI News Studio.
-- Allows a verified admin (password + MFA aal2, is_admin()) to publish or save drafts
-- directly in any format (manual, newspaper OCR, image AI, screenshot AI, YouTube transcript).
-- Writes every published story to audit_logs.

create or replace function public.admin_publish_story(
  p_headline text,
  p_content text,
  p_category text,
  p_area text,
  p_language text,
  p_image_path text default null,
  p_source_url text default null,
  p_is_breaking boolean default false,
  p_publish boolean default true
)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  v_headline text := btrim(coalesce(p_headline, ''));
  v_content text := btrim(coalesce(p_content, ''));
  v_area text := coalesce(nullif(btrim(coalesce(p_area, '')), ''), 'भदोही');
  v_image_path text := nullif(btrim(coalesce(p_image_path, '')), '');
  v_source_url text := nullif(btrim(coalesce(p_source_url, '')), '');
  v_status text := case when coalesce(p_publish, true) then 'published' else 'draft' end;
  v_summary text;
  v_id uuid;
begin
  if uid is null or not public.is_admin() then
    raise exception 'not authorised' using errcode = '42501';
  end if;
  if char_length(v_headline) not between 5 and 200 then
    raise exception 'invalid headline' using errcode = '22023';
  end if;
  if char_length(v_content) not between 50 and 20000 then
    raise exception 'invalid content' using errcode = '22023';
  end if;
  if coalesce(p_language, '') not in ('hi', 'en') then
    raise exception 'invalid language' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.categories c
    where c.slug = coalesce(p_category, '') and c.active
  ) then
    raise exception 'invalid category' using errcode = '22023';
  end if;
  if v_source_url is not null and v_source_url !~ '^https?://' then
    raise exception 'invalid source url' using errcode = '22023';
  end if;

  v_summary := left(regexp_replace(v_content, '\s+', ' ', 'g'), 240);

  insert into public.news_articles (
    headline, slug, summary, content, language, author, author_id, origin,
    publication_status, feed_topic, area, image_path, image_url,
    original_source_url, is_breaking,
    published_at, original_published_at, reviewed_by, reviewed_at
  ) values (
    v_headline,
    'a-' || replace(gen_random_uuid()::text, '-', ''),
    v_summary,
    v_content,
    p_language,
    'NewsGPT Desk',
    uid,
    'admin',
    v_status,
    p_category,
    v_area,
    v_image_path,
    case when v_image_path is null then null else public.story_image_url(v_image_path) end,
    coalesce(v_source_url, 'https://newsgpt.local/news'),
    coalesce(p_is_breaking, false),
    case when v_status = 'published' then now() end,
    case when v_status = 'published' then now() end,
    uid,
    now()
  )
  returning id into v_id;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (
    uid,
    case when v_status = 'published' then 'admin_story_published' else 'admin_story_drafted' end,
    'news_articles',
    v_id,
    jsonb_build_object('headline', v_headline, 'is_breaking', coalesce(p_is_breaking, false))
  );

  return jsonb_build_object('id', v_id, 'status', v_status);
end;
$$;

revoke all on function public.admin_publish_story(text, text, text, text, text, text, text, boolean, boolean) from public, anon;
grant execute on function public.admin_publish_story(text, text, text, text, text, text, text, boolean, boolean) to authenticated;

notify pgrst, 'reload schema';
