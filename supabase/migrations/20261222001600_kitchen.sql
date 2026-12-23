-- At home: undo of one tap on a food, and what people may change about a food by hand.

-- Puts one stock row back exactly as it was before set_stock(). set_stock() itself cannot: a row without an amount means "seen again" there, so food whose
-- amount nobody knew would keep the level of a wrong tap.
-- p_set: {amount, level} as the tap left it. If that is no longer so, somebody else changed it since: the answer is false and nothing is written.
-- p_was: the row as it was, {amount, unit, level, pack_g, is_rough, at_least_g, needs_check, last_seen_at, counted_at}; null = there was no row.
create function public.restore_stock(p_product_id uuid, p_location text, p_set jsonb, p_was jsonb default null) returns boolean
language plpgsql security invoker set search_path = '' as $$
declare v_id uuid;
begin
  perform private.lock_household();
  select id into v_id from public.stock_items
    where product_id = p_product_id and location = p_location
      and amount is not distinct from (p_set->>'amount')::numeric and level is not distinct from p_set->>'level'
    for update;
  if not found then return false; end if;
  if coalesce(p_was, 'null'::jsonb) = 'null'::jsonb then
    delete from public.stock_items where id = v_id;
  else
    update public.stock_items set
      amount = (p_was->>'amount')::numeric, unit = p_was->>'unit', level = p_was->>'level', pack_g = (p_was->>'pack_g')::numeric,
      is_rough = (p_was->>'is_rough')::boolean, at_least_g = (p_was->>'at_least_g')::numeric, needs_check = (p_was->>'needs_check')::boolean,
      last_seen_at = (p_was->>'last_seen_at')::timestamptz, counted_at = (p_was->>'counted_at')::timestamptz
    where id = v_id;
  end if;
  perform public.sync_shopping_list();
  return true;
end $$;

-- What a person changes on a food's page. p: {name, location, is_staple, store_id}; a key that is missing stays as it is. Safe to repeat.
-- location is where the food is kept: what is there now moves along, unless the new place already has some of it.
create function public.set_food(p_product_id uuid, p jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare v_old public.products; v_name text := btrim(p->>'name'); v_place text := p->>'location'; v_store uuid := (p->>'store_id')::uuid; v_same text;
begin
  perform private.lock_household();
  select * into v_old from public.products where id = p_product_id for update;
  if not found then raise exception 'food not found' using errcode = 'P0002'; end if;
  -- photos, recipes and typed lines find food by its name, so a rename must not make a second one
  if lower(v_name) <> lower(btrim(v_old.name)) then
    select name into v_same from public.products
      where household_id = v_old.household_id and id <> p_product_id and archived_at is null and lower(btrim(name)) = lower(v_name) limit 1;
    if found then raise exception 'name taken' using errcode = '23505', detail = v_same; end if;
  end if;
  update public.products set name = coalesce(v_name, name), location = coalesce(v_place, location), is_staple = coalesce((p->>'is_staple')::boolean, is_staple)
    where id = p_product_id;
  -- photos and recipes that use the old name still find it
  if lower(v_name) <> lower(v_old.name) then
    insert into public.product_aliases (alias, product_id) values (lower(btrim(v_old.name)), p_product_id) on conflict (household_id, alias) do nothing;
  end if;
  if v_place <> v_old.location then
    delete from public.stock_items where product_id = p_product_id and location = v_place and amount = 0
      and exists (select 1 from public.stock_items s where s.product_id = p_product_id and s.location = v_old.location);
    update public.stock_items set location = v_place where product_id = p_product_id and location = v_old.location
      and not exists (select 1 from public.stock_items s where s.product_id = p_product_id and s.location = v_place);
  end if;
  if v_store is not null then
    if not exists (select 1 from public.stores where id = v_store) then raise exception 'store not found' using errcode = 'P0002'; end if;   -- a foreign key alone ignores RLS
    insert into public.product_stores (product_id, store_id) values (p_product_id, v_store)
      on conflict (product_id, store_id) do update set last_used_at = now();
  end if;
  perform public.sync_shopping_list();
end $$;

revoke all on function public.restore_stock(uuid, text, jsonb, jsonb), public.set_food(uuid, jsonb) from public, anon;
grant execute on function public.restore_stock(uuid, text, jsonb, jsonb), public.set_food(uuid, jsonb) to authenticated, service_role;

-- The other phone sees at once that the milk is gone.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.stock_items;
  end if;
end $$;
