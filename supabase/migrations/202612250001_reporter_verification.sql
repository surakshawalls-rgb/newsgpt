-- Verified reporter sign-up, Phase 1. Safe to run twice. Nothing here changes what readers see.
-- Aadhaar is not an accepted ID type.

-- 1) Private bucket: not public, small images/PDFs only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('reporter-verification', 'reporter-verification', false, 3145728,
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = 3145728,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

-- An applicant may only ADD files inside their own folder, and only while pending.
-- Nobody but an admin can read or delete (signed links are made by the admin's session).
drop policy if exists "applicants upload own verification files" on storage.objects;
create policy "applicants upload own verification files" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'reporter-verification'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (select 1 from public.reporter_profiles where user_id = auth.uid() and status = 'pending')
  );
drop policy if exists "admins read verification files" on storage.objects;
create policy "admins read verification files" on storage.objects
  for select to authenticated using (bucket_id = 'reporter-verification' and public.is_admin());
drop policy if exists "admins delete verification files" on storage.objects;
create policy "admins delete verification files" on storage.objects
  for delete to authenticated using (bucket_id = 'reporter-verification' and public.is_admin());

-- 2) Tables. RLS on, no client policies: only the functions below can reach them.
create table if not exists public.reporter_selfie_codes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  code text not null,
  issued_at timestamptz not null default now()
);
alter table public.reporter_selfie_codes enable row level security;

create table if not exists public.reporter_verifications (
  user_id uuid primary key references auth.users(id) on delete cascade,
  phone text not null,
  id_type text not null check (id_type in ('voter_id', 'driving_licence', 'pan', 'press_card')),
  id_last4 text not null check (id_last4 ~ '^[A-Z0-9]{4}$'),
  id_fingerprint text not null,
  selfie_code text not null,
  id_front_path text, id_back_path text, selfie_path text,
  proof_path text,
  about_text text check (about_text is null or char_length(about_text) <= 1000),
  referral_code text check (referral_code is null or char_length(referral_code) <= 20),
  consent_at timestamptz not null,
  status text not null default 'submitted'
    check (status in ('submitted', 'needs_better_photo', 'approved', 'rejected')),
  reject_reason text check (reject_reason is null or char_length(reject_reason) <= 300),
  submitted_at timestamptz not null default now(),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz
);
alter table public.reporter_verifications enable row level security;
create index if not exists reporter_verifications_fingerprint_idx on public.reporter_verifications (id_fingerprint);

-- Private salt for ID fingerprints, created once. Never sent to the client.
insert into public.app_settings (key, value)
values ('reporter_id_salt', to_jsonb(gen_random_uuid()::text || gen_random_uuid()::text))
on conflict (key) do nothing;

-- 3) Applicant functions (signed-in, pending reporter only).
create or replace function public.reporter_get_selfie_code()
returns text language plpgsql security definer set search_path = public as $$
declare v_code text := lpad((floor(random() * 10000))::int::text, 4, '0');
begin
  if not exists (select 1 from public.reporter_profiles where user_id = auth.uid() and status = 'pending') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into public.reporter_selfie_codes (user_id, code) values (auth.uid(), v_code)
  on conflict (user_id) do update set code = excluded.code, issued_at = now();
  return v_code;
end $$;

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
begin
  if v_uid is null or not exists (select 1 from public.reporter_profiles where user_id = v_uid and status = 'pending') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if exists (select 1 from public.reporter_verifications where user_id = v_uid and status in ('submitted', 'approved')) then
    raise exception 'already submitted';
  end if;
  if not coalesce(p_consent, false) then raise exception 'consent required'; end if;
  if v_phone !~ '^[6-9][0-9]{9}$' then raise exception 'invalid phone'; end if;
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
      status = 'submitted', reject_reason = null, submitted_at = now(), reviewed_by = null, reviewed_at = null;
  delete from public.reporter_selfie_codes where user_id = v_uid;
end $$;

-- What the applicant may see about their own application. Never any document path.
create or replace function public.reporter_my_verification()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_build_object('status', status, 'reason', reject_reason)
    from public.reporter_verifications where user_id = auth.uid()), jsonb_build_object('status', 'none'))
$$;

-- 4) Admin functions (is_admin = password + authenticator code).
create or replace function public.admin_list_verifications(p_status text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not authorised' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'user_id', v.user_id, 'name', p.display_name, 'email', u.email, 'phone', v.phone,
      'id_type', v.id_type, 'id_last4', v.id_last4, 'selfie_code', v.selfie_code, 'status', v.status,
      'has_proof', v.proof_path is not null, 'about', v.about_text, 'referral', v.referral_code,
      'reason', v.reject_reason, 'submitted_at', v.submitted_at,
      'duplicate', exists (select 1 from public.reporter_verifications d
                           where d.id_fingerprint = v.id_fingerprint and d.user_id <> v.user_id))
      order by v.submitted_at desc)
    from public.reporter_verifications v
    join public.reporter_profiles p on p.user_id = v.user_id
    join auth.users u on u.id = v.user_id
    where p_status is null or v.status = p_status), '[]'::jsonb);
end $$;

