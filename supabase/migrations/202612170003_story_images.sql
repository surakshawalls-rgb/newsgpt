-- Story image storage (Phase 1, step 3 of 3). Safe to run more than once.
--
-- Bucket "story-images":
--   * public read (published stories must show their picture to every reader); file
--     names are random, so an unpublished picture cannot be guessed
--   * JPG, PNG or WebP only, 2 MB at most (the app shrinks pictures to about 1.5 MB first
--     and re-encodes them, which removes EXIF and GPS data)
--   * only an approved reporter can upload, and only into a folder named after their own
--     user id, so nobody can overwrite or fill another reporter's folder
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('story-images', 'story-images', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = true,
      file_size_limit = 2097152,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "reporters upload own story images" on storage.objects;
create policy "reporters upload own story images" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'story-images'
    and public.is_reporter()
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "reporters delete own story images" on storage.objects;
create policy "reporters delete own story images" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'story-images'
    and public.is_reporter()
    and (storage.foldername(name))[1] = auth.uid()::text
  );
