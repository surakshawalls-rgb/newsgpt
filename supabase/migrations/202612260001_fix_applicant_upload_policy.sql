-- Fix: applicants could not upload their verification documents. Safe to run more than once.
--
-- The upload rule asked "is this person a pending reporter?" by reading the table
-- reporter_profiles directly. That table is closed to the client API on purpose, so the
-- check itself was refused and every upload failed. The answer now comes from a small
-- security-definer function (like is_admin() and is_reporter()), which can read the table
-- without opening it to anyone.

create or replace function public.is_pending_reporter()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.reporter_profiles p
    where p.user_id = auth.uid() and p.status = 'pending'
  );
$$;

revoke all on function public.is_pending_reporter() from public, anon;
grant execute on function public.is_pending_reporter() to authenticated;

-- Same rule as before: only into your own folder, only while pending, only adding files.
drop policy if exists "applicants upload own verification files" on storage.objects;
create policy "applicants upload own verification files" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'reporter-verification'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_pending_reporter()
  );
