-- Live updates that only the household can hear.
-- Until now two phones listened to the tables themselves (Postgres Changes). Anybody with the publishable key can do that too: signed out they
-- got every change as an empty event with the name of the table, and deleted rows reach every listener, because Realtime has no row left to check.
-- Now the database itself sends "this table changed" to a private topic of the household, and the policy below decides who may listen to it.
-- A message carries the name of the table and nothing else. The app answers it by fetching again.

-- One message per transaction, household and table: a saved plan writes hundreds of rows. Realtime delivers it after the commit, and not at all
-- if the transaction fails. security definer, because nobody who is signed in may write messages; realtime.send() turns any error
-- into a warning, so a change is saved even if it cannot be announced.
create function private.announce_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_household uuid := case when tg_op = 'DELETE' then old.household_id else new.household_id end;
  v_message   text := v_household || ' ' || tg_table_name || ';';
  v_sent      text := coalesce(current_setting('meals.announced', true), '');   -- empty again after the transaction
begin
  if position(v_message in v_sent) = 0 then
    perform set_config('meals.announced', v_sent || v_message, true);
    perform realtime.send(jsonb_build_object('table', tg_table_name), 'change', 'household:' || v_household, true);
  end if;
  return null;
end $$;
revoke all on function private.announce_change() from public, anon, authenticated;

-- What two phones look at together. LiveTable in src/lib/live-query.tsx has the same list.
do $$
declare t text;
begin
  foreach t in array array['shopping_items', 'shopping_lists', 'shopping_visits', 'planned_meals', 'planned_meal_eaters', 'intake_meals', 'stock_items'] loop
    execute format('create trigger announce_change after insert or update or delete on public.%I for each row execute function private.announce_change()', t);
  end loop;
end $$;

-- Who may listen. There is no policy for sending, so no phone can.
create policy "members hear their household" on realtime.messages for select to authenticated
  using (extension = 'broadcast'
         and (select realtime.topic()) in (select 'household:' || h from private.my_household_ids() h));

-- Nothing is left to hear in a public channel, whatever "Allow public access" in the dashboard says.
do $$
declare t text;
begin
  for t in select tablename from pg_catalog.pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' loop
    execute format('alter publication supabase_realtime drop table public.%I', t);
  end loop;
end $$;
