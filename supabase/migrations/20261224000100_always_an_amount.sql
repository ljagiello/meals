-- At home always says how much. "It is there", said without an amount, means one usual pack: a guess with a number, and the plan relies on it no more than before.
--
-- stock_items.at_least_g now also stands beside an amount in grams. Then the amount is a guess that nobody counted, and at_least_g is what the plan may rely on.
-- Only food whose pack size nobody knows has no amount at all; the app asks "How much?".

comment on column public.stock_items.at_least_g is 'What is surely there while nobody has counted. Beside an amount: that amount is a guess. Alone: nobody knows how much; null = half a pack. Meals lower it, never below zero';

-- How far a meal lowered at_least_g, so that taking the meal back restores it exactly.
alter table public.stock_uses add column lowered_g numeric(9,1) not null default 0 check (lowered_g >= 0);

-- As before; a guess that nobody counted keeps its own lower bound and has no upper one, and used up by calculation is not the same as nearly empty.
create or replace view public.stock_amounts with (security_invoker = true) as
select s.id, s.household_id, s.product_id, s.location, s.is_rough, s.needs_check, s.last_seen_at, s.counted_at, x.est_g,
       greatest(case when x.est_g is null or s.level is not null then x.at_least when s.is_rough then coalesce(s.at_least_g, 0.7 * x.est_g) else x.est_g end, 0) as low_g,
       case when s.level = 'full' then x.pack when s.level = 'half' then 0.7 * x.pack when s.level = 'low' then 0.25 * x.pack
            when s.is_rough then case when s.at_least_g is null then 1.3 * x.est_g end else x.est_g end as high_g,       -- null = no upper bound known
       s.level = 'low' or (x.est_g > 0 and x.est_g <= 0.2 * x.pack and s.at_least_g is distinct from 0) as is_low,
       s.needs_check or (x.est_g is null and x.at_least <= 0) or (x.est_g > 0 and coalesce(s.at_least_g, 1) <= 0)
         or s.last_seen_at < now() - case s.location when 'fridge' then interval '7 days' else interval '60 days' end as is_stale
from public.stock_items s
join public.products p on p.id = s.product_id
cross join lateral (select coalesce(s.pack_g, p.pack_g) as pack, private.amount_g(s.amount, s.unit, s.level, p.piece_g, coalesce(s.pack_g, p.pack_g)) as est_g,
                           private.floor_g(s.at_least_g, s.level, coalesce(s.pack_g, p.pack_g)) as at_least) x;

-- Food that is there without an amount becomes one usual pack. Without a pack size it stays as it is.
create function private.assume_pack(p_products uuid[]) returns void
language sql security invoker set search_path = '' as $$
  update public.stock_items s set amount = coalesce(s.pack_g, p.pack_g), unit = 'g', is_rough = true, at_least_g = round(coalesce(s.pack_g, p.pack_g) / 2, 1)
    from public.products p where p.id = s.product_id and s.product_id = any (p_products) and s.amount is null and s.level is null and coalesce(s.pack_g, p.pack_g) is not null
$$;
revoke all on function private.assume_pack(uuid[]) from public;
grant execute on function private.assume_pack(uuid[]) to authenticated, service_role;

