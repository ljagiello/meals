-- Two people change one recipe at the same time: whoever saves an older version is refused. A question about an amount outlives Save.
-- And a weight is taken back in one request.

-- Changes with save_recipe() and with nothing else, so removing a recipe, weighing its pot or new values of a food refuse nobody's changes.
alter table public.recipes add column version uuid not null default gen_random_uuid();

-- "How many?" is still open. Without it a main ingredient that nobody gave an amount looks like salt: "to_taste", and the plates are too small.
alter table public.recipe_ingredients add column amount_open boolean not null default false check (not amount_open or grams is null);

-- Insert or replace a recipe with its components and ingredients in one transaction. p is RecipeInput in snake_case, and from the editor also
--   seen_version: the version these changes started from; null = a new recipe
--   version:      made on the phone, one for all changes until they are saved
-- P0010 = somebody else has changed it since, nothing is written. The same changes sent again, after a lost answer, carry the version that is
-- already stored and pass. Without seen_version nothing is checked: imports and the starter recipes.
create or replace function public.save_recipe(p jsonb, p_recipe_id uuid default null) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid := coalesce(p_recipe_id, (p->>'id')::uuid, gen_random_uuid());   -- a new recipe gets its id from the client
  c jsonb; v_component uuid; c_pos int := 0; v_version uuid; v_weight numeric;
begin
  select version into v_version from public.recipes where id = v_id for update;   -- of two saves at once, the second waits here and sees the first
  if found and p ? 'seen_version' and v_version is distinct from (p->>'seen_version')::uuid and v_version is distinct from (p->>'version')::uuid then
    raise exception 'the recipe has changed since' using errcode = 'P0010';
  end if;
  insert into public.recipes (id, title, servings, import_id)
  values (v_id, p->>'title', (p->>'servings')::numeric, (p->>'import_id')::uuid) on conflict (id) do nothing;
  update public.recipes set
    title = p->>'title', short_title = p->>'short_title', servings = (p->>'servings')::numeric, total_minutes = (p->>'total_minutes')::smallint,
    slots = array(select jsonb_array_elements_text(p->'slots')),
    tags  = array(select jsonb_array_elements_text(coalesce(p->'tags', '[]'))),
    steps = coalesce(nullif(p->'steps', 'null'::jsonb), '[]'),
    source_type = coalesce(p->>'source_type', 'manual'), source_url = p->>'source_url', source_site = p->>'source_site',
    stated_nutrition = nullif(nullif(p->'stated_per_serving', '[]'::jsonb), 'null'::jsonb), photo_id = (p->>'photo_id')::uuid,
    version = coalesce((p->>'version')::uuid, gen_random_uuid())
  where id = v_id;
  if not found then raise exception 'recipe not found' using errcode = 'P0002'; end if;

  -- Parts keep their id, so planned meals stay linked to the right one after an edit, a removal or a reorder.
  -- A planned meal whose part was removed keeps its own copy and is no longer refreshed.
  delete from public.recipe_components where recipe_id = v_id
    and id not in (select (x->>'id')::uuid from jsonb_array_elements(p->'components') x where x->>'id' is not null);
  for c in select * from jsonb_array_elements(p->'components') loop
    v_weight := (c->>'cooked_weight_g')::numeric;
    if p ? 'seen_version' then
      -- Nobody weighs in the editor. While a part is made of the same food, the weight of its pot stays, also one from a minute ago.
      select rc.cooked_weight_g into v_weight from public.recipe_components rc
      where rc.id = (c->>'id')::uuid and rc.recipe_id = v_id
        and (select jsonb_agg(jsonb_build_array(i.product_id, i.grams) order by i.position) from public.recipe_ingredients i where i.component_id = rc.id)
            = (select jsonb_agg(jsonb_build_array(i->>'product_id', (i->>'grams')::numeric(8,2)) order by o) from jsonb_array_elements(c->'ingredients') with ordinality as t(i, o));
      if not found then v_weight := (c->>'cooked_weight_g')::numeric; end if;
    end if;
    insert into public.recipe_components as rc (id, recipe_id, position, name, role, cooked_weight_g)
    values (coalesce((c->>'id')::uuid, gen_random_uuid()), v_id, c_pos, c->>'name', c->>'role', v_weight)
    on conflict (id) do update
      set position = excluded.position, name = excluded.name, role = excluded.role, cooked_weight_g = excluded.cooked_weight_g
      where rc.recipe_id = v_id
    returning id into v_component;
    if v_component is null then raise exception 'component belongs to another recipe' using errcode = 'P0002'; end if;
    delete from public.recipe_ingredients where component_id = v_component;
    insert into public.recipe_ingredients (component_id, position, product_id, grams, quantity, unit, grams_source, preparation, optional, amount_open)
    select v_component, (o - 1)::smallint, (i->>'product_id')::uuid, (i->>'grams')::numeric, (i->>'quantity')::numeric, i->>'unit',
           coalesce(i->>'grams_source', 'exact'), i->>'preparation', coalesce((i->>'optional')::boolean, false),
           coalesce((i->>'amount_open')::boolean, false)
    from jsonb_array_elements(c->'ingredients') with ordinality as t(i, o);
    c_pos := c_pos + 1;
  end loop;
  return v_id;
end $$;

-- Takes back one weigh_component(): the pot, the plates and what the recipe remembers. p_was: {cooked_g, is_weighed, remembered_g} as they were.
-- The meal counts as weighed again only if it was before, so a changed recipe can still give it new plates. Safe to repeat.
create function public.undo_weight(p_planned_component_id uuid, p_was jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  perform public.weigh_component(p_planned_component_id, (p_was->>'cooked_g')::numeric, false);
  update public.planned_components set cooked_g_measured = coalesce((p_was->>'is_weighed')::boolean, false) where id = p_planned_component_id;
  update public.recipe_components rc set cooked_weight_g = (p_was->>'remembered_g')::numeric
    from public.planned_components pc where pc.id = p_planned_component_id and rc.id = pc.recipe_component_id;
end $$;
revoke all on function public.undo_weight(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.undo_weight(uuid, jsonb) to authenticated;
