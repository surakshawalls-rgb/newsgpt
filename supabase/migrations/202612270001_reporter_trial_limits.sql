-- Phase 4: trial period and protection.
-- Safe to run twice. It adds a trial limit for new reporters, a way for an admin to lift it, and
-- limits on repeated applications. Nothing existing is removed; the two functions below are the
-- same as before plus the new checks (they are marked "Phase 4").

-- 1) Trial columns.
alter table public.reporter_profiles add column if not exists trial_lifted boolean not null default false;
alter table public.reporter_verifications
  add column if not exists attempts integer not null default 1,
  add column if not exists attempts_since timestamptz not null default now();

-- 2) The trial numbers for one reporter. Internal helper: nobody can call it from the app.
--    "approved" counts stories that were published (even if archived later).
create or replace function public.reporter_trial_state(p_user_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'lifted', coalesce(p.trial_lifted, false),
    'approved', a.approved,
    'waiting', a.waiting,
    'max_waiting', 3,
    'approved_needed', 5,
    'active', (not coalesce(p.trial_lifted, false)) and a.approved < 5)
  from (select (count(*) filter (where publication_status in ('published', 'archived') and published_at is not null))::int as approved,
               (count(*) filter (where publication_status = 'pending_review'))::int as waiting
          from public.news_articles where author_id = p_user_id and origin = 'reporter') a
  left join public.reporter_profiles p on p.user_id = p_user_id;
$$;

-- 3) What a reporter sees on the Dashboard.
create or replace function public.reporter_trial_status()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s jsonb;
begin
  if not public.is_reporter() then raise exception 'not authorised' using errcode = '42501'; end if;
  s := public.reporter_trial_state(auth.uid());
  return s || jsonb_build_object('remaining', greatest(0, (s->>'max_waiting')::int - (s->>'waiting')::int));
end $$;

-- 4) Admin only: the trial numbers of every approved reporter, and lifting or restoring the limit.
create or replace function public.admin_reporter_trials()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not authorised' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', p.user_id) || public.reporter_trial_state(p.user_id))
                     from public.reporter_profiles p where p.status = 'approved'), '[]'::jsonb);
end $$;

create or replace function public.admin_set_trial_lifted(p_user_id uuid, p_lifted boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not authorised' using errcode = '42501'; end if;
  update public.reporter_profiles set trial_lifted = coalesce(p_lifted, false), updated_at = now()
   where user_id = p_user_id;
  if not found then raise exception 'reporter not found' using errcode = 'P0002'; end if;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), case when coalesce(p_lifted, false) then 'reporter_trial_lifted' else 'reporter_trial_restored' end,
          'reporter_profiles', p_user_id, '{}'::jsonb);
end $$;

-- 5) Saving a story (Phase 4: the trial limit is checked when a story is submitted for review).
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
  v_trial jsonb;
begin
  if uid is null or not public.is_reporter() then
    raise exception 'not authorised' using errcode = '42501';
  end if;
  -- Locking the profile row makes two quick submissions wait for each other, so the trial
  -- limit below cannot be beaten by sending two at the same moment.
  select * into prof from public.reporter_profiles where user_id = uid for update;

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

  -- Trial period: a new reporter may have at most 3 stories waiting for review at once.
  -- The limit lifts after 5 approved stories, or when an admin lifts it for this reporter.
  -- Drafts are never counted. Error code NG001 is what the app shows as a clear message.
  if v_status = 'pending_review' and not coalesce(prof.trial_lifted, false) then
    v_trial := public.reporter_trial_state(uid);
    if (v_trial->>'active')::boolean and (v_trial->>'waiting')::int >= (v_trial->>'max_waiting')::int then
      raise exception 'trial limit' using errcode = 'NG001';
    end if;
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

-- 6) Sending an application (Phase 4: at most 5 sends per person in 7 days, and phone number limits).
create or replace function public.reporter_submit_verification(
  p_phone text, p_id_type text, p_id_number text,
  p_front text, p_back text, p_selfie text, p_proof text default null,
  p_about text default null, p_referral text default null, p_consent boolean default false)
returns void language plpgsql security definer set search_path = public, storage as $$
declare
  v_uid uuid := auth.uid();
  v_phone text := regexp_replace(regexp_replace(coalesce(p_phone, ''), '[\s-]', '', 'g'), '^(\+91|91(?=[0-9]{10}$))', '');
  v_id text := upper(regexp_replace(coalesce(p_id_number, ''), '[^A-Za-z0-9]', '', 'g'));
  v_code text;
  v_path text;
  v_attempts integer;
  v_since timestamptz;