-- Add or take grams at one place. Keeps pieces as pieces. Returns what really changed; an amount never goes below zero.
-- p_rough true = a meal, false = a purchase, its untick, or a move to the freezer. p_seen false = food goes back on paper (a corrected record), nobody looked at it.
create or replace function private.change_stock(p_product uuid, p_location text, p_delta numeric, p_rough boolean, p_seen boolean default true) returns numeric
language plpgsql security invoker set search_path = '' as $$
declare r public.stock_items; v_est numeric; v_new numeric; v_unit_g numeric; v_pack numeric; v_guess boolean; v_sure numeric;
begin
  if p_delta > 0 then
    insert into public.stock_items (product_id, location, amount, unit, is_rough) values (p_product, p_location, 0, 'g', false) on conflict (product_id, location) do nothing;
  end if;
  select * into r from public.stock_items where product_id = p_product and location = p_location for update;
  if not found then return 0; end if;
  select est_g into v_est from public.stock_amounts where id = r.id;
  select coalesce(r.pack_g, p.pack_g), case r.unit when 'piece' then p.piece_g when 'pack' then coalesce(r.pack_g, p.pack_g) end into v_pack, v_unit_g
    from public.products p where p.id = p_product;
  if v_est is null then
    if p_delta > 0 and p_seen and r.amount is null then                  -- bought on top of what nobody counted: now there is a number, at least this much
      v_sure := round(coalesce(r.at_least_g, 0) + p_delta, 1);
      update public.stock_items set amount = v_sure, unit = 'g', level = null, is_rough = true, at_least_g = v_sure, needs_check = false, last_seen_at = now() where id = r.id;
    elsif p_delta < 0 or p_seen then                                     -- only the lower bound moves
      update public.stock_items set at_least_g = greatest(private.floor_g(r.at_least_g, r.level, v_pack) + p_delta, 0), level = nullif(nullif(r.level, 'full'), 'half'),
          needs_check = r.needs_check and p_delta <= 0, last_seen_at = case when p_delta > 0 then now() else r.last_seen_at end
        where id = r.id;
    end if;
    return p_delta;
  end if;
  v_guess := r.at_least_g is not null;
  -- a meal that needs more than a guess says nothing about what is really left: a little stays, and "Still there?" asks
  v_new := greatest(v_est + p_delta, case when v_guess and p_rough and p_delta < 0 then least(v_est, coalesce(0.1 * v_pack, 30)) else 0 end);
  if v_guess and v_new = 0 and v_pack is null then                       -- a purchase was taken back: again nobody knows how much is there
    update public.stock_items set amount = null, unit = null, level = null, is_rough = true, at_least_g = null where id = r.id;
    return -v_est;
  end if;
  update public.stock_items set
    amount = v_new / coalesce(v_unit_g, 1), unit = case when v_unit_g is null then 'g' else r.unit end, level = null,
    is_rough = p_rough or (v_est > 0 and r.is_rough),
    at_least_g = case when v_guess and v_new > 0 then greatest(r.at_least_g + case when p_delta > 0 and not p_seen then 0 else p_delta end, 0) end,
    needs_check = r.needs_check and (p_delta <= 0 or not p_seen),
    last_seen_at = case when p_delta > 0 and p_seen then now() else r.last_seen_at end,
    counted_at = case when p_delta > 0 and p_seen and v_est = 0 then now() else r.counted_at end
  where id = r.id;
  return v_new - v_est;
end $$;

-- Take an amount from fridge, then cupboard, then freezer, and remember it. Food counted after the meal is left alone: the count already knows about it.
-- Food without an amount answers for all that is left to take; what it really lost is only the lower bound.
create or replace function private.use_stock(p_meal uuid, p_intake uuid, p_product uuid, p_grams numeric, p_at timestamptz) returns void
language plpgsql security invoker set search_path = '' as $$
declare v_left numeric := p_grams; v_taken numeric; v_sure numeric; v_lowered numeric; r record;
begin
  for r in select s.id, s.location, a.est_g is null as is_open, coalesce(s.at_least_g, case when a.est_g is null then private.floor_g(null, s.level, coalesce(s.pack_g, p.pack_g)) end) as sure
           from public.stock_items s join public.stock_amounts a on a.id = s.id join public.products p on p.id = s.product_id
           where s.product_id = p_product and s.counted_at <= p_at order by array_position('{fridge,cupboard,freezer}'::text[], s.location) loop
    exit when v_left <= 0;
    v_taken := -private.change_stock(p_product, r.location, -v_left, true);
    select s.at_least_g into v_sure from public.stock_items s where s.id = r.id;
    v_lowered := greatest(coalesce(r.sure - v_sure, 0), 0);
    insert into public.stock_uses as u (planned_meal_id, intake_meal_id, product_id, location, taken_g, lowered_g, used_at)
      values (p_meal, p_intake, p_product, r.location, case when r.is_open then v_lowered else v_taken end, v_lowered, p_at)
      on conflict (planned_meal_id, intake_meal_id, product_id, location) do update set taken_g = u.taken_g + excluded.taken_g, lowered_g = u.lowered_g + excluded.lowered_g;
    v_left := v_left - v_taken;
  end loop;
end $$;

