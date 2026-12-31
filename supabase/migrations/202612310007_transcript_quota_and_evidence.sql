-- Phase: YouTube Transcript Quota Ledger & Private Editorial Evidence.
-- Additive and idempotent. Does NOT alter or delete existing news_articles rows.
-- Local only: review before applying to production.

-- 1) Shared atomic daily quota counter (server / service_role only; NO client access)
create table if not exists public.transcript_quota_usage (
  usage_date date primary key default (now() at time zone 'Asia/Kolkata')::date,
  used_count int not null default 0 check (used_count >= 0),
  updated_at timestamptz not null default now()
);

alter table public.transcript_quota_usage enable row level security;
revoke all on public.transcript_quota_usage from public, anon, authenticated;

create or replace function public.reserve_transcript_quota(p_limit int default 20)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_cap int := least(greatest(coalesce(p_limit, 20), 1), 100);
  v_used int;
begin
  insert into public.transcript_quota_usage (usage_date, used_count, updated_at)
  values (v_today, 0, now())
  on conflict (usage_date) do nothing;

  update public.transcript_quota_usage
  set used_count = used_count + 1,
      updated_at = now()
  where usage_date = v_today
    and used_count < v_cap
  returning used_count into v_used;

  if not found then
    return jsonb_build_object('allowed', false, 'limit', v_cap);
  end if;

  return jsonb_build_object('allowed', true, 'used', v_used, 'limit', v_cap);
end;
$$;

revoke all on function public.reserve_transcript_quota(int) from public, anon, authenticated;
grant execute on function public.reserve_transcript_quota(int) to service_role;

-- 2) Private editorial transcript evidence (staff-only — NEVER exposed to public readers)
create table if not exists public.story_transcript_evidence (
  id uuid primary key default gen_random_uuid(),
  video_id text not null check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  range_start_sec int not null default 0 check (range_start_sec >= 0),
  range_end_sec int check (range_end_sec is null or range_end_sec >= range_start_sec),
  language text not null check (language in ('hi', 'en')),
  source_url text not null check (source_url ~ '^https?://'),
  source_label text,
  rights_confirmed boolean not null check (rights_confirmed = true),
  evidence_text text check (evidence_text is null or char_length(evidence_text) <= 30000),
  created_by uuid not null references auth.users(id),
  story_id uuid,
  created_at timestamptz not null default now(),
  unique (video_id, range_start_sec, range_end_sec, language)
);

alter table public.story_transcript_evidence enable row level security;
revoke all on public.story_transcript_evidence from public, anon;
grant select, insert on public.story_transcript_evidence to authenticated;

drop policy if exists "staff read own or admin transcript evidence" on public.story_transcript_evidence;
create policy "staff read own or admin transcript evidence" on public.story_transcript_evidence
  for select to authenticated
  using (created_by = auth.uid() or public.is_admin());

drop policy if exists "staff insert own transcript evidence" on public.story_transcript_evidence;
create policy "staff insert own transcript evidence" on public.story_transcript_evidence
  for insert to authenticated
  with check (created_by = auth.uid() and rights_confirmed = true);

notify pgrst, 'reload schema';
