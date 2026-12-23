-- Meals: who eats counts when two phones change the same meal; taking back new meals; new portions for planned meals.

-- Is this still the meal the person was looking at? As in the schema, and with "eating" (ids) in p also: are the same people at the table?
-- The app sends it with every whole meal it writes. Before, another dish or an Undo brought back somebody the other phone had just marked as out.
create or replace function private.as_seen(m public.planned_meals, p jsonb) returns boolean
language sql stable set search_path = '' as $$
  select coalesce((p->>'date')::date = m.date and p->>'slot' = m.slot
                  and case when m.recipe_id is null then p->>'recipe_id' is null and p->>'title' = m.title else (p->>'recipe_id')::uuid = m.recipe_id end, false)
     and (not coalesce(p ? 'eating', false)
          or array(select x::uuid from jsonb_array_elements_text(p->'eating') x order by 1)
           = array(select e.eater_id from public.planned_meal_eaters e where e.planned_meal_id = m.id and e.status = 'eating' order by 1))
$$;

-- As in the schema, with two corrections: "saved a second time" also means the same people, and a leftover meal that gets another dish is taken off
-- the meal it came from before it is written, while its old amounts are still there to subtract.
create or replace function public.save_plan(p_meals jsonb) returns text
language plpgsql security invoker set search_path = '' as $$
declare x jsonb; m public.planned_meals; v_ids uuid[]; r record;
begin
  perform private.lock_household();
  select array_agg((e->>'id')::uuid) into v_ids from jsonb_array_elements(p_meals) e;
  for x in select * from jsonb_array_elements(p_meals) loop
    select * into m from public.planned_meals where id = (x->>'id')::uuid for update;
    if not found then continue; end if;
    if m.status = 'cooked' then return 'already_eaten'; end if;
    -- bringing a cancelled meal back must be meant: the phone has seen that it was cancelled
    if m.status = 'cancelled' and x->'expected'->>'status' is distinct from 'cancelled' then return 'cancelled'; end if;
    if not (private.as_seen(m, x->'expected')
            or private.as_seen(m, case when x->'expected' ? 'eating' then x || jsonb_build_object('eating',     -- the phone says who was at the table: then they count here too
                 (select coalesce(jsonb_agg(e->'eater_id'), '[]') from jsonb_array_elements(x->'eaters') e where coalesce(e->>'status', 'eating') = 'eating')) else x end)) then
      return 'changed_by_someone_else';
    end if;
  end loop;
  for r in select l.id from public.planned_meals l join jsonb_array_elements(p_meals) e on l.id = (e->>'id')::uuid
           where l.leftover_of is not null and l.status = 'planned'
             and ((e->>'leftover_of')::uuid is distinct from l.leftover_of or (e->>'recipe_id')::uuid is distinct from l.recipe_id) loop
    perform private.unlink_leftover(r.id);
  end loop;
  delete from public.planned_meal_eaters where planned_meal_id = any (v_ids);       -- so that two meals can trade places
  for x in select * from jsonb_array_elements(p_meals) loop perform private.write_planned_meal(x); end loop;
  -- Leftovers must be the same dish, eaten later. Otherwise the meal is cooked on its own.
  for r in select l.id from public.planned_meals l join public.planned_meals s on s.id = l.leftover_of
           where (l.id = any (v_ids) or s.id = any (v_ids)) and l.status = 'planned'
             and (l.recipe_id is distinct from s.recipe_id or (l.date, private.slot_order(l.slot)) <= (s.date, private.slot_order(s.slot))) loop
    perform private.unlink_leftover(r.id);
  end loop;
  perform public.sync_shopping_list();
  return 'saved';
end $$;

-- Undo of "Plan more days" and of a dish put on an empty day: the new meals go away again. All or nothing.
-- p_meals = those meals as the phone showed them: [{id, recipe_id, title, date, slot, eating}]. One that is gone already is fine.
-- A meal that was weighed, has a portion set by hand, or whose leftovers another meal is waiting for, stays.
-- Returns removed | changed_by_someone_else | cancelled | already_eaten. Anything but "removed" means that nothing was written.
create function public.remove_meals(p_meals jsonb) returns text
language plpgsql security invoker set search_path = '' as $$
declare x jsonb; m public.planned_meals; v_ids uuid[] := '{}';
begin
  perform private.lock_household();
  for x in select * from jsonb_array_elements(p_meals) loop
    select * into m from public.planned_meals where id = (x->>'id')::uuid for update;
    if not found then continue; end if;
    if m.status = 'cooked' or exists (select 1 from public.intake_meals i where i.planned_meal_id = m.id) then return 'already_eaten'; end if;
    if m.status = 'cancelled' then return 'cancelled'; end if;
    if not private.as_seen(m, x) or private.is_fixed(m.id) then return 'changed_by_someone_else'; end if;
    v_ids := v_ids || m.id;
  end loop;
  if exists (select 1 from public.planned_meals l where l.leftover_of = any (v_ids) and l.id <> all (v_ids) and l.status <> 'cancelled') then
    return 'changed_by_someone_else';
  end if;
  perform private.unlink_leftover(u.id) from unnest(v_ids) u(id);      -- the meal whose leftovers it was going to eat cooks less
  perform private.put_back(u.id, null) from unnest(v_ids) u(id);       -- what a past meal took from the kitchen
  delete from public.planned_meals where id = any (v_ids);
  perform public.sync_shopping_list();
  return 'removed';