-- Give it back, unless the food was counted since: then the count is the truth.
create or replace function private.put_back(p_meal uuid, p_intake uuid) returns void
language plpgsql security invoker set search_path = '' as $$
declare u record;
begin
  for u in delete from public.stock_uses where planned_meal_id = p_meal or intake_meal_id = p_intake returning * loop
    if exists (select 1 from public.stock_items s where s.product_id = u.product_id and s.location = u.location and s.counted_at <= u.used_at) then
      if u.taken_g > 0 then perform private.change_stock(u.product_id, u.location, u.taken_g, true, false); end if;
      if u.lowered_g > 0 then
        update public.stock_items set at_least_g = at_least_g + u.lowered_g where product_id = u.product_id and location = u.location and at_least_g is not null;
      end if;
    end if;
  end loop;
end $$;

-- A scan or a correction: this product is at this place. Anything not mentioned stays as it was: not in the photo is not gone.
-- Without an amount it is there: an amount known from before stays, otherwise it is one usual pack, a guess. The same product twice in one call: the higher count,
-- never the sum, because two photos may show the same pack. needs_check = start as "look first".
-- p: [{product_id, location, amount, unit, level, pack_g, is_rough, needs_check, is_staple}]; is_staple null = unchanged
create or replace function public.set_stock(p jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  perform private.lock_household();
  perform public.settle_past_meals();
  update public.products pr set is_staple = r.is_staple from jsonb_to_recordset(p) r(product_id uuid, is_staple boolean) where pr.id = r.product_id and pr.is_staple <> r.is_staple;
  insert into public.stock_items as s (product_id, location, amount, unit, level, pack_g, is_rough, needs_check)
    select distinct on (r.product_id, r.location) r.product_id, r.location, r.amount, r.unit, r.level, r.pack_g, coalesce(r.is_rough, true), coalesce(r.needs_check, false)
    from jsonb_to_recordset(p) r(product_id uuid, location text, amount numeric, unit text, level text, pack_g numeric, is_rough boolean, needs_check boolean)
    join public.products pr on pr.id = r.product_id
    order by r.product_id, r.location, private.amount_g(r.amount, r.unit, r.level, pr.piece_g, coalesce(r.pack_g, pr.pack_g)) desc nulls last, r.amount desc nulls last
  on conflict (product_id, location) do update set
    amount = excluded.amount, unit = excluded.unit, level = excluded.level, pack_g = coalesce(excluded.pack_g, s.pack_g), is_rough = excluded.is_rough, at_least_g = null,
    needs_check = excluded.needs_check, last_seen_at = now(), counted_at = now()
    where num_nonnulls(excluded.amount, excluded.level) = 1 or s.amount = 0 or (s.amount is null and s.level is null)
      or s.at_least_g <= 0;                                              -- a guess that meals used up, and there it is
  perform private.assume_pack(array(select r.product_id from jsonb_to_recordset(p) r(product_id uuid)));
  -- seen again without an amount: what was known stays, only the date is new
  update public.stock_items s set last_seen_at = now(), needs_check = coalesce(r.needs_check, false)
    from jsonb_to_recordset(p) r(product_id uuid, location text, needs_check boolean)
    where s.product_id = r.product_id and s.location = r.location and s.last_seen_at < now();
  perform public.sync_shopping_list();
end $$;

-- As before; "I already have this" without a fitting amount is a guess with a number: the packs that the line showed, and the plan may rely on what it needs.
create or replace function public.answer_check(p_item_id uuid, p_enough boolean, p_id uuid default null) returns jsonb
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
    -- "enough" is not a number: a counted amount that fits stays
    update public.stock_items set needs_check = false, last_seen_at = now(), counted_at = now(), is_rough = is_rough and v_need = 0
      where product_id = i.product_id and location = v_loc and v_est >= v_need and not v_low and at_least_g is null and (level is null or v_need = 0);
    if not found then
      update public.stock_items s set needs_check = false, last_seen_at = now(), counted_at = now(), level = null, is_rough = true,
          amount = x.amount, unit = case when x.amount is not null then 'g' end, at_least_g = nullif(greatest(v_need, coalesce(round(x.pack / 2, 1), 0)), 0)
        from (select coalesce(o.pack_g, p.pack_g) as pack,
                     nullif(greatest(case when v_need > 0 or coalesce(o.pack_g, p.pack_g) is not null then private.buy_g(v_need, coalesce(o.pack_g, p.pack_g)) else 0 end,
                                     case when o.level is null and not v_low then coalesce(v_est, 0) else 0 end), 0) as amount
              from public.stock_items o join public.products p on p.id = o.product_id where o.product_id = i.product_id and o.location = v_loc) x
        where s.product_id = i.product_id and s.location = v_loc;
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

-- Bought, and nobody said how much: one usual pack on top of what is there. Without a pack size nobody knows how much is there now, but what was there still is.
create function private.add_some(p_product uuid, p_location text, p_pack_g numeric) returns void
language plpgsql security invoker set search_path = '' as $$
declare v_est numeric; v_low numeric;
begin
  select a.est_g, a.low_g into v_est, v_low from public.stock_amounts a where a.product_id = p_product and a.location = p_location;
  insert into public.stock_items (product_id, location) values (p_product, p_location) on conflict (product_id, location) do nothing;
  update public.stock_items set needs_check = false, last_seen_at = now(), counted_at = now(), level = null, is_rough = true,
      amount = coalesce(v_est, 0) + p_pack_g, unit = case when p_pack_g is not null then 'g' end,
      at_least_g = case when p_pack_g is null then nullif(v_low, 0) else round(coalesce(v_low, 0) + p_pack_g / 2, 1) end
    where product_id = p_product and location = p_location;
end $$;
revoke all on function private.add_some(uuid, text, numeric) from public;
grant execute on function private.add_some(uuid, text, numeric) to authenticated, service_role;

-- As before, but for the last branch: a tick without a size.
create or replace function public.check_item(p_item_id uuid, p_checked boolean, p_bought_g numeric default null, p_store_id uuid default null,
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
  elsif p_checked and i.checked_at is null then                                          -- bought, size unknown: one more pack
    update public.shopping_items set stock_before = private.stock_rows(i.product_id) where id = i.id;
    perform private.add_some(i.product_id, v_loc, coalesce(p_pack_g, v_pack));
  end if;
  if p_checked and v_store is not null then
    insert into public.product_stores as ps (product_id, store_id, pack_g, last_used_at) values (i.product_id, v_store, p_pack_g, now())
    on conflict (product_id, store_id) do update set last_used_at = now(), pack_g = coalesce(excluded.pack_g, ps.pack_g);
  end if;
  -- after the tick, so that the line cannot vanish under the finger. A late tick on a finished list changes what the open one has to buy
  if v_settled > 0 or exists (select 1 from public.shopping_lists l where l.id = i.list_id and l.closed_at is not null) then perform public.sync_shopping_list(); end if;
end $$;

-- What is there now without an amount. What meals took since is known: at_least_g started at half a pack.
create temporary table was_open as
  select s.id, s.product_id, s.location, s.counted_at, x.pack, x.half, x.sure,
         case when x.pack is null then case when x.sure > x.half then x.sure end                                       -- more than the stand-in: "I already have this"
              when x.sure >= x.half then private.buy_g(x.sure, x.pack)
              else greatest(x.sure + x.pack / 2, 0.1 * x.pack) end as amount
  from public.stock_items s join public.products p on p.id = s.product_id
  cross join lateral (select coalesce(s.pack_g, p.pack_g) as pack, coalesce(s.pack_g, p.pack_g, 500) / 2 as half,
                             private.floor_g(s.at_least_g, null, coalesce(s.pack_g, p.pack_g)) as sure) x
  where s.amount is null and s.level is null;
-- taken_g becomes what the row really lost
update public.stock_uses u set lowered_g = round(u.taken_g * x.lowered / x.taken, 1), taken_g = round(u.taken_g * x.lost / x.taken, 1)
  from (select o.id, o.product_id, o.location, o.counted_at, sum(t.taken_g) as taken, greatest(o.half - greatest(o.sure, 0), 0) as lowered,
               greatest(case when o.pack is null then o.half - greatest(o.sure, 0) else o.pack - o.amount end, 0) as lost
        from was_open o join public.stock_uses t on t.product_id = o.product_id and t.location = o.location and t.used_at >= o.counted_at
        group by o.id, o.product_id, o.location, o.counted_at, o.half, o.sure, o.pack, o.amount having sum(t.taken_g) > 0) x
  where u.product_id = x.product_id and u.location = x.location and u.used_at >= x.counted_at;
update public.stock_items s set amount = o.amount, unit = case when o.amount is not null then 'g' end, is_rough = true,
    at_least_g = case when o.amount is null and s.at_least_g is null then null else round(greatest(o.sure, 0), 1) end
  from was_open o where o.id = s.id;
drop table was_open;