-- Returns the file paths and writes the view to audit_logs; the admin's session then makes
-- short-lived signed links (the admin select policy above allows only admins).
create or replace function public.admin_verification_paths(p_user_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.reporter_verifications%rowtype;
begin
  if not public.is_admin() then raise exception 'not authorised' using errcode = '42501'; end if;
  select * into v from public.reporter_verifications where user_id = p_user_id;
  if not found or v.id_front_path is null then raise exception 'no documents'; end if;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id)
  values (auth.uid(), 'verification_documents_viewed', 'reporter_verifications', p_user_id);
  return jsonb_build_object('front', v.id_front_path, 'back', v.id_back_path,
                            'selfie', v.selfie_path, 'proof', v.proof_path);
end $$;

-- p_action: approve | reject | better_photo. Returns the file paths the admin's app must now delete
-- from storage. The paths are cleared here; only the decision, id_type, id_last4 and reason stay.
create or replace function public.admin_decide_verification(
  p_user_id uuid, p_action text, p_reason text default null, p_area text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.reporter_verifications%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_area text := nullif(btrim(coalesce(p_area, '')), '');
  v_paths jsonb;
begin
  if not public.is_admin() then raise exception 'not authorised' using errcode = '42501'; end if;
  select * into v from public.reporter_verifications where user_id = p_user_id for update;
  if not found or v.status <> 'submitted' then raise exception 'nothing to decide'; end if;
  if p_action not in ('approve', 'reject', 'better_photo') then raise exception 'action not allowed'; end if;
  if p_action <> 'approve' and (v_reason is null or char_length(v_reason) not between 3 and 300) then
    raise exception 'a reason is required';
  end if;
  if v_area is not null and char_length(v_area) > 80 then raise exception 'area too long'; end if;

  v_paths := to_jsonb(array_remove(array[v.id_front_path, v.id_back_path, v.selfie_path, v.proof_path], null));
  update public.reporter_verifications set
    status = case p_action when 'approve' then 'approved' when 'reject' then 'rejected' else 'needs_better_photo' end,
    reject_reason = case when p_action = 'approve' then null else v_reason end,
    reviewed_by = auth.uid(), reviewed_at = now(),
    id_front_path = null, id_back_path = null, selfie_path = null, proof_path = null
  where user_id = p_user_id;
  if p_action = 'approve' then
    update public.reporter_profiles set status = 'approved', approved_by = auth.uid(), approved_at = now(),
      coverage_area = coalesce(v_area, coverage_area), updated_at = now() where user_id = p_user_id;
  end if;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'verification_' || p_action, 'reporter_verifications', p_user_id,
          jsonb_build_object('id_type', v.id_type, 'reason', v_reason, 'area', v_area));
  return v_paths;
end $$;

-- 5) Approving now needs a verified application. Same function as before, plus one check.
create or replace function public.admin_manage_reporter(p_user_id uuid, p_action text, p_area text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  p public.reporter_profiles%rowtype;
  v_area text := nullif(btrim(coalesce(p_area, '')), '');
begin
  if not public.is_admin() then raise exception 'not authorised' using errcode = '42501'; end if;
  select * into p from public.reporter_profiles where user_id = p_user_id for update;
  if not found then raise exception 'reporter not found'; end if;
  if p_action = 'approve' and p.status = 'pending' then
    -- Approval happens through admin_decide_verification, so an ID check always comes first.
    if not exists (select 1 from public.reporter_verifications where user_id = p_user_id and status = 'approved') then
      raise exception 'verification required';
    end if;
    update public.reporter_profiles set status = 'approved', approved_by = auth.uid(),
      approved_at = now(), updated_at = now() where user_id = p_user_id;
  elsif p_action = 'suspend' and p.status in ('pending', 'approved') then
    update public.reporter_profiles set status = 'suspended', updated_at = now() where user_id = p_user_id;
  elsif p_action = 'reinstate' and p.status = 'suspended' then
    update public.reporter_profiles set status = 'approved', approved_by = auth.uid(),
      approved_at = now(), updated_at = now() where user_id = p_user_id;
  elsif p_action = 'set_area' and coalesce(char_length(v_area), 0) <= 80 then
    update public.reporter_profiles set coverage_area = v_area, updated_at = now() where user_id = p_user_id;
  else
    raise exception 'action not allowed';
  end if;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'reporter_' || p_action, 'reporter_profiles', p_user_id,
          jsonb_build_object('previous_status', p.status, 'previous_area', p.coverage_area, 'area', v_area));
end $$;

revoke all on function public.reporter_get_selfie_code(), public.reporter_my_verification(),
  public.reporter_submit_verification(text, text, text, text, text, text, text, text, text, boolean),
  public.admin_list_verifications(text), public.admin_verification_paths(uuid),
  public.admin_decide_verification(uuid, text, text, text) from public, anon;
grant execute on function public.reporter_get_selfie_code(), public.reporter_my_verification(),
  public.reporter_submit_verification(text, text, text, text, text, text, text, text, text, boolean),
  public.admin_list_verifications(text), public.admin_verification_paths(uuid),
  public.admin_decide_verification(uuid, text, text, text) to authenticated;
notify pgrst, 'reload schema';
