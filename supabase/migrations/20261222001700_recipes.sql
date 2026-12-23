-- Two people change one recipe at the same time: whoever saves an older version is refused. A question about an amount outlives Save.
-- And the weight of a pot: a slip changes nothing for good, and nobody overwrites or takes back what the other phone weighed since.

-- Changes with save_recipe() and with nothing else, so removing a recipe, weighing its pot or new values of a food refuse nobody's changes.
alter table public.recipes add column version uuid not null default gen_random_uuid();

-- "How many?" is still open. Without it a main ingredient that nobody gave an amount looks like salt: "to_taste", and the plates are too small.
alter table public.recipe_ingredients add column amount_open boolean not null default false check (not amount_open or grams is null);

-- Insert or replace a recipe with its components and ingredients in one transaction. p is RecipeInput in snake_case, and from the editor also
--   seen_version: the version these changes started from; null = a new recipe
--   version:      made on the phone, one for all changes until they are saved
--   new_foods:    [ProductInput] typed in with the recipe. They are saved with it, or not at all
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
  for c in select * from jsonb_array_elements(coalesce(p->'new_foods', '[]')) loop perform public.save_product(c); end loop;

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

-- The plates and the numbers per 100 g keep their decimals; the screens round. Rounded at every weighing, 2000 g, 20 g by mistake and 2000 g again
-- gave other plates than before. As many digits before the point as until now: what does not fit is refused.
alter table public.portions alter column grams type numeric(16,10);
alter table public.planned_components alter column kcal type numeric(14,10), alter column protein_g type numeric(13,10), alter column carbs_g type numeric(13,10),
  alter column fat_g type numeric(13,10), alter column fiber_g type numeric(13,10);

-- The pot was weighed. Everyone keeps their share and macros; only the grams on the scale change.
-- p_seen_g: the weight on the phone's screen. P0010 = the pot has another one by now, nothing is written. Left out, nothing is compared.
-- The same weight sent again, after a lost answer, is fine.
drop function public.weigh_component(uuid, numeric, boolean);
create function public.weigh_component(p_planned_component_id uuid, p_cooked_g numeric, p_remember boolean default true, p_seen_g numeric default null) returns void
language plpgsql security invoker set search_path = '' as $$
declare c public.planned_components; v_g numeric := round(p_cooked_g, 1); f numeric;       -- as the column keeps it
begin
  perform private.lock_household();
  select * into c from public.planned_components where id = p_planned_component_id for update;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
  if c.cooked_g <> round(p_seen_g, 1) and not (c.cooked_g_measured and c.cooked_g = v_g) then
    raise exception 'the pot was weighed since' using errcode = 'P0010';
  end if;
  f := v_g / c.cooked_g;
  update public.planned_components set cooked_g = v_g, cooked_g_measured = true, kcal = kcal / f, protein_g = protein_g / f,
    carbs_g = carbs_g / f, fat_g = fat_g / f, fiber_g = fiber_g / f where id = c.id;
  update public.portions set grams = grams * f where planned_component_id = c.id;
  update public.planned_meals set updated_at = now() where id = c.planned_meal_id;      -- Realtime watches this table: the other phone fetches again
  if p_remember then
    update public.recipe_components set cooked_weight_g = v_g / c.batch_factor where id = c.recipe_component_id;
  end if;
end $$;

-- Takes back one weigh_component(): the pot, the plates and what the recipe remembers. p_was: {cooked_g, is_weighed, remembered_g} as they were,
-- and set_g, the weight that is taken back. P0010 = the pot has another one by now, nothing is written. Safe to repeat.
-- The meal counts as weighed again only if it was before, so a changed recipe can still give it new plates.
create function public.undo_weight(p_planned_component_id uuid, p_was jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  c public.planned_components;
  v_was numeric := round((p_was->>'cooked_g')::numeric, 1); v_weighed boolean := coalesce((p_was->>'is_weighed')::boolean, false); v_set numeric;
begin
  perform private.lock_household();
  select * into c from public.planned_components where id = p_planned_component_id for update;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
  if c.cooked_g = v_was and c.cooked_g_measured = v_weighed then return; end if;       -- taken back already, only the answer got lost
  v_set := coalesce(round((p_was->>'set_g')::numeric, 1), c.cooked_g);
  if c.cooked_g <> v_set or not c.cooked_g_measured then raise exception 'the pot was weighed since' using errcode = 'P0010'; end if;
  perform public.weigh_component(c.id, v_was, false);
  update public.planned_components set cooked_g_measured = v_weighed where id = c.id;
  update public.recipe_components set cooked_weight_g = (p_was->>'remembered_g')::numeric
    where id = c.recipe_component_id and cooked_weight_g = round(v_set / c.batch_factor, 1);     -- not what a later meal taught it
end $$;
revoke all on function public.weigh_component(uuid, numeric, boolean, numeric), public.undo_weight(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.weigh_component(uuid, numeric, boolean, numeric), public.undo_weight(uuid, jsonb) to authenticated;
