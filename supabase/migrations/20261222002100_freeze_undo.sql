-- "Freeze" gets an Undo. Like "Buy" and "I already have this", the tap leaves behind how the stock was and how it left it.

-- "Freeze the rest?" is asked after the tick. p_freeze_g = how much of what this line brought is in the freezer, so a second tap changes nothing.
-- p_id = the tap, for undo_answer(): sent again, also after its Undo, it changes nothing.
drop function public.freeze_item(uuid, numeric);
create function public.freeze_item(p_item_id uuid, p_freeze_g numeric, p_id uuid default null) returns void
language plpgsql security invoker set search_path = '' as $$
declare i public.shopping_items; v_loc text; v_more numeric; v_moved numeric; v_before jsonb;
begin
  perform private.lock_household();
  if exists (select 1 from public.shopping_lists l where l.answers ? p_id::text) then return; end if;
  perform public.settle_past_meals();
  select * into i from public.shopping_items where id = p_item_id for update;
  if not found then raise exception 'item not found' using errcode = 'P0002'; end if;
  select p.location into v_loc from public.products p where p.id = i.product_id;
  if v_loc is null or v_loc = 'freezer' or i.checked_at is null then return; end if;
  v_more := least(greatest(round(p_freeze_g, 1), 0), i.bought_g) - i.frozen_g;
  if v_more = 0 then return; end if;
  v_before := jsonb_build_object('product_id', i.product_id, 'item_id', i.id, 'frozen_g', i.frozen_g, 'stock', private.stock_rows(i.product_id));
  v_moved := -private.change_stock(i.product_id, case when v_more > 0 then v_loc else 'freezer' end, -abs(v_more), false);     -- only what is still there
  if v_moved > 0 then perform private.change_stock(i.product_id, case when v_more > 0 then 'freezer' else v_loc end, v_moved, false); end if;
  update public.shopping_items set frozen_g = frozen_g + sign(v_more) * v_moved where id = i.id;
  if p_id is not null then
    update public.shopping_lists set answers = answers || jsonb_build_object(p_id::text, v_before || jsonb_build_object('after', private.stock_rows(i.product_id)))
      where id = i.list_id;
  end if;
end $$;
revoke all on function public.freeze_item(uuid, numeric, uuid) from public, anon, authenticated;
grant execute on function public.freeze_item(uuid, numeric, uuid) to authenticated, service_role;

-- p_id = the tap that answered or froze, or p = what answer_check() returned. Refused if the food was bought, cooked with or counted since: the old stock
-- would erase that. What was frozen is bought already, so there only the stock counts: an untick changes it, too.
create or replace function public.undo_answer(p jsonb default null, p_id uuid default null) returns void
language plpgsql security invoker set search_path = '' as $$
declare v_product uuid;
begin
  perform private.lock_household();
  if p_id is not null then select nullif(l.answers->p_id::text, 'null') into p from public.shopping_lists l where l.answers ? p_id::text; end if;
  if p is null then return; end if;                                                      -- the tap had changed nothing, or this is the second Undo
  v_product := (p->>'product_id')::uuid;
  perform public.settle_past_meals();
  if not exists (select 1 from public.products x where x.id = v_product) then raise exception 'product not found' using errcode = 'P0002'; end if;
  if not p ? 'item_id' and exists (
      select 1 from public.shopping_items i join public.shopping_lists l on l.id = i.list_id where l.closed_at is null and i.product_id = v_product and i.checked_at is not null) then
    raise exception 'already bought' using errcode = 'P0001';
  end if;
  if private.stock_rows(v_product) is distinct from p->'after' then raise exception 'the stock has changed since' using errcode = 'P0010'; end if;
  perform private.put_stock_back(v_product, p->'stock');
  update public.shopping_items set frozen_g = (p->>'frozen_g')::numeric where id = (p->>'item_id')::uuid;
  update public.shopping_lists set answers = answers || jsonb_build_object(p_id::text, null) where answers ? p_id::text;
  if not p ? 'item_id' then perform public.sync_shopping_list(); end if;                 -- thawed or frozen, there is as much of it: the list stays
end $$;
