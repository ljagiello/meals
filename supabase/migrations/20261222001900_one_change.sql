-- One tap = one change: everything it writes to a meal is saved together or not at all, and never over something the phone has not seen.
-- Until now a tap could send up to four requests, and only the dish, the time and the people were compared. A weighed pot, or what somebody
-- else had just recorded, could be overwritten by an old screen or by Undo.

-- The change this transaction belongs to. change_meal() sets the id that comes from the phone; any other write gets a new one.
create function private.this_change() returns uuid
language plpgsql volatile set search_path = '' as $$
declare v text := nullif(current_setting('meals.change', true), '');
begin
  if v is null then
    v := gen_random_uuid()::text;
    perform set_config('meals.change', v, true);       -- until the end of the transaction
  end if;
  return v::uuid;
end $$;
revoke all on function private.this_change() from public, anon, authenticated;
grant execute on function private.this_change() to authenticated, service_role;

-- Which change wrote this meal (its parts, plates, people and records included), and which one wrote this record.
alter table public.planned_meals add column last_change uuid not null default private.this_change();
alter table public.intake_meals  add column last_change uuid not null default private.this_change();

create function private.mark_row() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.last_change := private.this_change();
  return new;
end $$;
-- Not for is_settled, cooked_at and updated_at: the end of a day and food taken from stock change nothing that a screen could overwrite.
create trigger planned_meals_mark before update of date, slot, recipe_id, leftover_of, title, status, is_pinned, extra_servings on public.planned_meals
  for each row execute function private.mark_row();
create trigger intake_meals_mark before update on public.intake_meals for each row execute function private.mark_row();

create function private.mark_meal() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare v uuid := private.this_change();
begin
  update public.planned_meals set last_change = v where id in (old.planned_meal_id, new.planned_meal_id) and last_change <> v;
  return null;
end $$;
-- Plates and sides never change alone: a weighed pot changes its part, everything else writes the people again.
create trigger planned_components_mark  after insert or update or delete on public.planned_components  for each row execute function private.mark_meal();
create trigger planned_meal_eaters_mark after insert or update or delete on public.planned_meal_eaters for each row execute function private.mark_meal();
create trigger intake_meals_mark_meal   after insert or update or delete on public.intake_meals        for each row execute function private.mark_meal();
revoke all on function private.mark_row(), private.mark_meal() from public, anon, authenticated;

