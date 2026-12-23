-- The Nutrition page: which foods a person's protein came from, and new targets from a date on.

-- Protein per person and food for the days p_from to p_to. It splits exactly what day_slots() counts, so it adds up to day_totals().
-- kind:
--   food        a product: eaten as such, as a side, or as an ingredient. A part of a dish ("Stew") is divided over its ingredients
--   dish        cannot be divided: numbers somebody typed in, or a part whose recipe has changed since. name is what it was called
--   elsewhere   a guess: a meal eaten elsewhere, or a planned meal without a recipe. No name
-- How much protein a part gave is the copy made when it was planned or recorded. Only its division over the ingredients follows today's recipe.
create function public.protein_sources(p_from date, p_to date, p_eater_id uuid default null)
returns table (eater_id uuid, kind text, product_id uuid, name text, protein_g numeric)
language sql stable security invoker set search_path = '' as $$
  with counted as (
    select s.eater_id, s.planned_meal_id, s.intake_meal_id, s.protein_g, s.is_estimate,
           -- a record without any numbers does not say what was eaten: day_slots() then counts a normal meal
           exists (select 1 from public.intake_items x where x.intake_meal_id = s.intake_meal_id and x.kcal is not null) as has_items
    from public.day_slots(p_from, p_to, p_eater_id) s
    where s.protein_g > 0
  ), pieces as (
    -- recorded
    select c.eater_id, case when x.kind = 'estimate' and x.source <> 'typed' then 'elsewhere' when x.product_id is not null then 'food' else 'dish' end as kind,
           x.product_id, x.name, x.protein_g, part.recipe_component_id
    from counted c
    join public.intake_items x on x.intake_meal_id = c.intake_meal_id
    left join lateral (
      select pc.recipe_component_id from public.intake_meals i join public.planned_components pc on pc.planned_meal_id = i.planned_meal_id
      where i.id = x.intake_meal_id and x.kind = 'part' and pc.name = x.name order by pc.position limit 1
    ) part on true
    where c.has_items and x.protein_g > 0
    union all
    -- counts as planned: the plate, and the sides
    select c.eater_id, 'dish', null, pc.name, o.grams * pc.protein_g / 100, pc.recipe_component_id
    from counted c
    join public.portions o on o.planned_meal_id = c.planned_meal_id and o.eater_id = c.eater_id
    join public.planned_components pc on pc.id = o.planned_component_id
    where c.intake_meal_id is null and not c.is_estimate
    union all
    select c.eater_id, 'food', b.product_id, null, b.grams * b.protein_g / 100, null
    from counted c
    join public.planned_boosters b on b.planned_meal_id = c.planned_meal_id and b.eater_id = c.eater_id
    where c.intake_meal_id is null and not c.is_estimate
    union all
    select c.eater_id, 'elsewhere', null, null, c.protein_g, null
    from counted c
    where c.is_estimate and not c.has_items
  ), foods as (
    select p.eater_id, case when i.product_id is not null then 'food' else p.kind end as kind, coalesce(i.product_id, p.product_id) as product_id,
           case when i.product_id is null and p.kind = 'dish' then p.name end as name, p.protein_g * coalesce(i.share, 1) as protein_g
    from pieces p
    left join lateral (
      select x.product_id, x.g / sum(x.g) over () as share
      from (select ri.product_id, sum(ri.grams * pr.protein_g) as g
            from public.recipe_ingredients ri join public.products pr on pr.id = ri.product_id
            where ri.component_id = p.recipe_component_id group by ri.product_id) x
      where x.g > 0
    ) i on true
  )
  select f.eater_id, f.kind, f.product_id, coalesce(max(pr.name), f.name), sum(f.protein_g)
  from foods f left join public.products pr on pr.id = f.product_id
  where f.protein_g > 0
  group by f.eater_id, f.kind, f.product_id, f.name
  order by f.eater_id, sum(f.protein_g) desc, 4
$$;