end $$;

-- The amounts of this meal are a fact by now: the pot was weighed, or somebody set a portion by hand.
create function private.is_fixed(p_meal_id uuid) returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists (select 1 from public.planned_components c where c.planned_meal_id = p_meal_id and c.cooked_g_measured)
      or exists (select 1 from public.portions o where o.planned_meal_id = p_meal_id and o.is_locked)
$$;

-- New portions for planned meals, after new targets or a changed recipe. p_meals as for save_plan(), "expected" with "eating".
-- Nobody tapped on these meals, so nothing may come back or be overwritten that a phone changed meanwhile: the app reads them again and repeats.
-- All or nothing. Returns saved | changed_by_someone_else | cancelled | already_eaten
create function public.resize_meals(p_meals jsonb) returns text
language plpgsql security invoker set search_path = '' as $$
begin
  perform private.lock_household();
  if exists (select 1 from jsonb_array_elements(p_meals) x left join public.planned_meals m on m.id = (x->>'id')::uuid
             where m.id is null or m.leftover_of is distinct from (x->>'leftover_of')::uuid or private.is_fixed(m.id)) then
    return 'changed_by_someone_else';
  end if;
  return public.save_plan(p_meals);
end $$;

revoke all on function public.remove_meals(jsonb), public.resize_meals(jsonb), private.is_fixed(uuid) from public, anon, authenticated;
grant execute on function public.remove_meals(jsonb), public.resize_meals(jsonb), private.is_fixed(uuid) to authenticated, service_role;

-- One person eats elsewhere. The same as in the schema, with two corrections.
-- A part leaves the plan only if nobody else has it on the plate. Before, it was made smaller first and then compared with the plate of the
-- person leaving, so the last person at the table lost the whole dinner.
-- And if this meal eats the leftovers of another one, that one cooks less too, unless it is in the pot already.
-- Returns cancelled | changed_by_someone_else | already_eaten | not_found
create or replace function public.cancel_for_eater(p_meal_id uuid, p_expected jsonb, p_eater_id uuid, p_estimate jsonb default null) returns text
language plpgsql security invoker set search_path = '' as $$
declare m public.planned_meals; v_was text;
begin
  perform private.lock_household();
  select * into m from public.planned_meals where id = p_meal_id for update;
  if not found then return 'not_found'; end if;
  if m.status = 'cooked' then return 'already_eaten'; end if;
  if not private.as_seen(m, p_expected) then return 'changed_by_someone_else'; end if;
  select status into v_was from public.planned_meal_eaters where planned_meal_id = p_meal_id and eater_id = p_eater_id;
  if not found then return 'not_found'; end if;
  if v_was = 'eating' and not exists (select 1 from public.planned_meal_eaters where planned_meal_id = p_meal_id and eater_id <> p_eater_id and status = 'eating') then
    perform public.cancel_meal(p_meal_id, p_expected);
  elsif v_was = 'eating' then
    -- what is cooked now: less by this plate, but never less than the other plates; already weighed: it stays in the pot, as leftovers
    with rest as (
      select c.id, c.recipe_component_id, c.cooked_g as was,
             greatest(c.cooked_g - o.grams, coalesce((select sum(x.grams) from public.portions x where x.planned_component_id = c.id and x.eater_id <> p_eater_id), 0)) as g
      from public.planned_components c join public.portions o on o.planned_component_id = c.id and o.eater_id = p_eater_id
      where c.planned_meal_id = p_meal_id and not c.cooked_g_measured),
    gone as (delete from public.planned_components c using rest where c.id = rest.id and rest.g <= 0),
    source as (
      update public.planned_components c set batch_factor = c.batch_factor * n.g / c.cooked_g, cooked_g = n.g
      from (select s.id, greatest(s.cooked_g - (rest.was - rest.g), (select sum(x.grams) from public.portions x where x.planned_component_id = s.id), 5) as g
            from rest join public.planned_components s on s.planned_meal_id = m.leftover_of and s.recipe_component_id = rest.recipe_component_id
            join public.planned_meals sm on sm.id = s.planned_meal_id and sm.status = 'planned' and sm.date >= private.today()
            where not s.cooked_g_measured) n
      where c.id = n.id and n.g < c.cooked_g)
    update public.planned_components c set batch_factor = c.batch_factor * rest.g / c.cooked_g, cooked_g = rest.g from rest where c.id = rest.id and rest.g > 0;
    delete from public.portions where planned_meal_id = p_meal_id and eater_id = p_eater_id;
    delete from public.planned_boosters where planned_meal_id = p_meal_id and eater_id = p_eater_id;
  end if;
  update public.planned_meal_eaters set status = 'away', estimate = nullif(p_estimate, 'null'::jsonb)
    where planned_meal_id = p_meal_id and eater_id = p_eater_id;
  perform private.take_stock(p_meal_id);
  perform public.sync_shopping_list();
  return 'cancelled';
end $$;
