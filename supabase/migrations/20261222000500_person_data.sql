-- Export and delete one person's data. Written against data-model's schema of 22 December, 00:06. RLS applies: a stranger gets null or 0.
create function public.export_eater(p_eater uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('exported_at', now(), 'person', to_jsonb(e),
    'targets',   (select coalesce(jsonb_agg(to_jsonb(t) order by t.effective_from), '[]') from public.eater_targets t where t.eater_id = e.id),
    'usual_meals', (select coalesce(jsonb_agg(to_jsonb(u) order by u.effective_from, u.weekday, u.slot), '[]') from public.usual_meals u where u.eater_id = e.id),
    'ratings',   (select coalesce(jsonb_agg(to_jsonb(r)), '[]') from public.recipe_ratings r where r.eater_id = e.id),
    'reactions', (select coalesce(jsonb_agg(to_jsonb(r)), '[]') from public.reactions r where r.eater_id = e.id),
    'planned',   (select coalesce(jsonb_agg(to_jsonb(m) || jsonb_build_object(
                    'portions', (select coalesce(jsonb_agg(to_jsonb(p)), '[]') from public.portions p where p.planned_meal_id = m.planned_meal_id and p.eater_id = e.id),
                    'boosters', (select coalesce(jsonb_agg(to_jsonb(b)), '[]') from public.planned_boosters b where b.planned_meal_id = m.planned_meal_id and b.eater_id = e.id)
                  ) order by m.date, m.slot), '[]') from public.planned_meal_eaters m where m.eater_id = e.id),
    -- past meals nobody recorded, exactly as the app shows them: assumed, not written down. day_slots covers 367 days per call
    'assumed',   (select coalesce(jsonb_agg(to_jsonb(d) - 'eater_id' order by d.date, d.slot), '[]')
                  from (select least((select min(m.date) from public.planned_meal_eaters m where m.eater_id = e.id),
                                     (select min(u.effective_from) from public.usual_meals u where u.eater_id = e.id)) as first, private.today() - 1 as last) r
                  cross join lateral generate_series(0, r.last - r.first, 366) k
                  cross join lateral public.day_slots(r.first + k, least(r.first + k + 365, r.last), e.id) d
                  where d.intake_meal_id is null and d.state <> 'none'),
    'eaten',     (select coalesce(jsonb_agg(to_jsonb(i) || jsonb_build_object(
                    'items', (select coalesce(jsonb_agg(to_jsonb(x) order by x.position), '[]') from public.intake_items x where x.intake_meal_id = i.id)
                  ) order by i.date, i.slot), '[]') from public.intake_meals i where i.eater_id = e.id))
  from public.eaters e where e.id = p_eater
$$;

-- Targets stay: they are settings. Usual meals stay from p_before on, but no longer reach further back,
-- because a past day without a record shows the usual guess, and deleted days would fill up again.
-- Past days only: today's and future plans stay, whatever date is passed. Returns the number of eaten meals removed.
create function public.delete_eater_history(p_eater uuid, p_before date) returns bigint
language plpgsql security invoker set search_path = '' as $$
declare v_before date := least(p_before, private.today()); v_count bigint;
begin
  if p_before is null then raise exception 'delete_eater_history needs a date' using errcode = '22004'; end if;   -- least() ignores null and would delete everything
  perform public.settle_past_meals();       -- first take past meals from the stock: once the rows are gone, nobody seems to have eaten them
  delete from public.planned_meal_eaters where eater_id = p_eater and date < v_before;   -- portions and extras go with it
  delete from public.intake_meals where eater_id = p_eater and date < v_before;          -- items go with it
  get diagnostics v_count = row_count;      -- must directly follow the delete above
  delete from public.usual_meals u where u.eater_id = p_eater and u.effective_from < v_before and exists (
    select 1 from public.usual_meals n where n.eater_id = u.eater_id and n.weekday = u.weekday and n.slot = u.slot
      and n.effective_from > u.effective_from and n.effective_from <= v_before);
  update public.usual_meals set effective_from = v_before where eater_id = p_eater and effective_from < v_before;
  return v_count;
end $$;

revoke all on function public.export_eater(uuid), public.delete_eater_history(uuid, date) from public, anon, authenticated;
grant execute on function public.export_eater(uuid), public.delete_eater_history(uuid, date) to authenticated;