-- How much food without nutrition was in what a person ate: what the numbers of day_slots() leave out. One row per meal that had some.
-- grams: raw, as in the recipe. null = nobody can tell: a typed meal with an unknown word, or a recipe that changed since.
-- A plate keeps how many ingredients had no nutrition, not which. They are the ones without nutrition now, then the heaviest of those
-- that changed since that day: a label added later does not reach the numbers of past days, so its food is still missing there.
create function public.missing_food(p_from date, p_to date, p_eater_id uuid default null)
returns table (eater_id uuid, date date, slot text, grams numeric)
language sql stable security invoker set search_path = '' as $$
  with counted as (
    select s.eater_id, s.date, s.slot, s.planned_meal_id, s.intake_meal_id, s.is_estimate,
           exists (select 1 from public.intake_items x where x.intake_meal_id = s.intake_meal_id and x.kcal is not null) as has_items
    from public.day_slots(p_from, p_to, p_eater_id) s
    where s.kcal is not null and s.missing_count > 0
  ), parts as (
    -- recorded, then as planned. of_recipe: how much of the whole recipe one gram on the plate is
    select c.eater_id, c.date, c.slot, x.grams, x.missing_count, part.recipe_component_id, part.of_recipe
    from counted c
    join public.intake_items x on x.intake_meal_id = c.intake_meal_id and x.kind = 'part' and x.missing_count > 0
    left join lateral (
      select pc.recipe_component_id, pc.batch_factor / pc.cooked_g as of_recipe
      from public.intake_meals i join public.planned_components pc on pc.planned_meal_id = i.planned_meal_id
      where i.id = x.intake_meal_id and pc.name = x.name order by pc.position limit 1
    ) part on true
    where c.has_items
    union all
    select c.eater_id, c.date, c.slot, o.grams, pc.missing_count, pc.recipe_component_id, pc.batch_factor / pc.cooked_g
    from counted c
    join public.portions o on o.planned_meal_id = c.planned_meal_id and o.eater_id = c.eater_id
    join public.planned_components pc on pc.id = o.planned_component_id and pc.missing_count > 0
    where c.intake_meal_id is null and not c.is_estimate
  ), pieces as (
    select p.eater_id, p.date, p.slot, case when i.found = p.missing_count then i.grams * p.of_recipe * p.grams end as grams
    from parts p
    cross join lateral (
      select count(*) as found, coalesce(sum(x.grams), 0) as grams
      from (select ri.grams
            from public.recipe_ingredients ri join public.products pr on pr.id = ri.product_id
            where ri.component_id = p.recipe_component_id and (pr.nutrition_source = 'missing' or private.local_date(pr.updated_at) >= p.date)
            order by pr.nutrition_source = 'missing' desc, ri.grams desc nulls last
            limit p.missing_count) x
    ) i
    union all
    -- food on top, and sides
    select c.eater_id, c.date, c.slot, x.grams
    from counted c
    join public.intake_items x on x.intake_meal_id = c.intake_meal_id and x.kind = 'extra' and (x.kcal is null or x.protein_g is null or x.missing_count > 0)
    where c.has_items
    union all
    select c.eater_id, c.date, c.slot, b.grams
    from counted c
    join public.planned_boosters b on b.planned_meal_id = c.planned_meal_id and b.eater_id = c.eater_id
    join public.products pr on pr.id = b.product_id and pr.kcal is null
    where c.intake_meal_id is null and not c.is_estimate
    union all
    -- guesses with words that no table knows
    select c.eater_id, c.date, c.slot, null
    from counted c
    where case when c.has_items then exists (select 1 from public.intake_items x where x.intake_meal_id = c.intake_meal_id and x.kind = 'estimate'
                                             and (x.kcal is null or x.protein_g is null or x.missing_count > 0))
               else c.is_estimate end
  )
  select p.eater_id, p.date, p.slot, case when count(p.grams) = count(*) then sum(p.grams) end
  from pieces p
  group by p.eater_id, p.date, p.slot
$$;

-- New targets from p_from on, for one or more people: all or nothing. They replace what was set for later days; earlier days keep theirs.
-- p: [{eater_id, kcal_min, kcal_target, kcal_max, protein_g, carbs_g, fat_g, fiber_g, review_on}]
create function public.set_targets(p_from date, p jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  perform private.lock_household();
  if p_from is null or p_from < private.today() then raise exception 'past days keep their targets' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_array_elements(p) x where not exists (select 1 from public.eaters e where e.id = (x->>'eater_id')::uuid)) then
    raise exception 'person not found' using errcode = 'P0002';
  end if;
  delete from public.eater_targets t where t.effective_from >= p_from and t.eater_id in (select (x->>'eater_id')::uuid from jsonb_array_elements(p) x);
  insert into public.eater_targets (eater_id, effective_from, kcal_min, kcal_target, kcal_max, protein_g, carbs_g, fat_g, fiber_g, review_on)
    select t.eater_id, p_from, t.kcal_min, t.kcal_target, t.kcal_max, t.protein_g, t.carbs_g, t.fat_g, t.fiber_g, t.review_on
    from jsonb_to_recordset(p) t(eater_id uuid, kcal_min numeric, kcal_target numeric, kcal_max numeric, protein_g numeric, carbs_g numeric, fat_g numeric, fiber_g numeric, review_on date);
  -- A small or big usual meal elsewhere that was worked out for a later target, now gone, follows the new one.
  update public.usual_meals u set estimate = private.sized_meal(u.eater_id, u.effective_from, u.slot, u.size)
    where u.effective_from > p_from and u.is_away and u.size in ('small', 'big') and u.eater_id in (select (x->>'eater_id')::uuid from jsonb_array_elements(p) x);
end $$;

revoke all on function public.protein_sources(date, date, uuid), public.missing_food(date, date, uuid), public.set_targets(date, jsonb) from public, anon, authenticated;
grant execute on function public.protein_sources(date, date, uuid), public.missing_food(date, date, uuid), public.set_targets(date, jsonb) to authenticated, service_role;
