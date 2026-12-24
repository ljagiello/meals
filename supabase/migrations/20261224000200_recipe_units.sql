-- Recipes in grams or in pounds and ounces: only how the app shows them. What is saved stays as it was written.
alter table public.households add column recipe_units text not null default 'metric' check (recipe_units in ('metric', 'us'));
grant update (recipe_units) on public.households to authenticated;
