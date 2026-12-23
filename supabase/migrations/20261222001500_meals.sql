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
