-- How an import came in, so the review can say it and the saved recipe keeps its source.
alter table public.imports
  add column source_type  text not null default 'photo' check (source_type in ('photo','text','link','search','ai')),
  add column product_id   uuid references public.products (id) on delete set null,   -- a label photo for a food that exists already
  add column high_protein boolean not null default false,                            -- "High protein" on the Ask AI sheet, off by default
  add constraint imports_link_has_url  check (source_type not in ('link','search') or source_url is not null),
  add constraint imports_ai_has_no_url check (source_type <> 'ai' or source_url is null);
create index imports_product_id_idx on public.imports (product_id);

-- "Throw away" deletes the words too. For pasted text and a wish for the AI they are the only source.
alter table public.imports
  drop constraint imports_check,
  add constraint imports_has_source check (
    status = 'discarded' or cardinality(photo_ids) > 0 or source_url is not null or source_text is not null);
