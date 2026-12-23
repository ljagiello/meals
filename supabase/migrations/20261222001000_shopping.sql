-- The shared shopping list: who is in which shop, lines that stay where they are, ticks that may arrive late, twice or out of date.

-- ---------------------------------------------------------------------------------------------------------------------
-- "<name> is here": the shop of the last tick and when it was made. One row per adult; the app ignores it after two hours.
-- Never a location. Everybody in the household reads it, each account writes only its own row.
-- ---------------------------------------------------------------------------------------------------------------------
create table public.shopping_visits (
  id           uuid primary key default gen_random_uuid(),     -- Realtime sends this id and nothing else
  household_id uuid not null default private.my_household_id() references public.households (id) on delete cascade,
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  store_id     uuid not null references public.stores (id) on delete cascade,
  seen_at      timestamptz not null default now(),
  unique (household_id, user_id)
);
create index shopping_visits_user_id_idx on public.shopping_visits (user_id);
create index shopping_visits_store_id_idx on public.shopping_visits (store_id);

alter table public.shopping_visits enable row level security;
revoke all on public.shopping_visits from public, anon, authenticated;
grant select, insert, update, delete on public.shopping_visits to authenticated, service_role;
create policy members_read on public.shopping_visits for select to authenticated
  using (household_id in (select private.my_household_ids()));
create policy own_insert on public.shopping_visits for insert to authenticated
  with check (user_id = (select auth.uid()) and household_id in (select private.my_household_ids()));
create policy own_update on public.shopping_visits for update to authenticated
  using (user_id = (select auth.uid()) and household_id in (select private.my_household_ids()))
  with check (user_id = (select auth.uid()) and household_id in (select private.my_household_ids()));
create policy own_delete on public.shopping_visits for delete to authenticated
  using (user_id = (select auth.uid()) and household_id in (select private.my_household_ids()));

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.shopping_visits;
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Lines
-- ---------------------------------------------------------------------------------------------------------------------
alter table public.shopping_items
  add column suggested_store_id uuid references public.stores (id) on delete set null,   -- the suggestion made when the line came on the list
  add column before_g     numeric(9,1) not null default 0 check (before_g >= 0),         -- bought_g before the last tick: an untick goes back to it
  add column frozen_g     numeric(9,1) not null default 0 check (frozen_g >= 0),         -- how much of bought_g went to the freezer
  add column stock_before jsonb;                                                         -- the stock before a tick without a known amount, for its untick
-- "Buy" and "I already have this" may arrive twice as well, and Undo needs the stock as it was before the first time: {id of the tap: {product_id, stock, after}}, null once undone.
alter table public.shopping_lists add column answers jsonb not null default '{}';
create index shopping_items_suggested_store_id_idx on public.shopping_items (suggested_store_id);

-- As before, with one more step: a suggestion stays what it was. Without it, one move or tick changed "where similar things are bought"
-- and with it the shop of other lines, while somebody was reading them. New at the end: before_g, frozen_g, location, closed_at.
create or replace view public.shopping_lines with (security_invoker = true) as
with own as (
  select i.id, i.list_id, coalesce(i.store_id,
           (select u.store_id from public.product_stores u where u.product_id = i.product_id order by u.last_used_at desc, u.store_id limit 1),
           (select o.store_id from public.shopping_items o where i.product_id is null and o.product_id is null and lower(o.label) = lower(i.label) and o.store_id is not null order by o.updated_at desc, o.id limit 1)) as store_id,
         (select u.store_id from public.product_stores u join public.products q on q.id = u.product_id where q.aisle = i.aisle and i.aisle <> 'other'
          group by u.store_id order by count(*) desc, max(u.last_used_at) desc, u.store_id limit 1) as similar_id
  from public.shopping_items i
), longest as (
  select distinct on (o.list_id) o.list_id, coalesce(o.store_id, o.similar_id) as store_id from own o where coalesce(o.store_id, o.similar_id) is not null
  group by o.list_id, coalesce(o.store_id, o.similar_id) order by o.list_id, count(*) desc, coalesce(o.store_id, o.similar_id)
)
select i.id, i.household_id, i.list_id, i.source, i.state, i.product_id, i.label, i.aisle, st.id as store_id, i.need_g, i.bought_g, i.note, i.checked_at, i.checked_by, i.updated_at,
       st.name as store_name, st.position as store_position, o.store_id is null as is_suggested_store, coalesce(ps.pack_g, p.pack_g) as pack_g, p.piece_g, p.density_g_per_ml,
       -- false on a ticked line = "bought, not needed now": every meal that wanted it was cancelled or replaced
       i.source <> 'plan' or exists (
         select 1 from public.planned_meals m
         left join public.planned_components c on c.planned_meal_id = m.id left join public.recipe_ingredients ri on ri.component_id = c.recipe_component_id
         left join public.planned_boosters b on b.planned_meal_id = m.id
         where m.status <> 'cancelled' and m.date = any (l.dates) and i.product_id in (ri.product_id, b.product_id)) as is_needed,
       i.before_g, i.frozen_g, p.location, l.closed_at
