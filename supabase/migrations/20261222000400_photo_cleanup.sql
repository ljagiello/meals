-- Clean-up of temporary photos, run by the app as the signed-in adult. No secret key, no cron job.
-- Migration, runs after data-model's schema and 03_storage.sql.
-- Contract: imports.photo_ids holds the <id> of every uploaded photo; the files are imports/<id>/full.jpg and thumb.jpg.
-- A file whose id is in no import counts as abandoned and goes after 24 hours, so the app must store ids in exactly this form.
-- Like the storage policies, this assumes the single household that the setup migration creates.

-- When an import's photos are due.
create function private.photos_due_at(i public.imports) returns timestamptz
language sql stable set search_path = '' as $$
  select case when i.status = 'discarded'                     then i.updated_at
              when i.status = 'saved' and i.kind = 'stock'    then i.updated_at                       -- fridge and ingredients
              when i.status = 'saved'                         then i.updated_at + interval '30 days'
              else                                                 i.created_at + interval '30 days' end  -- never finished
$$;

-- Everything due, however old, so a skipped day is caught up by the next run.
-- Reads only the bucket "imports". Photos kept on a recipe or product are copies in "recipe-photos" and never appear here.
create function public.photos_to_delete(p_cutoff timestamptz default now()) returns table (name text)
language sql stable security invoker set search_path = '' as $$
  select o.name
  from storage.objects o
  left join public.imports i on split_part(o.name, '/', 1) = any (i.photo_ids::text[])
  where o.bucket_id = 'imports'
  group by o.name, o.created_at
  having case when count(i.id) = 0 then o.created_at < p_cutoff - interval '24 hours'
              else bool_and(private.photos_due_at(i) <= p_cutoff) end   -- a photo in two imports waits for both
  order by o.created_at
  limit 1000                                                            -- the Storage API's maximum per call
$$;

-- Marks an import only when its files are really gone.
create function public.mark_photos_deleted() returns void
language sql security invoker set search_path = '' as $$
  update public.imports i set photos_deleted_at = now()
  where i.photos_deleted_at is null and cardinality(i.photo_ids) > 0 and private.photos_due_at(i) <= now()
    and not exists (select 1 from storage.objects o where o.bucket_id = 'imports' and split_part(o.name, '/', 1) = any (i.photo_ids::text[]))
$$;

-- True for the first caller each day, in the household's time zone. The row lock settles two phones asking at once.
alter table public.households add column photos_checked_on date;
grant update (photos_checked_on) on public.households to authenticated;
create function public.claim_photo_cleanup() returns boolean
language plpgsql security invoker set search_path = '' as $$
begin
  update public.households set photos_checked_on = private.today()
  where id = private.my_household_id() and photos_checked_on is distinct from private.today();
  return found;
end $$;

revoke all on function private.photos_due_at(public.imports), public.photos_to_delete(timestamptz),
  public.mark_photos_deleted(), public.claim_photo_cleanup() from public, anon, authenticated;
grant execute on function private.photos_due_at(public.imports), public.photos_to_delete(timestamptz),
  public.mark_photos_deleted(), public.claim_photo_cleanup() to authenticated;

-- Health check, SQL editor, the day after somebody used the app. Expect 0 rows:
--   select name from public.photos_to_delete(now() - interval '2 days');