-- Everything one tap does, in one transaction. The steps are the functions that exist already.
-- p_id    a new id for this change. The same change sent again, after a lost answer, is fine.
-- p_mine  the latest changes of this phone. What it wrote itself, it has seen; this is also how Undo finds its own change.
-- p_seen  [{id, change}] the meals this change may write or disturb, with their last_change as the phone loaded it. A step that names a meal
--         which is neither in here nor last written by this phone is refused: a new meal that arrives twice must not go over the other phone.
-- p_steps [{do, ...}] save {meals} | replace {expected, meal} | cancel {meal_id, expected} | leave {meal_id, expected, eater_id, estimate} | remove {meals}
--         record {meal_id, expected, entries} as for record_intake(). Parts are named by "position"; with "of" = the plate the phone saw, in
--         grams, the amount follows the plate as it is now. "at" = when a record that comes back was made: food counted after it stays as it is.
--         forget {meal_id, expected, entries: [{eater_id}]}: no record at all, the meal counts as it was planned
--         aside {meal_id, expected, entries: [{eater_id}]}: these records stay as they are. They only step aside while the meal is written,
--         because no other function writes a meal that somebody ate from.
--         dislike {id, eater_id, recipe_id, from_date, until_date} | undislike {id}
--         For one person, with "change" (of the meal, not null) and "was" (of that person's record, null = none), as the phone saw them, record and forget need
--         no p_seen: only that record has to be unchanged, so two people can say at the same moment what each of them ate.
-- Returns saved, or why nothing at all was written: changed_by_someone_else | cancelled | already_eaten | person_is_away | not_found
create function public.change_meal(p_id uuid, p_mine uuid[], p_seen jsonb, p_steps jsonb) returns text
language plpgsql security invoker set search_path = '' as $$
declare
  x jsonb; m public.planned_meals; r record;
  v_mine uuid[] := array_remove(p_mine || p_id, null);
  v_seen uuid[] := '{}'; v_aside jsonb := '[]';
  v_answer text; v_good text[]; v_known boolean;
begin
  perform private.lock_household();
  if exists (select 1 from public.planned_meals where last_change = p_id) then return 'saved'; end if;
  perform set_config('meals.change', p_id::text, true);
  begin        -- a refusal undoes the steps before it
    for x in select * from jsonb_array_elements(p_seen) loop
      select * into m from public.planned_meals where id = (x->>'id')::uuid for update;
      if not found then raise exception using errcode = 'P0011', message = 'not_found'; end if;
      if not coalesce(m.last_change = any (v_mine || (x->>'change')::uuid), false) then
        raise exception using errcode = 'P0011', message = case
          when m.status = 'cancelled' and x->>'status' <> 'cancelled' then 'cancelled'
          when m.status = 'cooked'    and x->>'status' <> 'cooked'    then 'already_eaten' else 'changed_by_someone_else' end;
      end if;
      v_seen := v_seen || m.id;
    end loop;

    for x in select * from jsonb_array_elements(p_steps) loop
      if (x->>'change' is null or x->>'do' not in ('record', 'forget')) and exists (
          select 1 from public.planned_meals p where p.id <> all (v_seen) and p.last_change <> all (v_mine) and p.id in (
            select (x->>'meal_id')::uuid union all select (x->'meal'->>'id')::uuid
            union all select (e->>'id')::uuid from jsonb_array_elements(coalesce(x->'meals', '[]')) e)) then
        raise exception using errcode = 'P0011', message = 'changed_by_someone_else';
      end if;
      case x->>'do'
      when 'save'    then v_answer := public.save_plan(x->'meals');                      v_good := '{saved}';
      when 'replace' then v_answer := public.replace_meal(x->'expected', x->'meal');     v_good := '{replaced,already}';
      when 'cancel'  then v_answer := public.cancel_meal((x->>'meal_id')::uuid, x->'expected'); v_good := '{cancelled}';
      when 'leave'   then
        v_answer := public.cancel_for_eater((x->>'meal_id')::uuid, x->'expected', (x->>'eater_id')::uuid, x->'estimate'); v_good := '{cancelled}';
      when 'remove'  then v_answer := public.remove_meals(x->'meals');                   v_good := '{removed}';
      when 'dislike' then
        insert into public.reactions (id, eater_id, recipe_id, reaction, from_date, until_date)
          values ((x->>'id')::uuid, (x->>'eater_id')::uuid, (x->>'recipe_id')::uuid, 'dislike', (x->>'from_date')::date, (x->>'until_date')::date)
          on conflict (id) do nothing;
        v_answer := 'saved'; v_good := '{saved}';
      when 'undislike' then
        delete from public.reactions where id = (x->>'id')::uuid;
        v_answer := 'saved'; v_good := '{saved}';
      when 'record', 'forget', 'aside' then
        select * into m from public.planned_meals where id = (x->>'meal_id')::uuid for update;
        if not found then raise exception using errcode = 'P0011', message = 'not_found'; end if;
        if exists (select 1 from jsonb_array_elements(x->'entries') e, jsonb_array_elements(coalesce(e->'items', '[]')) i
                   where i ? 'of' and coalesce((i->>'of')::numeric, 0) <= 0) then
          raise exception 'a part of nothing' using errcode = '22023';
        end if;
        v_known := x->>'change' is null or coalesce(m.last_change = any (v_mine || (x->>'change')::uuid), false);
        if not private.as_seen(m, x->'expected') or not v_known and exists (      -- grams of a plate that nobody knows mean nothing
            select 1 from jsonb_array_elements(x->'entries') e, jsonb_array_elements(coalesce(e->'items', '[]')) i where i ? 'position' and not i ? 'of')
          or not v_known and exists (
            select 1 from jsonb_array_elements(x->'entries') e
            left join public.intake_meals i on i.eater_id = (e->>'eater_id')::uuid and i.date = m.date and i.slot = m.slot
            where case when i.id is null then x->>'do' = 'record' and x->>'was' is not null
                       else not coalesce(i.last_change = any (v_mine || (x->>'was')::uuid), false) end) then
          raise exception using errcode = 'P0011', message = 'changed_by_someone_else';
        end if;
        if x->>'do' = 'record' then
          insert into public.intake_meals (eater_id, date, slot, status, planned_meal_id, created_at)
            select (e->>'eater_id')::uuid, m.date, m.slot, 'unknown', m.id, least((e->>'at')::timestamptz, now())
            from jsonb_array_elements(x->'entries') e where e->>'at' is not null
            on conflict (eater_id, date, slot) do nothing;
          -- A part that is gone gets the id of the meal, which is no part: then record_intake() refuses it.
          select public.record_intake(m.id, x->'expected', jsonb_agg(e.v || jsonb_build_object('items', (
              select coalesce(jsonb_agg(case when i.v ? 'position' then i.v - 'position' - 'of'
                  || jsonb_build_object('planned_component_id', coalesce(c.id, m.id),
                                        'grams', case when i.v ? 'of' then round((i.v->>'grams')::numeric * coalesce(o.grams, 0) / (i.v->>'of')::numeric, 1) else (i.v->>'grams')::numeric end)
                else i.v end order by i.o), '[]')
              from jsonb_array_elements(coalesce(e.v->'items', '[]')) with ordinality i(v, o)
              left join public.planned_components c on c.planned_meal_id = m.id and c.position = (i.v->>'position')::smallint
              left join public.portions o on o.planned_component_id = c.id and o.eater_id = (e.v->>'eater_id')::uuid)) order by e.o))
            into v_answer from jsonb_array_elements(x->'entries') with ordinality e(v, o);
          v_good := '{recorded}';
        elsif x->>'do' = 'aside' then
          select v_aside || coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'status', i.status)), '[]') into v_aside
            from public.intake_meals i join jsonb_array_elements(x->'entries') e on i.eater_id = (e->>'eater_id')::uuid
            where i.planned_meal_id = m.id and i.status <> 'unknown';
          update public.intake_meals set status = 'unknown' where id in (select (e->>'id')::uuid from jsonb_array_elements(v_aside) e);
          v_answer := 'aside'; v_good := '{aside}';
        else
          for r in select i.id from public.intake_meals i join jsonb_array_elements(x->'entries') e on i.eater_id = (e->>'eater_id')::uuid
                   where i.planned_meal_id = m.id loop
            perform private.put_back(null, r.id);
            delete from public.intake_meals where id = r.id;
          end loop;
          v_answer := 'forgotten'; v_good := '{forgotten}';
        end if;
        if v_answer = any (v_good) then
          -- Nobody says any more that they ate of the dish: it is a plan again.
          update public.planned_meals p set status = 'planned' where p.id = m.id and p.status = 'cooked'
            and not exists (select 1 from public.intake_meals i where i.planned_meal_id = p.id and i.status in ('as_planned', 'changed'));
          perform private.take_stock(m.id);
          -- The phone has not seen what else changed in this meal, so this must not look like its own change later.
          if not v_known then update public.planned_meals set last_change = gen_random_uuid() where id = m.id; end if;
        end if;
      else raise exception 'unknown step' using errcode = '22023';
      end case;
      if v_answer is null or v_answer <> all (v_good) then raise exception using errcode = 'P0011', message = coalesce(v_answer, 'changed_by_someone_else'); end if;
    end loop;

    for r in select i.id, i.eater_id, i.planned_meal_id, i.date, i.slot, e->>'status' as status
             from jsonb_array_elements(v_aside) e join public.intake_meals i on i.id = (e->>'id')::uuid and i.status = 'unknown' loop      -- said anew meanwhile: that counts
      if not exists (select 1 from public.planned_meals p where p.id = r.planned_meal_id and p.date = r.date and p.slot = r.slot)
        or r.status in ('as_planned', 'changed') and not exists (
          select 1 from public.planned_meal_eaters pe where pe.planned_meal_id = r.planned_meal_id and pe.eater_id = r.eater_id and pe.status = 'eating') then
        raise exception using errcode = 'P0011', message = 'changed_by_someone_else';
      end if;
      update public.intake_meals set status = r.status where id = r.id;
      if r.status in ('as_planned', 'changed') then update public.planned_meals set status = 'cooked' where id = r.planned_meal_id and status = 'planned'; end if;
      perform private.take_stock(r.planned_meal_id);
    end loop;

    -- Nobody says any more that they ate it: the time goes too, or food counted since would not be used when it is eaten after all.
    for r in update public.planned_meals set cooked_at = null where cooked_at is not null and status <> 'cooked' returning id loop
      perform private.take_stock(r.id);
    end loop;
  exception when sqlstate 'P0011' then
    return sqlerrm;
  end;
  perform public.sync_shopping_list();
  return 'saved';
end $$;
revoke all on function public.change_meal(uuid, uuid[], jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.change_meal(uuid, uuid[], jsonb, jsonb) to authenticated, service_role;