begin
  if v_uid is null or not exists (select 1 from public.reporter_profiles where user_id = v_uid and status = 'pending') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if exists (select 1 from public.reporter_verifications where user_id = v_uid and status in ('submitted', 'approved')) then
    raise exception 'already submitted';
  end if;
  -- Rate limit (Phase 4): one person may send an application at most 5 times in 7 days.
  select attempts, attempts_since into v_attempts, v_since from public.reporter_verifications where user_id = v_uid;
  if v_attempts is not null and v_since > now() - interval '7 days' and v_attempts >= 5 then
    raise exception 'too many attempts' using errcode = 'NG002';
  end if;
  if not coalesce(p_consent, false) then raise exception 'consent required'; end if;
  if v_phone !~ '^[6-9][0-9]{9}$' then raise exception 'invalid phone'; end if;
  -- Rate limit (Phase 4): a phone number cannot be used while another account's application with it
  -- is waiting or approved, and not by more than 3 other accounts in 30 days. The answer is the same
  -- in both cases, so it does not reveal who applied.
  if exists (select 1 from public.reporter_verifications
              where phone = v_phone and user_id <> v_uid and status in ('submitted', 'approved'))
     or (select count(distinct user_id) from public.reporter_verifications
          where phone = v_phone and user_id <> v_uid and submitted_at > now() - interval '30 days') >= 3 then
    raise exception 'phone not accepted' using errcode = 'NG003';
  end if;
  if p_id_type not in ('voter_id', 'driving_licence', 'pan', 'press_card') then raise exception 'invalid id type'; end if;
  if char_length(v_id) not between 5 and 30 then raise exception 'invalid id number'; end if;
  select code into v_code from public.reporter_selfie_codes where user_id = v_uid and issued_at > now() - interval '2 hours';
  if v_code is null then raise exception 'selfie code expired'; end if;
  -- Every file must already be uploaded inside the applicant's own folder.
  foreach v_path in array array[p_front, p_back, p_selfie, p_proof] loop
    if v_path is not null and not exists (select 1 from storage.objects
         where bucket_id = 'reporter-verification' and name = v_path and v_path like v_uid::text || '/%') then
      raise exception 'file missing';
    end if;
  end loop;
  if p_front is null or p_back is null or p_selfie is null then raise exception 'files required'; end if;

  insert into public.reporter_verifications (user_id, phone, id_type, id_last4, id_fingerprint, selfie_code,
      id_front_path, id_back_path, selfie_path, proof_path, about_text, referral_code, consent_at)
  values (v_uid, v_phone, p_id_type, right(v_id, 4),
      encode(sha256(convert_to((select value #>> '{}' from public.app_settings where key = 'reporter_id_salt')
        || p_id_type || v_id, 'utf8')), 'hex'),
      v_code, p_front, p_back, p_selfie, p_proof, nullif(btrim(p_about), ''),
      nullif(btrim(p_referral), ''), now())
  on conflict (user_id) do update set phone = excluded.phone, id_type = excluded.id_type,
      id_last4 = excluded.id_last4, id_fingerprint = excluded.id_fingerprint, selfie_code = excluded.selfie_code,
      id_front_path = excluded.id_front_path, id_back_path = excluded.id_back_path,
      selfie_path = excluded.selfie_path, proof_path = excluded.proof_path, about_text = excluded.about_text,
      referral_code = excluded.referral_code, consent_at = excluded.consent_at,
      attempts = case when public.reporter_verifications.attempts_since > now() - interval '7 days'
                      then public.reporter_verifications.attempts + 1 else 1 end,
      attempts_since = case when public.reporter_verifications.attempts_since > now() - interval '7 days'
                            then public.reporter_verifications.attempts_since else now() end,
      status = 'submitted', reject_reason = null, submitted_at = now(), reviewed_by = null, reviewed_at = null;
  delete from public.reporter_selfie_codes where user_id = v_uid;
end $$;

-- 7) Who may call what.
revoke all on function public.reporter_trial_state(uuid) from public, anon, authenticated;
revoke all on function public.reporter_trial_status(), public.admin_reporter_trials(),
  public.admin_set_trial_lifted(uuid, boolean) from public, anon;
grant execute on function public.reporter_trial_status(), public.admin_reporter_trials(),
  public.admin_set_trial_lifted(uuid, boolean) to authenticated;
revoke all on function public.reporter_save_story(uuid, text, text, text, text, text, text, boolean) from public, anon;
grant execute on function public.reporter_save_story(uuid, text, text, text, text, text, text, boolean) to authenticated;
revoke all on function public.reporter_submit_verification(text, text, text, text, text, text, text, text, text, boolean) from public, anon;
grant execute on function public.reporter_submit_verification(text, text, text, text, text, text, text, text, text, boolean) to authenticated;
