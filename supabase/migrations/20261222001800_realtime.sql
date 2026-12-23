-- Live updates that only the household can hear.
-- Until now two phones listened to the tables themselves (Postgres Changes). Anybody with the publishable key can do that too: signed out they
-- got every change as an empty event with the name of the table, and deleted rows reach every listener, because Realtime has no row left to check.
-- Now the database itself sends "this table changed" to a private topic of the household, and the policy below decides who may listen to it.
-- A message carries the name of the table and nothing else. The app answers it by fetching again.

-- One message per transaction, household and table: a saved plan writes hundreds of rows. Realtime delivers it after the commit, and not at all
-- if the transaction fails. A change that cannot be announced is saved all the same: the other phone sees it when it comes back to the app.
-- security definer, against the rule of this project: nobody who is signed in may write messages, or any phone could send them.
create function private.announce_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_household uuid;
  v_message   text;
begin
  foreach v_household in array array[old.household_id, new.household_id] loop   -- one of them is empty when a row is new or deleted
    v_message := v_household || ' ' || tg_table_name || ';';
    continue when v_household is null or position(v_message in coalesce(current_setting('meals.announced', true), '')) > 0;
    perform set_config('meals.announced', coalesce(current_setting('meals.announced', true), '') || v_message, true);   -- empty again after the transaction
    begin
      perform realtime.send(jsonb_build_object('table', tg_table_name), 'change', 'household:' || v_household, true);
    exception when others then
      raise warning 'A change of % was not announced: %', tg_table_name, sqlerrm;
    end;
  end loop;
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

-- Who may listen: to the topic that was asked for, and only if it is the own household. There is no policy for sending, so no phone can.
create policy "members hear their household" on realtime.messages for select to authenticated
  using (extension = 'broadcast'
         and topic = (select realtime.topic())
         and topic in (select 'household:' || h from private.my_household_ids() h));

-- Nothing is left to hear in a public channel, whatever "Allow public access" in the dashboard says.
do $$
declare t text;
begin
  for t in select tablename from pg_catalog.pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' loop
    execute format('alter publication supabase_realtime drop table public.%I', t);
  end loop;
end $$;
