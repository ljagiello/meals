-- Two private buckets because their retention differs: import photos are temporary, recipe photos are kept.
-- The Storage API enforces size and type on upload. Object path: <photo_uuid>/full.jpg and <photo_uuid>/thumb.jpg
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('imports',       'imports',       false, 3145728, array['image/jpeg']),
  ('recipe-photos', 'recipe-photos', false, 3145728, array['image/jpeg'])
on conflict (id) do nothing;

create policy "members read photos" on storage.objects for select to authenticated
  using (bucket_id in ('imports', 'recipe-photos')
         and (select exists (select 1 from private.my_household_ids())));
create policy "members upload photos" on storage.objects for insert to authenticated
  with check (bucket_id in ('imports', 'recipe-photos')
              and (select exists (select 1 from private.my_household_ids()))
              and name ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/(full|thumb)\.jpg$');
create policy "members delete photos" on storage.objects for delete to authenticated
  using (bucket_id in ('imports', 'recipe-photos')
         and (select exists (select 1 from private.my_household_ids())));
-- No UPDATE policy on purpose: paths are immutable, so replace and move are refused.