from public.shopping_items i
join public.shopping_lists l on l.id = i.list_id
join own o on o.id = i.id
left join longest lo on lo.list_id = i.list_id
left join public.products p on p.id = i.product_id
left join public.stores st on st.id = coalesce(o.store_id, i.suggested_store_id, o.similar_id, lo.store_id, (select f.id from public.stores f where f.household_id = i.household_id order by f.position, f.name limit 1))
left join public.product_stores ps on ps.product_id = i.product_id and ps.store_id = st.id;

create function private.keep_suggestions(p_list_id uuid) returns void
language sql volatile security invoker set search_path = '' as $$
  with l as materialized (       -- once for the whole list, not once for every line
    select id, store_id from public.shopping_lines where list_id = p_list_id and is_suggested_store and store_id is not null
  )
  update public.shopping_items i set suggested_store_id = l.store_id
  from l
  where l.id = i.id and i.list_id = p_list_id and i.suggested_store_id is null
$$;

-- As before; new lines keep the shop suggested for them now.
create or replace function public.sync_shopping_list() returns void
language plpgsql security invoker set search_path = '' as $$
declare v_list public.shopping_lists;
begin
  perform private.lock_household();
  perform private.settle();
  select * into v_list from public.shopping_lists where closed_at is null for update;
  if not found then return; end if;
  with h as materialized (
    select * from private.home_check(v_list.dates) x where x.state <> 'have'
  ), gone as (       -- no longer needed and nothing bought
    delete from public.shopping_items i where i.list_id = v_list.id and i.source <> 'manual' and i.checked_at is null
      and not exists (select 1 from h where h.product_id = i.product_id)
  ), settled as (    -- bought or typed in by hand, and nothing more is needed
    update public.shopping_items i set need_g = i.bought_g where i.list_id = v_list.id and (i.source = 'manual' or i.checked_at is not null)
      and i.product_id is not null and i.need_g <> i.bought_g and not exists (select 1 from h where h.product_id = i.product_id)
  )
  insert into public.shopping_items as si (list_id, source, state, product_id, label, aisle, need_g)
    select v_list.id, h.source, case h.state when 'missing' then 'buy' else 'check' end, h.product_id, h.name, h.aisle, ceil(h.short_g / 5) * 5 from h
  on conflict (list_id, product_id) do update
    -- what is short now, on top of what this list already brought home (that is part of the stock by now)
    set need_g = si.bought_g + case when si.checked_at is not null and excluded.state = 'check' then 0 else excluded.need_g end,
        label = excluded.label, aisle = excluded.aisle,
        state = case when si.checked_at is null then excluded.state else si.state end,
        source = case when si.source = 'manual' then 'manual' else excluded.source end;
  perform private.keep_suggestions(v_list.id);
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Stock as it was, for undo
-- ---------------------------------------------------------------------------------------------------------------------
create function private.stock_rows(p_product_id uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(s) order by s.location), '[]') from public.stock_items s where s.product_id = p_product_id
$$;

