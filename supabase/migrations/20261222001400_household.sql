-- Setup and the Household page: how big a usual meal elsewhere is, which person an account belongs to, the order of the shops.

-- The numbers of a small or big meal need that person's calorie target, and somebody without a target has none yet. So the size
-- itself is kept, and the numbers follow when a target is entered. No size and no numbers = a normal meal.
alter table public.usual_meals add column size text check (size in ('small', 'normal', 'big')),
  add check (size is null or is_away);

-- Small and big: x 0.7 and x 1.5 of the normal meal. Same numbers as guessMeal() in plan.ts. No target yet = null.
create function private.sized_meal(p_eater_id uuid, p_date date, p_slot text, p_size text) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('name', initcap(p_size) || ' meal', 'source', 'size', 'missing_count', 0,
                            'kcal_low', round(k * 0.75, -1), 'kcal', round(k, -1), 'kcal_high', round(k * 1.25, -1),
                            'protein_low', round(k * 0.75 * 0.10 / 4), 'protein_g', round(k * 0.15 / 4), 'protein_high', round(k * 1.25 * 0.20 / 4))
  from (select t.kcal_target * case p_slot when 'breakfast' then 0.25 when 'lunch' then 0.35 else 0.40 end
                             * case p_size when 'small' then 0.7 when 'big' then 1.5 end as k
        from public.eater_targets t where t.eater_id = p_eater_id and t.effective_from <= p_date order by t.effective_from desc limit 1) x
  where k is not null
$$;

-- As before, and each meal may have a size: [{weekday, slot, size}] or [{weekday, slot, estimate}].
create or replace function public.set_usual_meals(p_eater_id uuid, p jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  perform private.lock_household();
  if not exists (select 1 from public.eaters where id = p_eater_id) then raise exception 'person not found' using errcode = 'P0002'; end if;
  delete from public.usual_meals where eater_id = p_eater_id and effective_from >= private.today();
  insert into public.usual_meals (eater_id, weekday, slot, effective_from, is_away, size, estimate)
    select p_eater_id, a.weekday, a.slot, private.today(), true, a.size,
           coalesce(nullif(a.estimate, 'null'::jsonb), private.sized_meal(p_eater_id, private.today(), a.slot, a.size))
    from jsonb_to_recordset(p) a(weekday smallint, slot text, size text, estimate jsonb);
  insert into public.usual_meals (eater_id, weekday, slot, effective_from, is_away)          -- the others eat with us again
    select distinct p_eater_id, u.weekday, u.slot, private.today(), false from public.usual_meals u where u.eater_id = p_eater_id
  on conflict do nothing;
end $$;

-- A new target changes what a small or big meal means, from that day on. Earlier days keep the guess they had.
create function private.resize_usual_meals() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.usual_meals (household_id, eater_id, weekday, slot, effective_from, is_away, size, estimate)
    select new.household_id, u.eater_id, u.weekday, u.slot, new.effective_from, true, u.size, private.sized_meal(u.eater_id, new.effective_from, u.slot, u.size)
    from (select distinct on (x.weekday, x.slot) x.* from public.usual_meals x
          where x.eater_id = new.eater_id and x.effective_from <= new.effective_from order by x.weekday, x.slot, x.effective_from desc) u
    where u.is_away and u.size in ('small', 'big')
  on conflict (eater_id, weekday, slot, effective_from) do update set estimate = excluded.estimate;
  return null;
end $$;
create trigger eater_targets_resize after insert or update of kcal_target on public.eater_targets
  for each row execute function private.resize_usual_meals();

-- "Which one are you?" An account is one person at most, so choosing another name lets go of the first.
-- Returns saved | already | taken (the other account is that person) | not_found
create function public.link_me(p_eater_id uuid) returns text
language plpgsql security invoker set search_path = '' as $$
declare v_user uuid;
begin
  perform private.lock_household();
  select user_id into v_user from public.eaters where id = p_eater_id;
  if not found then return 'not_found'; end if;
  if v_user = auth.uid() then return 'already'; end if;
  if v_user is not null then return 'taken'; end if;
  update public.eaters set user_id = null where user_id = auth.uid();
  update public.eaters set user_id = auth.uid() where id = p_eater_id;
  return 'saved';
end $$;

-- The shops in the order given. A shop that is not in the list, because the other phone just added it, comes last.
create function public.order_stores(p_ids uuid[]) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  perform private.lock_household();
  update public.stores s set position = n.position
  from (select id, row_number() over (order by array_position(p_ids, id), position, name) as position from public.stores) n
  where n.id = s.id and s.position <> n.position;
end $$;

revoke all on function private.sized_meal(uuid, date, text, text), private.resize_usual_meals(),
  public.link_me(uuid), public.order_stores(uuid[]) from public, anon, authenticated;
grant execute on function private.sized_meal(uuid, date, text, text),
  public.link_me(uuid), public.order_stores(uuid[]) to authenticated, service_role;
