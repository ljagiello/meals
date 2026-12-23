-- Meals: taking back meals that were just planned.

-- Undo of "Plan more days" and of a dish put on an empty day: the new meals go away again. All or nothing.
-- p_meals = those meals as the phone showed them: [{id, recipe_id, title, date, slot}]. One that is gone already is fine.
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
    if not private.as_seen(m, x) then return 'changed_by_someone_else'; end if;
    v_ids := v_ids || m.id;
  end loop;
  perform private.put_back(u.id, null) from unnest(v_ids) u(id);       -- what a past meal took from the kitchen
  delete from public.planned_meals where id = any (v_ids);
  perform public.sync_shopping_list();
  return 'removed';
end $$;

revoke all on function public.remove_meals(jsonb) from public, anon, authenticated;
grant execute on function public.remove_meals(jsonb) to authenticated, service_role;

-- One person eats elsewhere. The same as in the schema, with one correction: a part leaves the plan only if nobody else has it on the plate.
-- Before, it was made smaller first and then compared with the plate of the person leaving, so the last person at the table lost the whole dinner.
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
      select c.id, greatest(c.cooked_g - o.grams, coalesce((select sum(x.grams) from public.portions x where x.planned_component_id = c.id and x.eater_id <> p_eater_id), 0)) as g
      from public.planned_components c join public.portions o on o.planned_component_id = c.id and o.eater_id = p_eater_id
      where c.planned_meal_id = p_meal_id and not c.cooked_g_measured),
    gone as (delete from public.planned_components c using rest where c.id = rest.id and rest.g <= 0)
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