create function private.put_stock_back(p_product_id uuid, p_rows jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  delete from public.stock_items s where s.product_id = p_product_id and not exists (select 1 from jsonb_array_elements(p_rows) x where x->>'location' = s.location);
  insert into public.stock_items (product_id, location, amount, unit, level, pack_g, is_rough, at_least_g, needs_check, last_seen_at, counted_at)
    select p_product_id, r.location, r.amount, r.unit, r.level, r.pack_g, r.is_rough, r.at_least_g, r.needs_check, r.last_seen_at, r.counted_at
    from jsonb_to_recordset(p_rows) r(location text, amount numeric, unit text, level text, pack_g numeric, is_rough boolean, at_least_g numeric, needs_check boolean,
                                      last_seen_at timestamptz, counted_at timestamptz)
  on conflict (product_id, location) do update set amount = excluded.amount, unit = excluded.unit, level = excluded.level, pack_g = excluded.pack_g, is_rough = excluded.is_rough,
    at_least_g = excluded.at_least_g, needs_check = excluded.needs_check, last_seen_at = excluded.last_seen_at, counted_at = excluded.counted_at;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Ticking
-- ---------------------------------------------------------------------------------------------------------------------

-- Tick or untick. Ticks wait on a phone without signal, so they arrive late, twice, or after the other phone and the plan moved on.
-- p_bought_g is therefore the total bought on this list, as the phone showed it, and a target:
--   tick     never lowers what is there. The same tick again, or an older one, changes nothing
--   untick   goes back to p_bought_g, the total before that tick (shopping_lines.before_g); without it nothing is bought any more
-- Only a tick without a total adds "what the line shows, in whole packs of that store"; sent again after the plan grew, it would buy twice.
-- Everything bought goes to stock, also what a big pack brings beyond the need; p_freeze_g of it goes to the freezer.
-- p_store_id = the shop whose heading the line stood under: remembered for the product, with the pack size if given, and as "is here" from p_at,
-- the moment of the tap.
drop function public.check_item(uuid, boolean, numeric, uuid, numeric, numeric);
create function public.check_item(p_item_id uuid, p_checked boolean, p_bought_g numeric default null, p_store_id uuid default null,
                                  p_freeze_g numeric default 0, p_pack_g numeric default null, p_at timestamptz default now()) returns void
language plpgsql security invoker set search_path = '' as $$
declare i public.shopping_items; v_total numeric; v_delta numeric; v_loc text; v_back numeric := 0; v_freeze numeric := 0; v_store uuid; v_pack numeric; v_settled int;
begin
  perform private.lock_household();
  v_settled := private.settle();
  select * into i from public.shopping_items where id = p_item_id for update;
  if not found then raise exception 'item not found' using errcode = 'P0002'; end if;
  p_store_id := (select s.id from public.stores s where s.id = p_store_id);                 -- a foreign key alone ignores RLS; a shop deleted meanwhile is no reason to lose the tick
  -- a store is learned from where somebody is or what they chose, never from the app's own suggestion
  select coalesce(p_store_id, case when not l.is_suggested_store then l.store_id end), l.pack_g into v_store, v_pack from public.shopping_lines l where l.id = i.id;
  if p_store_id is not null then
    select coalesce(ps.pack_g, p.pack_g) into v_pack from public.products p left join public.product_stores ps on ps.product_id = p.id and ps.store_id = p_store_id where p.id = i.product_id;
  end if;
  v_total := round(case when not p_checked then least(greatest(coalesce(p_bought_g, 0), 0), i.bought_g)
                        when p_bought_g is not null then greatest(p_bought_g, i.bought_g)
                        when i.checked_at is not null and i.bought_g >= 0.95 * i.need_g then i.bought_g          -- already done
                        else i.bought_g + private.buy_g(greatest(i.need_g - i.bought_g, 0), coalesce(p_pack_g, v_pack)) end, 1);
  v_delta := v_total - i.bought_g;
  if v_delta > 0 then v_freeze := least(greatest(coalesce(p_freeze_g, 0), 0), v_delta); end if;

  update public.shopping_items set bought_g = v_total, state = 'buy', store_id = case when p_checked then v_store else store_id end,
    before_g = case when v_delta > 0 then i.bought_g else before_g end, frozen_g = least(i.frozen_g + v_freeze, v_total),
    checked_at = case when p_checked then coalesce(checked_at, now()) when v_total > 0 then checked_at end,
    checked_by = case when p_checked and (i.checked_at is null or v_delta > 0) then auth.uid() when p_checked or v_total > 0 then checked_by end where id = i.id;
  if p_checked and p_store_id is not null then
    insert into public.shopping_visits as v (store_id, seen_at) values (p_store_id, least(coalesce(p_at, now()), now()))
    on conflict (household_id, user_id) do update set store_id = excluded.store_id, seen_at = excluded.seen_at
      where excluded.seen_at > v.seen_at;                                                -- a late tick says nothing about now
  end if;
  if i.product_id is null then
    if v_settled > 0 then perform public.sync_shopping_list(); end if;
    return;
  end if;

  select location into v_loc from public.products where id = i.product_id;
  if not p_checked and v_total = 0 and i.stock_before is not null then                                     -- takes back a tick without a known amount
    perform private.put_stock_back(i.product_id, i.stock_before);
    update public.shopping_items set stock_before = null where id = i.id;
  elsif v_delta > 0 then
    if v_freeze > 0 then perform private.change_stock(i.product_id, 'freezer', v_freeze, false); end if;
    if v_delta > v_freeze then perform private.change_stock(i.product_id, v_loc, v_delta - v_freeze, false); end if;
  elsif v_delta < 0 then                                                                 -- all of these are negative
    if i.frozen_g > v_total then v_back := private.change_stock(i.product_id, 'freezer', v_total - i.frozen_g, false); end if;
    if v_back > v_delta then v_back := v_back + private.change_stock(i.product_id, v_loc, v_delta - v_back, false); end if;
    if v_back > v_delta and v_loc <> 'freezer' then perform private.change_stock(i.product_id, 'freezer', v_delta - v_back, false); end if;
  elsif p_checked and i.checked_at is null then                                          -- bought, size unknown: "some"
    update public.shopping_items set stock_before = private.stock_rows(i.product_id) where id = i.id;
    insert into public.stock_items as s (product_id, location) values (i.product_id, v_loc)
    on conflict (product_id, location) do update set needs_check = false, last_seen_at = now(), counted_at = now(), amount = null, unit = null, level = null, is_rough = true, at_least_g = null;
  end if;
  if p_checked and v_store is not null then
    insert into public.product_stores as ps (product_id, store_id, pack_g, last_used_at) values (i.product_id, v_store, p_pack_g, now())
    on conflict (product_id, store_id) do update set last_used_at = now(), pack_g = coalesce(excluded.pack_g, ps.pack_g);
  end if;
  -- after the tick, so that the line cannot vanish under the finger. A late tick on a finished list changes what the open one has to buy
  if v_settled > 0 or exists (select 1 from public.shopping_lists l where l.id = i.list_id and l.closed_at is not null) then perform public.sync_shopping_list(); end if;
end $$;

-- "Freeze the rest?" is asked after the tick. p_freeze_g = how much of what this line brought is in the freezer, so a second tap changes nothing.
create function public.freeze_item(p_item_id uuid, p_freeze_g numeric) returns void
language plpgsql security invoker set search_path = '' as $$
declare i public.shopping_items; v_loc text; v_more numeric; v_moved numeric;
begin
  perform private.lock_household();
  perform public.settle_past_meals();
  select * into i from public.shopping_items where id = p_item_id for update;
  if not found then raise exception 'item not found' using errcode = 'P0002'; end if;
  select p.location into v_loc from public.products p where p.id = i.product_id;
  if v_loc is null or v_loc = 'freezer' or i.checked_at is null then return; end if;
  v_more := least(greatest(round(p_freeze_g, 1), 0), i.bought_g) - i.frozen_g;
  if v_more = 0 then return; end if;
  v_moved := -private.change_stock(i.product_id, case when v_more > 0 then v_loc else 'freezer' end, -abs(v_more), false);     -- only what is still there
  if v_moved > 0 then perform private.change_stock(i.product_id, case when v_more > 0 then 'freezer' else v_loc end, v_moved, false); end if;
  update public.shopping_items set frozen_g = frozen_g + sign(v_more) * v_moved where id = i.id;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- "Buy" and "I already have this", with undo
-- ---------------------------------------------------------------------------------------------------------------------

-- As before; it now returns the stock as it was, and as it left it, for undo_answer(). Null = nothing changed. p_id = the tap: sent again, it changes nothing.
drop function public.answer_check(uuid, boolean);
create function public.answer_check(p_item_id uuid, p_enough boolean, p_id uuid default null) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare i public.shopping_items; v_need numeric; v_loc text; v_est numeric; v_low boolean; v_before jsonb;
begin
  perform private.lock_household();
  select l.answers->p_id::text into v_before from public.shopping_lists l where l.answers ? p_id::text;
  if found then return v_before; end if;
  perform public.settle_past_meals();
  select * into i from public.shopping_items where id = p_item_id for update;
  if not found or i.product_id is null or i.checked_at is not null then return null; end if;
  v_before := jsonb_build_object('product_id', i.product_id, 'stock', private.stock_rows(i.product_id));
  select s.location, s.est_g, coalesce(s.is_low or s.est_g = 0, false) into v_loc, v_est, v_low from public.stock_amounts s where s.product_id = i.product_id order by s.est_g desc nulls last limit 1;
  if v_loc is null then select p.location into v_loc from public.products p where p.id = i.product_id; end if;
  insert into public.stock_items (product_id, location) values (i.product_id, v_loc) on conflict (product_id, location) do nothing;
  if p_enough then
    select h.need_g + h.reserved_g into v_need from public.shopping_lists l, private.home_check(l.dates) h where l.id = i.list_id and h.product_id = i.product_id;
    v_need := coalesce(v_need, 0);
    -- "enough" is not a number: an amount that fits stays, otherwise it is simply there, at least as much as needed
    update public.stock_items set needs_check = false, last_seen_at = now(), counted_at = now(), is_rough = is_rough and v_need = 0, at_least_g = null
      where product_id = i.product_id and location = v_loc and v_est >= v_need and not v_low and (level is null or v_need = 0);
    if not found then
      update public.stock_items set needs_check = false, last_seen_at = now(), counted_at = now(), amount = null, unit = null, level = null, is_rough = true, at_least_g = nullif(v_need, 0)
        where product_id = i.product_id and location = v_loc;
    end if;
  else
    update public.stock_items set amount = 0, unit = 'g', level = null, is_rough = false, at_least_g = null, needs_check = false, last_seen_at = now(), counted_at = now()
      where product_id = i.product_id;
  end if;
  v_before := v_before || jsonb_build_object('after', private.stock_rows(i.product_id));
  if p_id is not null then update public.shopping_lists set answers = answers || jsonb_build_object(p_id::text, v_before) where id = i.list_id; end if;
  perform public.sync_shopping_list();
  return v_before;
end $$;

-- p_id = the tap that answered, or p = what answer_check() returned. Refused if the food was bought, cooked with or counted since: the old stock would erase that.
create function public.undo_answer(p jsonb default null, p_id uuid default null) returns void
language plpgsql security invoker set search_path = '' as $$
declare v_product uuid;
begin
  perform private.lock_household();
  if p_id is not null then select nullif(l.answers->p_id::text, 'null') into p from public.shopping_lists l where l.answers ? p_id::text; end if;
  if p is null then return; end if;                                                      -- the answer had changed nothing, or this is the second Undo
  v_product := (p->>'product_id')::uuid;
  perform public.settle_past_meals();
  if not exists (select 1 from public.products x where x.id = v_product) then raise exception 'product not found' using errcode = 'P0002'; end if;
  if exists (select 1 from public.shopping_items i join public.shopping_lists l on l.id = i.list_id where l.closed_at is null and i.product_id = v_product and i.checked_at is not null) then
    raise exception 'already bought' using errcode = 'P0001';
  end if;
  if private.stock_rows(v_product) is distinct from p->'after' then raise exception 'the stock has changed since' using errcode = 'P0010'; end if;
  perform private.put_stock_back(v_product, p->'stock');
  update public.shopping_lists set answers = answers || jsonb_build_object(p_id::text, null) where answers ? p_id::text;
  perform public.sync_shopping_list();
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Hand-written lines, and finishing a list
-- ---------------------------------------------------------------------------------------------------------------------

-- Whatever somebody types. If the household knows the food by exactly this name, the line belongs to it: the usual shop is known and a tick puts it in the kitchen.
-- Returns the id of the line: p_id, or the one that was already waiting to be bought. A repeated call adds nothing.
create function public.add_shopping_item(p_id uuid, p_label text, p_note text default null, p_aisle text default 'other', p_store_id uuid default null) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare v_list uuid; v_label text := btrim(p_label); v_product public.products; o public.shopping_items;
begin
  perform private.lock_household();
  if exists (select 1 from public.shopping_items where id = p_id) then return p_id; end if;
  select id into v_list from public.shopping_lists where closed_at is null for update;
  if not found then raise exception 'no open list' using errcode = 'P0002'; end if;
  select p.* into v_product from public.products p where p.archived_at is null and (lower(p.name) = lower(v_label)
      or exists (select 1 from public.product_aliases a where a.product_id = p.id and a.alias = lower(v_label)))
    order by lower(p.name) = lower(v_label) desc, p.name, p.id limit 1;
  select * into o from public.shopping_items i where i.list_id = v_list and (i.product_id = v_product.id or (i.product_id is null and lower(i.label) = lower(v_label)))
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

-- Only hand-written lines, and only while nobody bought them. A food that the plan needs too stays as a planned line.
create function public.remove_shopping_item(p_item_id uuid) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  perform private.lock_household();
  delete from public.shopping_items where id = p_item_id and source = 'manual' and checked_at is null;
  if found then perform public.sync_shopping_list(); end if;
end $$;

-- Undo of close_shopping_list(). Refused if there is a newer list.
create function public.reopen_shopping_list(p_list_id uuid) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  perform private.lock_household();
  if exists (select 1 from public.shopping_lists where closed_at is null and id <> p_list_id) then raise exception 'there is a newer list' using errcode = 'P0001'; end if;
  update public.shopping_lists set closed_at = null where id = p_list_id;
  if not found then raise exception 'list not found' using errcode = 'P0002'; end if;
  perform public.sync_shopping_list();
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------------------------------------------------
revoke all on function private.keep_suggestions(uuid), private.stock_rows(uuid), private.put_stock_back(uuid, jsonb) from public;
grant execute on function private.keep_suggestions(uuid), private.stock_rows(uuid), private.put_stock_back(uuid, jsonb) to authenticated, service_role;
revoke all on function
  public.check_item(uuid, boolean, numeric, uuid, numeric, numeric, timestamptz), public.freeze_item(uuid, numeric), public.answer_check(uuid, boolean, uuid), public.undo_answer(jsonb, uuid),
  public.add_shopping_item(uuid, text, text, text, uuid), public.remove_shopping_item(uuid), public.reopen_shopping_list(uuid) from public, anon, authenticated;
grant execute on function
  public.check_item(uuid, boolean, numeric, uuid, numeric, numeric, timestamptz), public.freeze_item(uuid, numeric), public.answer_check(uuid, boolean, uuid), public.undo_answer(jsonb, uuid),
  public.add_shopping_item(uuid, text, text, text, uuid), public.remove_shopping_item(uuid), public.reopen_shopping_list(uuid) to authenticated, service_role;
