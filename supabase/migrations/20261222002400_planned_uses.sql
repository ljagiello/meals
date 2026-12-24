-- Which planned meal takes which food: for "To buy" on a dish, and for "what is this for" on the shopping list.
-- The same meals and grams as private.home_check(), one row per meal and food. What is at home of it: src/domain/needs.ts.
create view public.planned_uses with (security_invoker = true) as
  with taken as (
    select m.id as planned_meal_id, i.product_id, i.grams * c.batch_factor / p.usable_fraction as grams, i.amount_open as is_open, i.optional as is_optional, false as is_side
    from public.planned_meals m
    join public.planned_components c on c.planned_meal_id = m.id
    join public.recipe_ingredients i on i.component_id = c.recipe_component_id
    join public.products p on p.id = i.product_id
    where m.status = 'planned' and m.leftover_of is null                                  -- leftovers are cooked with the meal before
      and exists (select 1 from public.planned_meal_eaters e where e.planned_meal_id = m.id and e.status = 'eating'
                  and not exists (select 1 from public.intake_meals r where r.eater_id = e.eater_id and r.date = e.date and r.slot = e.slot))
    union all
    select m.id, b.product_id, b.grams / p.usable_fraction, false, false, true
    from public.planned_boosters b join public.planned_meals m on m.id = b.planned_meal_id join public.products p on p.id = b.product_id
    where m.status = 'planned' and not exists (select 1 from public.intake_meals r where r.eater_id = b.eater_id and r.date = m.date and r.slot = m.slot)
  )
  select m.household_id, m.id as planned_meal_id, m.date, m.slot, m.recipe_id, coalesce(r.short_title, m.title) as dish,
         p.id as product_id, p.name, p.aisle, p.kcal, p.is_staple,
         sum(t.grams) as grams,                                                            -- as bought, with peel and core. Null = to taste, unless is_open
         bool_or(t.is_open) as is_open, bool_and(t.is_optional) as is_optional, bool_and(t.is_side) as is_side
  from taken t
  join public.planned_meals m on m.id = t.planned_meal_id
  join public.products p on p.id = t.product_id
  left join public.recipes r on r.id = m.recipe_id
  where m.date >= (select private.today()) and not p.never_buy and p.archived_at is null
  group by m.id, r.id, p.id;
revoke all on public.planned_uses from public, anon, authenticated;
grant select on public.planned_uses to authenticated, service_role;
