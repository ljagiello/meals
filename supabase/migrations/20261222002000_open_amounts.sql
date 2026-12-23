-- The shopping list and food whose amount nobody knows yet (recipe_ingredients.amount_open): it never makes one up, and never leaves the food out.

-- Food that a coming meal in p_dates needs without anybody knowing how much. The same meals as "uses" in private.home_check().
create function private.open_foods(p_dates date[]) returns setof uuid
language sql stable security invoker set search_path = '' as $$
  select distinct i.product_id
  from public.planned_meals m
  join public.planned_components pc on pc.planned_meal_id = m.id
  join public.recipe_ingredients i on i.component_id = pc.recipe_component_id
  where i.amount_open and m.status = 'planned' and m.leftover_of is null and m.date >= (select private.today()) and m.date = any (p_dates)
    and exists (select 1 from public.planned_meal_eaters e where e.planned_meal_id = m.id and e.status = 'eating'
                and not exists (select 1 from public.intake_meals r where r.eater_id = e.eater_id and r.date = e.date and r.slot = e.slot))
$$;
revoke all on function private.open_foods(date[]) from public;
grant execute on function private.open_foods(date[]) to authenticated, service_role;

-- As before; food that was never recorded and has an open amount is something to buy, not "a pinch of something". And it asks for the day once,
-- not for every ingredient of every planned meal: that took most of the time of create_shopping_list().
create or replace function private.home_check(p_dates date[])
returns table (product_id uuid, name text, aisle text, need_g numeric, have_g numeric, reserved_g numeric, short_g numeric, state text, source text, last_seen_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  with uses as (
    select i.product_id, i.grams * pc.batch_factor as g, m.date
    from public.planned_meals m
    join public.planned_components pc on pc.planned_meal_id = m.id
    join public.recipe_ingredients i on i.component_id = pc.recipe_component_id
    where m.status = 'planned' and m.leftover_of is null
      -- still open for somebody; if everyone recorded something else, this meal was not cooked
      and exists (select 1 from public.planned_meal_eaters e where e.planned_meal_id = m.id and e.status = 'eating'
                  and not exists (select 1 from public.intake_meals r where r.eater_id = e.eater_id and r.date = e.date and r.slot = e.slot))
    union all
    select b.product_id, b.grams, m.date from public.planned_boosters b join public.planned_meals m on m.id = b.planned_meal_id
    where m.status = 'planned' and not exists (select 1 from public.intake_meals r where r.eater_id = b.eater_id and r.date = m.date and r.slot = m.slot)
  ), stock as (
    select s.product_id, sum(s.est_g) as est, sum(s.low_g) filter (where not s.is_stale) as low,
           case when bool_or(s.high_g is null) then null else sum(s.high_g) end as high,
           bool_or(s.est_g is null or s.est_g > 0) as any_left, bool_and(s.is_low) filter (where s.est_g is distinct from 0) as is_low,
           bool_and(s.is_stale) filter (where s.est_g is distinct from 0) as is_stale, max(s.last_seen_at) as seen
    from public.stock_amounts s group by s.product_id
  ), need as (
    select u.product_id, bool_or(u.date >= (select private.today()) and u.date = any (p_dates)) as planned,
           coalesce(sum(u.g) filter (where u.date >= (select private.today()) and u.date = any (p_dates)), 0) as g,
           coalesce(sum(u.g) filter (where u.date >= (select private.today()) and u.date <> all (p_dates) and u.date < (select max(d) from unnest(p_dates) d)), 0) as before_g
    from uses u group by u.product_id
  ), joined as (
    select p.id, p.name, p.aisle, coalesce(n.planned, false) as planned, p.is_staple, coalesce(n.g, 0) / p.usable_fraction as g, coalesce(n.before_g, 0) / p.usable_fraction as before_g,
           case when s.est is not null then greatest(s.est - coalesce(n.before_g, 0) / p.usable_fraction, 0) end as est,      -- greatest() alone would turn unknown into 0
           greatest(coalesce(s.low, 0) - coalesce(n.before_g, 0) / p.usable_fraction, 0) as low,
           greatest(s.high - coalesce(n.before_g, 0) / p.usable_fraction, 0) as high, s.high is null as open_ended,
           s.product_id is not null as recorded, p.id in (select private.open_foods(p_dates)) as is_open, coalesce(s.any_left, false) as any_left, coalesce(s.is_low, false) as is_low, coalesce(s.is_stale, false) as is_stale, s.seen
    from public.products p left join need n on n.product_id = p.id left join stock s on s.product_id = p.id
    where not p.never_buy and p.archived_at is null and (n.planned or p.is_staple)
  ), judged as (
    select j.*, case
        when not j.recorded then case when j.is_staple or (j.g = 0 and not j.is_open) then 'check' else 'missing' end   -- never recorded: a staple or a pinch of something is probably there
        when not j.any_left then 'missing'
        when j.g > 0 and not j.open_ended and j.high < 0.95 * j.g then 'missing'
        when j.is_staple and j.is_low then 'missing'
        when j.g > 0 and j.low < 0.95 * j.g then 'check'
        when j.is_stale then 'check'
        else 'have' end as st
    from joined j
  )
  select id, name, aisle, round(g, 1), round(est, 1), round(before_g, 1),
         case when st = 'have' then 0 when st = 'missing' then round(greatest(g - coalesce(est, 0), 0), 1) when open_ended then round(g, 1) else round(greatest(g - low, 0), 1) end, st,
         case when planned then 'plan' else 'staple' end, seen
  from judged
$$;

-- As in the first file, with one more step: a suggestion stays what it was. Without it, one move or tick changed "where similar things are bought"
-- and with it the shop of other lines, while somebody was reading them. New at the end: before_g, frozen_g, location, closed_at, amount_open.
-- With amount_open, need_g is only what is known, often 0.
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
), unknown as materialized (
  select l.id as list_id, f.product_id from public.shopping_lists l cross join lateral private.open_foods(l.dates) f(product_id) where l.closed_at is null
)
select i.id, i.household_id, i.list_id, i.source, i.state, i.product_id, i.label, i.aisle, st.id as store_id, i.need_g, i.bought_g, i.note, i.checked_at, i.checked_by, i.updated_at,
       st.name as store_name, st.position as store_position, o.store_id is null as is_suggested_store, coalesce(ps.pack_g, p.pack_g) as pack_g, p.piece_g, p.density_g_per_ml,
       -- false on a ticked line = "bought, not needed now": every meal that wanted it was cancelled or replaced
       i.source <> 'plan' or exists (
         select 1 from public.planned_meals m
         left join public.planned_components c on c.planned_meal_id = m.id left join public.recipe_ingredients ri on ri.component_id = c.recipe_component_id
         left join public.planned_boosters b on b.planned_meal_id = m.id
         where m.status <> 'cancelled' and m.date = any (l.dates) and i.product_id in (ri.product_id, b.product_id)) as is_needed,
       i.before_g, i.frozen_g, p.location, l.closed_at, exists (select 1 from unknown u where u.list_id = i.list_id and u.product_id = i.product_id) as amount_open
from public.shopping_items i
join public.shopping_lists l on l.id = i.list_id
join own o on o.id = i.id
left join longest lo on lo.list_id = i.list_id
left join public.products p on p.id = i.product_id
left join public.stores st on st.id = coalesce(o.store_id, i.suggested_store_id, o.similar_id, lo.store_id, (select f.id from public.stores f where f.household_id = i.household_id order by f.position, f.name limit 1))
left join public.product_stores ps on ps.product_id = i.product_id and ps.store_id = st.id;

-- As in the first file; new lines keep the shop suggested for them now, and food that is at home and has an open amount is asked for once: "maybe at home".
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
      -- some is there, but nobody knows whether it is enough: ask once per list
      or (x.product_id in (select private.open_foods(v_list.dates))
          and not exists (select 1 from jsonb_each(v_list.answers) a where a.value->>'product_id' = x.product_id::text))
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
