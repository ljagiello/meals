-- "1 lime" typed into the list is the saved food "Limes", and the line that is there already. Before, only exactly the same name was.

-- "lime": limes; "potato": potatoes; "berry": berries; "bay leaf": bay leaves
create function private.many(one text) returns text[]
language sql immutable security invoker set search_path = '' as $$
  select array[one || 's', one || 'es', regexp_replace(one, 'y$', 'ies'), regexp_replace(one, '(ea|oa)f$', '\1ves')]
$$;
-- One or many of the same food. In the app: isSameFood() in src/domain/step-text.ts.
create function private.is_same_food(a text, b text) returns boolean
language sql immutable security invoker set search_path = '' as $$
  select x = y or x = any (private.many(y)) or y = any (private.many(x))
  from (select lower(btrim(a)) as x, lower(btrim(b)) as y) names
$$;
revoke all on function private.many(text), private.is_same_food(text, text) from public;
grant execute on function private.many(text), private.is_same_food(text, text) to authenticated, service_role;

-- Whatever somebody types. If the household knows the food, the line belongs to it: the usual shop is known and a tick puts it in the kitchen.
-- Returns the id of the line: p_id, or the one that was already waiting to be bought. A repeated call adds nothing.
create or replace function public.add_shopping_item(p_id uuid, p_label text, p_note text default null, p_aisle text default 'other', p_store_id uuid default null) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare v_list uuid; v_label text := btrim(p_label); v_product public.products; o public.shopping_items;
begin
  perform private.lock_household();
  if exists (select 1 from public.shopping_items where id = p_id) then return p_id; end if;
  select id into v_list from public.shopping_lists where closed_at is null for update;
  if not found then raise exception 'no open list' using errcode = 'P0002'; end if;
  select p.* into v_product from public.products p where p.archived_at is null and (private.is_same_food(p.name, v_label)
      or exists (select 1 from public.product_aliases a where a.product_id = p.id and a.alias = lower(v_label)))
    order by lower(p.name) = lower(v_label) desc, private.is_same_food(p.name, v_label), p.name, p.id limit 1;   -- this name, then an alias, then one or many
  select * into o from public.shopping_items i where i.list_id = v_list and (i.product_id = v_product.id or (i.product_id is null and private.is_same_food(i.label, v_label)))
    order by i.checked_at is null desc, i.product_id is null limit 1;
  if o.id is not null and o.checked_at is null then
    if o.state = 'check' then perform public.answer_check(o.id, false); end if;                 -- "maybe at home", and somebody says it is not
    return o.id;
  end if;
  if exists (select 1 from public.shopping_items i where i.list_id = v_list and i.product_id = v_product.id) then v_product := null; end if;   -- bought on this list already, and more is wanted
  insert into public.shopping_items (id, list_id, source, product_id, label, note, aisle, store_id)
    values (p_id, v_list, 'manual', v_product.id, coalesce(v_product.name, v_label), nullif(btrim(p_note), ''), coalesce(v_product.aisle, p_aisle),
            (select s.id from public.stores s where s.id = p_store_id));
  perform private.keep_suggestions(v_list);
  return p_id;
end $$;
