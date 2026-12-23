-- DECISIONS.md 14a: the one household. Migration, runs last. Its time zone is the column default, and a trigger adds the four stores.
-- Safe to run twice. Adults are added later by snippet B; names and targets are entered in the app.
insert into public.households (name)
select 'Home' where not exists (select 1 from public.households);
