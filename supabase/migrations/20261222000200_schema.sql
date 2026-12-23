-- meals: database schema (Postgres 15+; runs unchanged on Supabase, and on PGlite with shim.sql).
-- Conventions
--   * Weights are grams. Nutrition is per 100 g of the product in its own state (raw, as sold, drained).
--   * carbs_g excludes fiber. sodium_mg is stored; salt (g) = sodium_mg * 2.5 / 1000 is display only.
--   * A plan is simply the planned meals of the coming days. Slots are breakfast, lunch and dinner.
--   * Planned (planned_meals, portions) and eaten (intake_meals, intake_items) are separate. Neither rewrites the other.
--   * Dates are plain local dates of the household. Changing households.timezone never moves an existing row.
--   * "Unknown" is never zero: a meal nobody recorded has no numbers, and the day says so.
--   * One household. household_id exists on every table so that every policy is the same one-line rule.
--   * Functions set a target state. Calling one twice, or from two phones at once, gives the same result as calling it once.

create schema if not exists private;

-- ---------------------------------------------------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------------------------------------------------

create table public.households (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (length(name) between 1 and 80),
  timezone      text not null default 'America/Los_Angeles',
  cooldown_days smallint not null default 14 check (cooldown_days between 0 and 90),
  created_at    timestamptz not null default now()
);

create table public.household_members (
  household_id uuid not null references public.households (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (household_id, user_id)
);
create index household_members_user_id_idx on public.household_members (user_id);

-- Security definer: reads the membership table as its owner, so policies on that table do not recurse.
create function private.my_household_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select household_id from public.household_members where user_id = (select auth.uid())
$$;

-- Column default, so the client never has to send household_id.
create function private.my_household_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select household_id from public.household_members where user_id = (select auth.uid()) order by created_at limit 1
$$;

create function private.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- An unknown time zone name would break every "today", so it is refused when written.
create function private.check_timezone() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform now() at time zone new.timezone;
  return new;
end $$;
create trigger households_timezone before insert or update of timezone on public.households for each row execute function private.check_timezone();

create function private.local_date(p timestamptz) returns date
language sql stable security definer set search_path = '' as $$
  select (p at time zone h.timezone)::date from public.households h where h.id = private.my_household_id()
$$;
create function private.today() returns date
language sql stable set search_path = '' as $$ select private.local_date(now()) $$;

create function private.slot_order(p text) returns int
language sql immutable parallel safe set search_path = '' as $$ select array_position('{breakfast,lunch,dinner}'::text[], p) $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Eaters and targets
-- ---------------------------------------------------------------------------------------------------------------------

create table public.eaters (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null default private.my_household_id() references public.households (id) on delete cascade,
  name         text not null check (length(name) between 1 and 40),   -- a nickname is enough
  user_id      uuid unique references auth.users (id) on delete set null,
  -- range: aim inside kcal_min..kcal_max.  floor: kcal_min is a hard minimum, there is no maximum and no "over" state.
  target_mode  text not null default 'range' check (target_mode in ('range', 'floor')),
  position     smallint not null default 0,
  is_active    boolean not null default true
);
create index eaters_household_id_idx on public.eaters (household_id);

-- Versioned by date: past days keep the targets they were planned with. No weight, height or birth date anywhere.
create table public.eater_targets (
  eater_id       uuid not null references public.eaters (id) on delete cascade,
  effective_from date not null,
  household_id   uuid not null default private.my_household_id() references public.households (id) on delete cascade,
  kcal_min       numeric(6,1) not null check (kcal_min between 800 and 6000),
  kcal_target    numeric(6,1) not null,
  kcal_max       numeric(6,1),
  protein_g      numeric(5,1) not null check (protein_g between 10 and 400),
  carbs_g        numeric(5,1) check (carbs_g between 0 and 1000),
  fat_g          numeric(5,1) check (fat_g between 0 and 400),
  fiber_g        numeric(5,1) check (fiber_g between 0 and 100),
  review_on      date,   -- "look at these numbers again", e.g. when a reference age group changes
  primary key (eater_id, effective_from),
  check (kcal_target >= kcal_min and (kcal_max is null or kcal_max >= kcal_target))
);
create index eater_targets_household_id_idx on public.eater_targets (household_id);

-- A rough guess for a meal eaten elsewhere. Always a range, always shown as "about":
-- {name, source: size | description | typed, kcal_low, kcal, kcal_high, protein_low, protein_g, protein_high, missing_count}
-- missing_count = foods in the description that no table knows: the guess is then "at least". Nothing known at all = no estimate.
create function private.is_estimate(e jsonb) returns boolean
language sql immutable parallel safe set search_path = '' as $$
  select coalesce((select length(x.name) between 1 and 160 and x.source in ('size','description','typed') and coalesce(x.missing_count, 0) between 0 and 50
                      and 0 <= x.kcal_low and x.kcal_low <= x.kcal and x.kcal <= x.kcal_high and x.kcal_high <= 5000
                      and 0 <= x.protein_low and x.protein_low <= x.protein_g and x.protein_g <= x.protein_high and x.protein_high <= 400
                   from jsonb_to_record(case when jsonb_typeof(e) = 'object' then e else '{}' end)
                     x(name text, source text, kcal_low numeric, kcal numeric, kcal_high numeric, protein_low numeric, protein_g numeric, protein_high numeric, missing_count int)), false)
$$;

-- Who usually eats what at home. No row = eats with us. New planned meals start from it; any single day can differ.
-- Versioned by date like the targets: a change counts from that day on, past days keep the guess they had.
create table public.usual_meals (
  eater_id       uuid not null references public.eaters (id) on delete cascade,
  weekday        smallint not null check (weekday between 1 and 7),                 -- 1 = Monday
  slot           text not null check (slot in ('breakfast','lunch','dinner')),
  effective_from date not null,
  household_id   uuid not null default private.my_household_id() references public.households (id) on delete cascade,
  is_away        boolean not null,
  estimate       jsonb,                                                             -- optional standing guess, e.g. for lunch at work
  primary key (eater_id, weekday, slot, effective_from),
  check (estimate is null or (is_away and private.is_estimate(estimate)))
);
create index usual_meals_household_id_idx on public.usual_meals (household_id);

-- ---------------------------------------------------------------------------------------------------------------------
-- Imports (photos, text or a link -> draft -> review). One import can create several products and recipes.
-- ---------------------------------------------------------------------------------------------------------------------

create table public.imports (
  id                uuid primary key default gen_random_uuid(),
  household_id      uuid not null default private.my_household_id() references public.households (id) on delete cascade,
  created_by        uuid default auth.uid() references auth.users (id) on delete set null,
  kind              text check (kind in ('product','recipe','stock')),   -- null until known; 'stock' is chosen by the user
  status            text not null default 'uploaded' check (status in ('uploaded','running','ready','failed','saved','discarded')),
  photo_ids         uuid[] not null default '{}' check (cardinality(photo_ids) <= 20),   -- bucket "imports": <id>/full.jpg, <id>/thumb.jpg
  source_url        text check (length(source_url) <= 2000),
  source_text       text check (length(source_text) <= 50000),
  draft             jsonb,                  -- the AI envelope as returned; kept to compare with what was saved
  error_code        text,
  model             text,
  prompt_version    text,
  input_tokens      integer check (input_tokens >= 0),
  output_tokens     integer check (output_tokens >= 0),
  started_at        timestamptz,            -- a 'running' row older than the route's time limit may be claimed again
  photos_deleted_at timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (cardinality(photo_ids) > 0 or source_url is not null or source_text is not null),
  check (status not in ('ready','saved') or draft is not null)
);
create index imports_open_idx on public.imports (household_id, created_at desc) where status in ('uploaded','running','ready','failed');
create index imports_created_by_idx on public.imports (created_by);
create trigger imports_touch before update on public.imports for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------------------------------------------------------------------
-- Products
-- ---------------------------------------------------------------------------------------------------------------------

create table public.stores (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null default private.my_household_id() references public.households (id) on delete cascade,
  name         text not null check (length(name) between 1 and 60),
  position     smallint not null default 100,
  unique (household_id, name)
);
-- A new household starts with the four usual stores. More can be added at any time.
create function private.seed_stores() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.stores (household_id, name, position)
  values (new.id, 'Whole Foods', 1), (new.id, 'Safeway', 2), (new.id, 'Trader Joe''s', 3), (new.id, 'Costco', 4);
  return new;
end $$;
create trigger households_seed_stores after insert on public.households for each row execute function private.seed_stores();

-- Generic foods from USDA FoodData Central (public domain). Read-only, shared, loaded by a migration.
create table public.reference_foods (
  fdc_id    integer primary key,
  name      text not null,
  -- generic: loose food, to fill in a product's macros.  prepared: ready meals from the USDA Survey foods, to estimate a meal eaten elsewhere
  kind      text not null default 'generic' check (kind in ('generic','prepared')),
  category  text,
  kcal      numeric(6,2) not null, protein_g numeric(5,2) not null, carbs_g numeric(5,2) not null, fat_g numeric(5,2) not null,  -- carbs without fiber
  fiber_g   numeric(5,2), sat_fat_g numeric(5,2), sugars_g numeric(5,2), sodium_mg numeric(7,1),
  measures  jsonb not null default '[]',      -- [{unit, grams}]; prepared foods also have the units small, medium and large, if USDA lists them
  search    tsvector not null generated always as (to_tsvector('english', name)) stored
);
create index reference_foods_search_idx on public.reference_foods using gin (search);

create table public.products (
  id               uuid primary key default gen_random_uuid(),
  household_id     uuid not null default private.my_household_id() references public.households (id) on delete cascade,
  name             text not null check (length(name) between 1 and 120),
  brand            text check (length(brand) <= 80),
  aisle            text not null default 'other' check (aisle in
                     ('produce','meat_fish','dairy_eggs','bakery','dry_goods','canned','frozen','spices_sauces','snacks','drinks','other')),
  food_group       text not null default 'other' check (food_group in
                     ('poultry','beef','pork','other_meat','fish','seafood','eggs','dairy','legumes','soy','grain','vegetable','fruit','other')),
  nutrition_source text not null default 'missing' check (nutrition_source in
                     ('missing','generic','database','label','manual','negligible')),
  nutrition_ref    text check (length(nutrition_ref) <= 60),                 -- "fdc:171077": which entry the macros were copied from
  kcal             numeric(6,2) check (kcal between 0 and 950),
  protein_g        numeric(5,2) check (protein_g between 0 and 100),
  carbs_g          numeric(5,2) check (carbs_g between 0 and 100),
  fat_g            numeric(5,2) check (fat_g between 0 and 100),
  fiber_g          numeric(5,2) check (fiber_g between 0 and 100),
  sat_fat_g        numeric(5,2) check (sat_fat_g between 0 and 100),
  sugars_g         numeric(5,2) check (sugars_g between 0 and 100),
  sodium_mg        numeric(7,1) check (sodium_mg between 0 and 40000),
  density_g_per_ml numeric(5,3) check (density_g_per_ml between 0.2 and 2),
  cook_yield       numeric(4,2) check (cook_yield between 0.2 and 5),        -- cooked g per raw g
  usable_fraction  numeric(4,3) not null default 1 check (usable_fraction > 0 and usable_fraction <= 1),
  pack_g           numeric(8,1) check (pack_g > 0),
  portion_g        numeric(7,1) check (portion_g > 0),                        -- one usual portion, e.g. the label's serving: only to compare protein
  piece_g          numeric(7,1) check (piece_g > 0),                          -- set = portion in whole pieces (eggs, tortillas)
  location         text not null default 'cupboard' check (location in ('fridge','freezer','cupboard')),   -- where it goes after shopping
  is_staple        boolean not null default false,                            -- "always keep": set by the household, never inferred
  never_buy        boolean not null default false,                            -- tap water
  booster_g        numeric(6,1) check (booster_g > 0),                        -- set = offered as a booster, one serving
  is_supplement    boolean not null default false,                            -- never suggested to an eater in floor mode
  -- as printed, leading zeros kept. Codes a store makes itself (weighed meat, deli) mean something else in the next store: refused.
  barcode          text check (barcode ~ '^[0-9]{8,14}$' and barcode !~ '^(2[0-9]{11,12}|02[0-9]{11})$'),
  photo_id         uuid,
  label            jsonb,                                                     -- ProductDraft as read
  import_id        uuid references public.imports (id) on delete set null,
  archived_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  -- the four macros are known together or not at all
  constraint products_nutrition_complete check (
    (nutrition_source =  'missing' and num_nonnulls(kcal, protein_g, carbs_g, fat_g) = 0) or
    (nutrition_source <> 'missing' and num_nonnulls(kcal, protein_g, carbs_g, fat_g) = 4)),
  constraint products_macros_fit check (coalesce(protein_g,0) + coalesce(carbs_g,0) + coalesce(fat_g,0) + coalesce(fiber_g,0) <= 105),
  constraint products_barcode_unique unique (household_id, barcode)
);
create index products_name_idx on public.products (household_id, lower(name));
create index products_import_id_idx on public.products (import_id);
create trigger products_touch before update on public.products for each row execute function private.touch_updated_at();

create table public.product_measures (
  product_id   uuid not null references public.products (id) on delete cascade,
  unit         text not null check (unit in ('tsp','tbsp','fl_oz','cup','glass','ml','piece','slice','clove','can','pack','scoop','bunch','handful')),
  household_id uuid not null default private.my_household_id() references public.households (id) on delete cascade,
  grams        numeric(8,2) not null check (grams > 0),
  source       text not null check (source in ('label','reference','measured','estimate')),
  primary key (product_id, unit)
);
create index product_measures_household_id_idx on public.product_measures (household_id);

-- Where a product is usually bought. Learned from check-offs and from moving a line, optional. More than one store is fine.
create table public.product_stores (
  product_id     uuid not null references public.products (id) on delete cascade,
  store_id       uuid not null references public.stores (id) on delete cascade,
  household_id   uuid not null default private.my_household_id() references public.households (id) on delete cascade,
  pack_g         numeric(8,1) check (pack_g > 0),     -- pack size in this store; null = products.pack_g
  last_used_at   timestamptz not null default now(),  -- bought there, or moved there by hand: the latest one is the usual store
  primary key (product_id, store_id)
);
create index product_stores_store_id_idx on public.product_stores (store_id);
create index product_stores_household_id_idx on public.product_stores (household_id);

-- Names that already led to a product ("filet z kurczaka" -> Chicken breast), learned when a review is saved.
create table public.product_aliases (
  household_id uuid not null default private.my_household_id() references public.households (id) on delete cascade,
  alias        text not null check (alias = lower(btrim(alias)) and length(alias) between 1 and 120),
  product_id   uuid not null references public.products (id) on delete cascade,
  primary key (household_id, alias)
);
create index product_aliases_product_id_idx on public.product_aliases (product_id);

-- ---------------------------------------------------------------------------------------------------------------------
-- Recipes
-- ---------------------------------------------------------------------------------------------------------------------

-- Same page, same key: scheme, "www.", tracking parameters, fragment and a final slash do not matter.
create function private.url_key(u text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select rtrim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(lower(split_part(btrim(u), '#', 1)),
    '^https?://(www\.)?', ''), '([?&])((utm_[a-z]+|fbclid|gclid|igshid|mc_[a-z]+)=[^&]*&?)+', '\1', 'g'), '[?&]$', ''), '/\?', '?'), '/')
$$;

create table public.recipes (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null default private.my_household_id() references public.households (id) on delete cascade,
  title         text not null check (length(title) between 1 and 160),
  short_title   text check (length(short_title) between 1 and 40),   -- for rows that show few words: "Lemon chicken"
  servings      numeric(4,1) not null check (servings > 0 and servings <= 50),
  total_minutes smallint check (total_minutes > 0),
  slots         text[] not null default '{dinner}' check (slots <@ '{breakfast,lunch,dinner}'::text[] and cardinality(slots) > 0),
  tags          text[] not null default '{}',
  steps         jsonb not null default '[]' check (jsonb_typeof(steps) = 'array'),   -- [{title, text, minutes}]; minutes = a timer
  source_type   text not null default 'manual' check (source_type in ('manual','link','search','photo','text','ai')),
  source_url    text check (source_url ~ '^https?://' and length(source_url) <= 2000),
  source_site   text check (length(source_site) <= 120),
  source_key    text generated always as (private.url_key(source_url)) stored,   -- to notice "you already have this one"
  stated_nutrition jsonb,             -- the website's own numbers per serving: comparison only, never calculated with
  photo_id      uuid,
  import_id     uuid references public.imports (id) on delete set null,
  archived_at   timestamptz,          -- recipes are archived, not deleted, so past weeks stay readable
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint recipes_ai_has_no_source check (source_type <> 'ai' or (source_url is null and source_site is null)),
  constraint recipes_link_has_source check (source_type not in ('link','search') or source_url is not null)
);
create index recipes_source_key_idx on public.recipes (household_id, source_key) where source_key is not null;
create index recipes_household_id_idx on public.recipes (household_id) where archived_at is null;
create index recipes_import_id_idx on public.recipes (import_id);
create trigger recipes_touch before update on public.recipes for each row execute function private.touch_updated_at();

create table public.recipe_components (
  id              uuid primary key default gen_random_uuid(),
  recipe_id       uuid not null references public.recipes (id) on delete cascade,
  household_id    uuid not null default private.my_household_id() references public.households (id) on delete cascade,
  position        smallint not null,
  name            text not null check (length(name) between 1 and 80),
  role            text not null check (role in ('protein','carb','veg','sauce','mixed')),
  cooked_weight_g numeric(8,1) check (cooked_weight_g > 0),   -- weighed once; null = estimate from cook_yield
  unique (recipe_id, position) deferrable initially deferred   -- lets save_recipe reorder parts
);
create index recipe_components_household_id_idx on public.recipe_components (household_id);

create table public.recipe_ingredients (
  id           uuid primary key default gen_random_uuid(),
  component_id uuid not null references public.recipe_components (id) on delete cascade,
  product_id   uuid not null references public.products (id) on delete restrict,
  household_id uuid not null default private.my_household_id() references public.households (id) on delete cascade,
  position     smallint not null,
  grams        numeric(8,2) check (grams > 0),                -- null only for "to taste"
  quantity     numeric(8,3) check (quantity > 0),
  unit         text not null check (unit in ('g','kg','oz','lb','ml','l','tsp','tbsp','fl_oz','cup','glass','piece','slice','clove','can','pack','scoop','bunch','handful','pinch','to_taste')),
  grams_source text not null default 'exact' check (grams_source in ('exact','measure','density','estimate')),
  preparation  text check (length(preparation) <= 120),
  optional     boolean not null default false,
  check (grams is not null or unit in ('to_taste','pinch')),
  unique (component_id, position)
);
create index recipe_ingredients_product_id_idx on public.recipe_ingredients (product_id);
create index recipe_ingredients_household_id_idx on public.recipe_ingredients (household_id);

-- Lasting opinion, one per eater.
create table public.recipe_ratings (
  recipe_id    uuid not null references public.recipes (id) on delete cascade,
  eater_id     uuid not null references public.eaters (id) on delete cascade,
  household_id uuid not null default private.my_household_id() references public.households (id) on delete cascade,
  rating       smallint not null check (rating between -1 and 2),   -- -1 no thanks, 0 fine, 1 like, 2 favourite
  updated_at   timestamptz not null default now(),
  primary key (recipe_id, eater_id)
);
create index recipe_ratings_eater_id_idx on public.recipe_ratings (eater_id);
create index recipe_ratings_household_id_idx on public.recipe_ratings (household_id);
create trigger recipe_ratings_touch before update on public.recipe_ratings for each row execute function private.touch_updated_at();

-- Opinion for a few days only: "not this one again before Friday", "no fish for the next few days".
create table public.reactions (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null default private.my_household_id() references public.households (id) on delete cascade,
  eater_id     uuid not null references public.eaters (id) on delete cascade,
  recipe_id    uuid references public.recipes (id) on delete cascade,
  product_id   uuid references public.products (id) on delete cascade,
  food_group   text check (food_group in ('poultry','beef','pork','other_meat','fish','seafood','eggs','dairy','legumes','soy','grain','vegetable','fruit')),
  reaction     text not null check (reaction in ('like','dislike')),
  from_date    date not null,
  until_date   date not null,
  check (num_nonnulls(recipe_id, product_id, food_group) = 1),
  check (until_date between from_date and from_date + 60)
);
create index reactions_period_idx on public.reactions (household_id, until_date);
create index reactions_eater_id_idx on public.reactions (eater_id);
create index reactions_recipe_id_idx on public.reactions (recipe_id);
create index reactions_product_id_idx on public.reactions (product_id);

-- ---------------------------------------------------------------------------------------------------------------------
-- Plan
-- ---------------------------------------------------------------------------------------------------------------------

create table public.planned_meals (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null default private.my_household_id() references public.households (id) on delete cascade,
  date          date not null,
  slot          text not null check (slot in ('breakfast','lunch','dinner')),
  recipe_id     uuid references public.recipes (id) on delete restrict,
  leftover_of   uuid references public.planned_meals (id) on delete set null,   -- eats the extra food of that meal: nothing to buy while set
                      -- its own batch_factor is what cooking it alone would take, so that it still works if the link is cut
  title         text not null,                        -- copied from the recipe; free text for "Eating out"
  status        text not null default 'planned' check (status in ('planned','cooked','cancelled')),   -- cooked = somebody recorded eating it; a past planned meal counts as eaten anyway
  is_pinned     boolean not null default false,       -- "fill the days" and suggestions leave it alone
  extra_servings numeric(4,1) not null default 0 check (extra_servings between 0 and 20),   -- deliberate leftovers
  is_settled    boolean not null default false,       -- its day is over and its ingredients were taken from stock, see settle_past_meals()
  cooked_at     timestamptz,                          -- when somebody first said that they ate it; stays when that record goes and another one is left
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (leftover_of is null or leftover_of <> id),
  unique (id, date, slot)
);
create index planned_meals_date_idx on public.planned_meals (household_id, date);
create index planned_meals_recipe_idx on public.planned_meals (recipe_id, date desc);
create index planned_meals_leftover_of_idx on public.planned_meals (leftover_of);
create trigger planned_meals_touch before update on public.planned_meals for each row execute function private.touch_updated_at();

-- Who is eating. "away" = this person eats elsewhere, with an optional guess of how much.
-- date and slot repeat the meal's so that the database can refuse two meals for one person at the same time.
create table public.planned_meal_eaters (
  id              uuid primary key default gen_random_uuid(),     -- all a Realtime delete event reveals
  planned_meal_id uuid not null,
  eater_id        uuid not null references public.eaters (id) on delete cascade,
  household_id    uuid not null default private.my_household_id() references public.households (id) on delete cascade,
  date            date not null,
  slot            text not null,
  status          text not null default 'eating' check (status in ('eating','away')),
  estimate        jsonb,                                          -- see private.is_estimate()
  unique (planned_meal_id, eater_id),
  foreign key (planned_meal_id, date, slot) references public.planned_meals (id, date, slot) on update cascade on delete cascade,
  check (estimate is null or (status = 'away' and private.is_estimate(estimate)))
);
create unique index planned_meal_eaters_one_meal_idx on public.planned_meal_eaters (eater_id, date, slot) where status = 'eating';
create index planned_meal_eaters_household_id_idx on public.planned_meal_eaters (household_id, date);

-- Nutrition snapshot, per 100 g COOKED. This is why editing a product cannot change a past day.
create table public.planned_components (
  id                  uuid primary key default gen_random_uuid(),
  planned_meal_id     uuid not null references public.planned_meals (id) on delete cascade,
  recipe_component_id uuid references public.recipe_components (id) on delete set null,
  household_id        uuid not null default private.my_household_id() references public.households (id) on delete cascade,
  position            smallint not null,
  name                text not null,
  role                text not null check (role in ('protein','carb','veg','sauce','mixed')),
  batch_factor        numeric(6,3) not null default 1 check (batch_factor > 0),  -- times the recipe amount: sum of portions + extras
  cooked_g            numeric(8,1) not null check (cooked_g > 0),                 -- whole batch after cooking
  cooked_g_measured   boolean not null default false,                             -- true once someone weighs the pot
  kcal                numeric(6,2) not null,
  protein_g           numeric(5,2) not null,
  carbs_g             numeric(5,2) not null,
  fat_g               numeric(5,2) not null,
  fiber_g             numeric(5,2) not null default 0,
  fiber_partial       boolean not null default false,
  missing_count       smallint not null default 0,                                -- ingredients without nutrition at snapshot time
  unique (planned_meal_id, position),
  unique (id, planned_meal_id)
);
create index planned_components_recipe_component_idx on public.planned_components (recipe_component_id);
create index planned_components_household_id_idx on public.planned_components (household_id);

create table public.portions (
  planned_component_id uuid not null,
  eater_id             uuid not null,
  planned_meal_id      uuid not null,
  household_id         uuid not null default private.my_household_id() references public.households (id) on delete cascade,
  grams                numeric(7,1) not null check (grams >= 0),    -- cooked grams on the plate
  is_locked            boolean not null default false,              -- set by hand: recalculation keeps it
  primary key (planned_component_id, eater_id),
  foreign key (planned_component_id, planned_meal_id) references public.planned_components (id, planned_meal_id) on delete cascade,
  foreign key (planned_meal_id, eater_id) references public.planned_meal_eaters (planned_meal_id, eater_id) on delete cascade
);
create index portions_meal_eater_idx on public.portions (planned_meal_id, eater_id);
create index portions_household_id_idx on public.portions (household_id);

create table public.planned_boosters (
  planned_meal_id uuid not null,
  eater_id        uuid not null,
  product_id      uuid not null references public.products (id) on delete restrict,
  household_id    uuid not null default private.my_household_id() references public.households (id) on delete cascade,
  grams           numeric(6,1) not null check (grams > 0),
  kcal            numeric(6,2) not null,      -- snapshot, per 100 g
  protein_g       numeric(5,2) not null,
  carbs_g         numeric(5,2) not null,
  fat_g           numeric(5,2) not null,
  fiber_g         numeric(5,2),
  primary key (planned_meal_id, eater_id, product_id),
  foreign key (planned_meal_id, eater_id) references public.planned_meal_eaters (planned_meal_id, eater_id) on delete cascade
);
create index planned_boosters_product_id_idx on public.planned_boosters (product_id);
create index planned_boosters_household_id_idx on public.planned_boosters (household_id);

-- ---------------------------------------------------------------------------------------------------------------------
-- Eaten: one row per person, day and slot, separate from the plan
-- ---------------------------------------------------------------------------------------------------------------------

-- as_planned / changed   ate the planned meal, the second with corrections
-- skipped                ate nothing: a real zero
-- elsewhere              ate something else; with an item = an estimate, without = counts as a normal meal
-- unknown                nobody knows. Never counted as zero.
-- No row at all          nobody said anything: once the day is over it counts as planned, see day_slots()
create table public.intake_meals (
  id              uuid primary key default gen_random_uuid(),
  household_id    uuid not null default private.my_household_id() references public.households (id) on delete cascade,
  eater_id        uuid not null references public.eaters (id) on delete cascade,
  date            date not null,          -- the household's local date when it was written; never derived from a timestamp
  slot            text not null check (slot in ('breakfast','lunch','dinner')),
  status          text not null check (status in ('as_planned','changed','skipped','elsewhere','unknown')),
  planned_meal_id uuid references public.planned_meals (id) on delete set null,
  title           text not null default '' check (length(title) <= 160),
  note            text check (length(note) <= 200),
  from_plan       boolean not null default false,       -- filled in by "we ate this", not typed: undo takes it back
  recorded_by     uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (eater_id, date, slot)
);
create index intake_meals_date_idx on public.intake_meals (household_id, date);
create index intake_meals_planned_meal_id_idx on public.intake_meals (planned_meal_id);
create index intake_meals_recorded_by_idx on public.intake_meals (recorded_by);
create trigger intake_meals_touch before update on public.intake_meals for each row execute function private.touch_updated_at();

-- What and how much. Macros are totals for the item, copied when recorded: recipe and product edits do not reach them.
create table public.intake_items (
  id             uuid primary key default gen_random_uuid(),
  intake_meal_id uuid not null references public.intake_meals (id) on delete cascade,
  household_id   uuid not null default private.my_household_id() references public.households (id) on delete cascade,
  position       smallint not null,
  kind           text not null check (kind in ('part','extra','estimate')),   -- part of the meal, a product on top, a rough guess
  name           text not null check (length(name) between 1 and 160),
  product_id     uuid references public.products (id) on delete set null,
  grams          numeric(7,1) check (grams >= 0),
  kcal           numeric(7,1) check (kcal >= 0),            -- null = unknown (product without nutrition)
  protein_g      numeric(6,1) check (protein_g >= 0),
  carbs_g        numeric(6,1) check (carbs_g >= 0),
  fat_g          numeric(6,1) check (fat_g >= 0),
  fiber_g        numeric(6,1) check (fiber_g >= 0),
  fiber_partial  boolean not null default false,
  kcal_low       numeric(7,1),                              -- a guess carries a range and says where it comes from
  kcal_high      numeric(7,1),
  protein_low    numeric(6,1),
  protein_high   numeric(6,1),
  source         text check (source in ('size','description','typed')),
  missing_count  smallint not null default 0,               -- ingredients without nutrition: the numbers are "at least"
  unique (intake_meal_id, position),
  check ((kind = 'estimate') = (source is not null)),
  check (num_nonnulls(kcal_low, kcal_high, protein_low, protein_high) = 0
         or (kind = 'estimate' and num_nonnulls(kcal_low, kcal_high, protein_low, protein_high) = 4 and kcal between kcal_low and kcal_high and protein_g between protein_low and protein_high))
);
create index intake_items_product_id_idx on public.intake_items (product_id);
create index intake_items_household_id_idx on public.intake_items (household_id);

-- ---------------------------------------------------------------------------------------------------------------------
-- Stock: what is at home, roughly
-- ---------------------------------------------------------------------------------------------------------------------

-- One row per product and place. Exactly one form of amount:
--   amount + unit   850 g, 6 pieces, 0.5 packs; 0 = used up      level   one opened pack: full / half / low
--   neither         it is there, nobody counted: the normal result of a photo. No number is ever made up for it
create table public.stock_items (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null default private.my_household_id() references public.households (id) on delete cascade,
  product_id   uuid not null references public.products (id) on delete cascade,
  location     text not null check (location in ('fridge','freezer','cupboard')),
  amount       numeric(9,2) check (amount >= 0),
  unit         text check (unit in ('g','piece','pack')),
  level        text check (level in ('full','half','low')),
  pack_g       numeric(8,1) check (pack_g > 0),        -- size of this pack if it differs from products.pack_g
  is_rough     boolean not null default true,
  at_least_g   numeric(9,1),                           -- a lower bound while the amount is unknown; null = half a pack. Meals lower it, below zero too
  needs_check  boolean not null default false,         -- "look first": a new food seen only in a photo of a full shelf
  last_seen_at timestamptz not null default now(),     -- a photo, a purchase or a person said it is there
  counted_at   timestamptz not null default now(),     -- somebody saw then how much is there; only meals eaten later lower it
  updated_at   timestamptz not null default now(),
  unique (product_id, location),
  check ((amount is null) = (unit is null) and not (amount is not null and level is not null))
);
create index stock_items_household_id_idx on public.stock_items (household_id);
create trigger stock_items_touch before update on public.stock_items for each row execute function private.touch_updated_at();

-- What a meal took out of stock, so that it is taken once and can be put back.
create table public.stock_uses (
  id              uuid primary key default gen_random_uuid(),
  household_id    uuid not null default private.my_household_id() references public.households (id) on delete cascade,
  planned_meal_id uuid references public.planned_meals (id) on delete cascade,    -- the cooked batch
  intake_meal_id  uuid references public.intake_meals (id) on delete cascade,     -- an extra one person ate
  product_id      uuid not null references public.products (id) on delete cascade,
  location        text not null,
  taken_g         numeric(9,1) not null check (taken_g >= 0),
  used_at         timestamptz not null default now(),   -- when it was eaten, see private.meal_time(); food counted after that already lacks it
  check (num_nonnulls(planned_meal_id, intake_meal_id) = 1),
  unique nulls not distinct (planned_meal_id, intake_meal_id, product_id, location)
);
create index stock_uses_intake_meal_id_idx on public.stock_uses (intake_meal_id);
create index stock_uses_product_id_idx on public.stock_uses (product_id);
create index stock_uses_household_id_idx on public.stock_uses (household_id);

-- ---------------------------------------------------------------------------------------------------------------------
-- Shopping: a list exists only when someone asks for one. At most one is open.
-- ---------------------------------------------------------------------------------------------------------------------

create table public.shopping_lists (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null default private.my_household_id() references public.households (id) on delete cascade,
  dates        date[] not null default '{}' check (cardinality(dates) <= 31 and array_position(dates, null) is null),   -- the days shopped for, gaps allowed; empty = staples and manual items only
  closed_at    timestamptz,
  created_at   timestamptz not null default now()
);
create unique index shopping_lists_one_open_idx on public.shopping_lists (household_id) where closed_at is null;

create table public.shopping_items (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null default private.my_household_id() references public.households (id) on delete cascade,
  list_id      uuid not null references public.shopping_lists (id) on delete cascade,
  source       text not null check (source in ('plan','staple','manual')),
  state        text not null default 'buy' check (state in ('buy','check')),   -- check = "have it, look first"; need_g is then what to buy if not
  product_id   uuid references public.products (id) on delete cascade,
  label        text not null check (length(label) between 1 and 120),
  aisle        text not null default 'other' check (aisle in
                 ('produce','meat_fish','dairy_eggs','bakery','dry_goods','canned','frozen','spices_sauces','snacks','drinks','other')),
  store_id     uuid references public.stores (id) on delete set null,          -- one-tap switch; null = the product's usual store
  need_g       numeric(9,1) not null default 0 check (need_g >= 0),   -- to buy on this list in total, as bought (with peel or brine). Written by the planner
  bought_g     numeric(9,1) not null default 0 check (bought_g >= 0), -- bought on this list so far. Written by the shopper
  note         text check (length(note) <= 120),                      -- manual amount, "2 bags"
  checked_at   timestamptz,
  checked_by   uuid references auth.users (id) on delete set null,
  updated_at   timestamptz not null default now(),
  check (source = 'manual' or product_id is not null),
  check (checked_at is not null or bought_g = 0),
  unique (list_id, product_id)
);
create index shopping_items_household_id_idx on public.shopping_items (household_id);
create index shopping_items_product_id_idx on public.shopping_items (product_id);
create index shopping_items_store_id_idx on public.shopping_items (store_id);
create index shopping_items_checked_by_idx on public.shopping_items (checked_by);
create trigger shopping_items_touch before update on public.shopping_items for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------------------------------------------------------------------
-- Views. All macro and stock arithmetic on saved data is here or in the functions below. security_invoker makes them obey RLS.
-- Carbs are stored without fiber, because US and EU labels print them differently, and shown with it, as on a US label: total_carbs_g.
-- fiber_partial = some food states no fiber (EU labels may leave it out): the figure may be a little low, shown as "fiber not stated".
-- ---------------------------------------------------------------------------------------------------------------------

create function private.total_carbs(p_carbs numeric, p_fiber numeric) returns numeric
language sql immutable parallel safe set search_path = '' as $$ select p_carbs + coalesce(p_fiber, 0) $$;

create view public.component_nutrition with (security_invoker = true) as
select c.id as recipe_component_id, c.recipe_id, c.household_id, c.position, c.name, c.role,
       coalesce(sum(i.grams), 0)                                                              as raw_g,
       coalesce(c.cooked_weight_g, sum(i.grams * coalesce(p.cook_yield, 1)))                  as cooked_g,
       c.cooked_weight_g is not null                                                          as cooked_g_measured,
       coalesce(sum(i.grams * p.kcal)      / 100, 0)                                          as kcal,
       coalesce(sum(i.grams * p.protein_g) / 100, 0)                                          as protein_g,
       coalesce(sum(i.grams * p.carbs_g)   / 100, 0)                                          as carbs_g,
       coalesce(sum(i.grams * p.fat_g)     / 100, 0)                                          as fat_g,
       coalesce(sum(i.grams * p.fiber_g)   / 100, 0)                                          as fiber_g,
       coalesce(bool_or(p.fiber_g is null and p.carbs_g > 0 and i.grams > 0), false)          as fiber_partial,
       count(*) filter (where p.nutrition_source = 'missing')                                 as missing_count
from public.recipe_components c
join public.recipe_ingredients i on i.component_id = c.id
join public.products p on p.id = i.product_id
group by c.id;

create view public.recipe_nutrition with (security_invoker = true) as
select r.id as recipe_id, r.household_id,
       sum(n.kcal) / r.servings      as kcal,
       sum(n.protein_g) / r.servings as protein_g,
       sum(private.total_carbs(n.carbs_g, n.fiber_g)) / r.servings as total_carbs_g,
       sum(n.fat_g) / r.servings     as fat_g,
       sum(n.fiber_g) / r.servings   as fiber_g,
       bool_or(n.fiber_partial)      as fiber_partial,
       sum(n.missing_count)          as missing_count,       -- > 0: show the numbers as "at least"
       (select max(m.date) from public.planned_meals m       -- a past meal counts as cooked unless it was cancelled
         where m.recipe_id = r.id and m.leftover_of is null and m.status <> 'cancelled'
           and (m.status = 'cooked' or m.date < private.today())) as last_cooked_on
from public.recipes r
join public.component_nutrition n on n.recipe_id = r.id
group by r.id;

create function private.amount_g(p_amount numeric, p_unit text, p_level text, p_piece_g numeric, p_pack_g numeric) returns numeric
language sql immutable parallel safe set search_path = '' as $$
  select case when p_amount = 0 then 0 when p_unit = 'g' then p_amount when p_unit = 'piece' then p_amount * p_piece_g
              when p_unit = 'pack' then p_amount * p_pack_g
              when p_level is not null then p_pack_g * case p_level when 'full' then 0.9 when 'half' then 0.5 else 0.15 end end
$$;

-- How much the plan may rely on when nobody counted: half a pack, less for a pack that looks half full or low. 500 g stands in for an unknown pack size.
create function private.floor_g(p_at_least numeric, p_level text, p_pack numeric) returns numeric
language sql immutable parallel safe set search_path = '' as $$
  select coalesce(p_at_least, coalesce(p_pack, 500) * case p_level when 'full' then 0.75 when 'half' then 0.3 when 'low' then 0 else 0.5 end)
$$;

-- Stock in grams with honest bounds. est_g null = it is there, but nobody knows how much.
create view public.stock_amounts with (security_invoker = true) as
select s.id, s.household_id, s.product_id, s.location, s.is_rough, s.needs_check, s.last_seen_at, s.counted_at, x.est_g,
       greatest(case when x.est_g is null or s.level is not null then x.at_least when s.is_rough then 0.7 * x.est_g else x.est_g end, 0) as low_g,
       case when s.level = 'full' then x.pack when s.level = 'half' then 0.7 * x.pack when s.level = 'low' then 0.25 * x.pack
            when s.is_rough then 1.3 * x.est_g else x.est_g end as high_g,       -- null = no upper bound known
       s.level = 'low' or (x.est_g > 0 and x.est_g <= 0.2 * x.pack) as is_low,
       s.needs_check or (x.est_g is null and x.at_least <= 0)
         or s.last_seen_at < now() - case s.location when 'fridge' then interval '7 days' else interval '60 days' end as is_stale
from public.stock_items s
join public.products p on p.id = s.product_id
cross join lateral (select coalesce(s.pack_g, p.pack_g) as pack, private.amount_g(s.amount, s.unit, s.level, p.piece_g, coalesce(s.pack_g, p.pack_g)) as est_g,
                           private.floor_g(s.at_least_g, s.level, coalesce(s.pack_g, p.pack_g)) as at_least) x;

-- The shopping list as shown: store, then aisle. Every line has a store: the one chosen for it, else the usual one, else a suggestion:
-- where something of the same aisle was bought, else the store with the longest list, else the first store. Pack size is the one of the store shown.
create view public.shopping_lines with (security_invoker = true) as
with own as (
  select i.id, i.list_id, coalesce(i.store_id,
           (select u.store_id from public.product_stores u where u.product_id = i.product_id order by u.last_used_at desc, u.store_id limit 1),
           (select o.store_id from public.shopping_items o where i.product_id is null and o.product_id is null and lower(o.label) = lower(i.label) and o.store_id is not null order by o.updated_at desc, o.id limit 1)) as store_id,
         (select u.store_id from public.product_stores u join public.products q on q.id = u.product_id where q.aisle = i.aisle and i.aisle <> 'other'
          group by u.store_id order by count(*) desc, max(u.last_used_at) desc, u.store_id limit 1) as similar_id
  from public.shopping_items i
), longest as (
  select distinct on (o.list_id) o.list_id, coalesce(o.store_id, o.similar_id) as store_id from own o where coalesce(o.store_id, o.similar_id) is not null
  group by o.list_id, coalesce(o.store_id, o.similar_id) order by o.list_id, count(*) desc, coalesce(o.store_id, o.similar_id)
)
select i.id, i.household_id, i.list_id, i.source, i.state, i.product_id, i.label, i.aisle, st.id as store_id, i.need_g, i.bought_g, i.note, i.checked_at, i.checked_by, i.updated_at,
       st.name as store_name, st.position as store_position, o.store_id is null as is_suggested_store, coalesce(ps.pack_g, p.pack_g) as pack_g, p.piece_g, p.density_g_per_ml,
       -- false on a ticked line = "bought, not needed now": every meal that wanted it was cancelled or replaced
       i.source <> 'plan' or exists (
         select 1 from public.planned_meals m
         left join public.planned_components c on c.planned_meal_id = m.id left join public.recipe_ingredients ri on ri.component_id = c.recipe_component_id
         left join public.planned_boosters b on b.planned_meal_id = m.id
         where m.status <> 'cancelled' and m.date = any (l.dates) and i.product_id in (ri.product_id, b.product_id)) as is_needed
from public.shopping_items i
join public.shopping_lists l on l.id = i.list_id
join own o on o.id = i.id
left join longest lo on lo.list_id = i.list_id
left join public.products p on p.id = i.product_id
left join public.stores st on st.id = coalesce(o.store_id, o.similar_id, lo.store_id, (select f.id from public.stores f where f.household_id = i.household_id order by f.position, f.name limit 1))
left join public.product_stores ps on ps.product_id = i.product_id and ps.store_id = st.id;

-- ---------------------------------------------------------------------------------------------------------------------
-- Functions called by the app with rpc(). security invoker: RLS still applies to every statement inside.
-- Those behind a button take a target state and may be called twice.
-- Functions that write several tables first take one lock per household, so two phones never work on the plan, stock and list at the same time.
-- ---------------------------------------------------------------------------------------------------------------------

create function private.lock_household() returns void
language sql volatile set search_path = '' as $$ select pg_advisory_xact_lock(hashtextextended(private.my_household_id()::text, 0)) $$;

-- ---- day totals ------------------------------------------------------------------------------------------------------

-- A person's normal meal at this time of day: calorie target in effect that day x the meal's share, +-25 %, 10 to 20 % of it from protein.
-- Counts for a meal eaten elsewhere when nobody said more. Same rule and rounding as guessMeal('normal') in plan.ts. No target yet = null = unknown.
create function private.normal_meal(p_eater_id uuid, p_date date, p_slot text) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('kcal_low', round(k * 0.75, -1), 'kcal', round(k, -1), 'kcal_high', round(k * 1.25, -1),
                            'protein_low', round(k * 0.75 * 0.10 / 4), 'protein_g', round(k * 0.15 / 4), 'protein_high', round(k * 1.25 * 0.20 / 4))
  from (select t.kcal_target * case p_slot when 'breakfast' then 0.25 when 'lunch' then 0.35 else 0.40 end as k
        from public.eater_targets t where t.eater_id = p_eater_id and t.effective_from <= p_date order by t.effective_from desc limit 1) x
$$;

-- Every person, day and meal from p_from to p_to, one row each. state:
--   as_planned, changed, skipped, elsewhere, unknown    recorded: this always wins
--   planned   today or later, nothing recorded          assumed   the day is over and nobody said otherwise: counts as eaten as planned
--   away      eats elsewhere: the guess for this meal, else the usual one, else a normal meal. Counts, as an estimate, once the day is over
--   none      nothing planned, nothing recorded: stays empty
-- Nothing is written for assumed and away, so a later correction needs no clean-up. A null number is unknown, never zero; only a skipped meal is a real zero.
-- planned_* = what the plan or the guess says for this meal, also when something else was eaten.
create function public.day_slots(p_from date, p_to date, p_eater_id uuid default null)
returns table (eater_id uuid, date date, slot text, state text, planned_meal_id uuid, intake_meal_id uuid, title text, kcal numeric, protein_g numeric, total_carbs_g numeric, fat_g numeric,
               kcal_low numeric, kcal_high numeric, protein_low numeric, protein_high numeric, is_estimate boolean, missing_count int, fiber_partial boolean, planned_kcal numeric, planned_protein_g numeric)
language sql stable security invoker set search_path = '' as $$
  with cells as (
    select e.id as eater_id, d.date, s.slot, d.date < t.today as is_over, i.id as intake_id, i.status, i.title as intake_title, i.planned_meal_id as intake_planned_id, m.planned_meal_id, m.title,
           case when m.planned_meal_id is not null then m.status = 'away' else coalesce(us.is_away, false) end as is_away,
           case when m.planned_meal_id is not null then m.estimate else us.estimate end as estimate
    from public.eaters e
    cross join (select private.today() as today) t
    cross join lateral (select x::date as date from generate_series(p_from::timestamp, least(p_to, p_from + 366)::timestamp, interval '1 day') x) d
    cross join unnest('{breakfast,lunch,dinner}'::text[]) s(slot)
    left join public.intake_meals i on i.eater_id = e.id and i.date = d.date and i.slot = s.slot
    left join lateral (      -- a meal being eaten wins over a cancelled one
      select pe.planned_meal_id, pe.status, pe.estimate, pm.title from public.planned_meal_eaters pe join public.planned_meals pm on pm.id = pe.planned_meal_id
      where pe.eater_id = e.id and pe.date = d.date and pe.slot = s.slot order by pe.status desc, pm.created_at desc, pm.id desc limit 1
    ) m on true
    left join lateral (
      select u.is_away, u.estimate from public.usual_meals u
      where u.eater_id = e.id and u.weekday = extract(isodow from d.date) and u.slot = s.slot and u.effective_from <= d.date order by u.effective_from desc limit 1
    ) us on true
    where case when p_eater_id is null then e.is_active else e.id = p_eater_id end
  )
  select c.eater_id, c.date, c.slot,
         case when c.intake_id is not null then c.status when c.is_away then 'away' when c.planned_meal_id is null then 'none' when c.is_over then 'assumed' else 'planned' end,
         coalesce(c.intake_planned_id, c.planned_meal_id), c.intake_id, coalesce(nullif(c.intake_title, ''), case when c.intake_id is null then coalesce(c.estimate->>'name', c.title) end),
         n.kcal, n.protein_g, n.total_carbs_g, n.fat_g, n.kcal_low, n.kcal_high, n.protein_low, n.protein_high, coalesce(n.is_estimate, false), coalesce(n.missing_count, 0)::int, coalesce(n.fiber_partial, false),
         coalesce(pl.kcal, g.kcal), coalesce(pl.protein_g, g.protein_g)
  from cells c
  left join lateral (      -- the plate as planned
    select sum(y.g * y.kcal) / 100 as kcal, sum(y.g * y.protein_g) / 100 as protein_g, sum(y.g * private.total_carbs(y.carbs_g, y.fiber_g)) / 100 as total_carbs_g, sum(y.g * y.fat_g) / 100 as fat_g,
           sum(y.missing_count) as missing_count, bool_or(y.fiber_partial) as fiber_partial
    from (select o.grams as g, pc.kcal, pc.protein_g, pc.carbs_g, pc.fiber_g, pc.fat_g, pc.missing_count, pc.fiber_partial
          from public.portions o join public.planned_components pc on pc.id = o.planned_component_id where o.planned_meal_id = c.planned_meal_id and o.eater_id = c.eater_id
          union all
          select b.grams, b.kcal, b.protein_g, b.carbs_g, b.fiber_g, b.fat_g, case when p.kcal is null then 1 else 0 end, b.fiber_g is null and b.carbs_g > 0
          from public.planned_boosters b join public.products p on p.id = b.product_id where b.planned_meal_id = c.planned_meal_id and b.eater_id = c.eater_id) y
  ) pl on true
  left join lateral (      -- eats elsewhere, or a planned "Pizza night" without a recipe
    select x.* from jsonb_to_record(coalesce(case when c.intake_id is null then c.estimate end, private.normal_meal(c.eater_id, c.date, c.slot)))
      x(kcal numeric, protein_g numeric, kcal_low numeric, kcal_high numeric, protein_low numeric, protein_high numeric, missing_count int)
    where c.is_away or c.status = 'elsewhere' or (c.planned_meal_id is not null and pl.kcal is null)
  ) g on true
  left join lateral (      -- what somebody recorded
    select sum(x.kcal) as kcal, sum(x.protein_g) as protein_g,
           case when count(x.carbs_g) = count(*) then sum(private.total_carbs(x.carbs_g, x.fiber_g)) end as total_carbs_g, case when count(x.fat_g) = count(*) then sum(x.fat_g) end as fat_g,
           sum(coalesce(x.kcal_low, x.kcal)) as kcal_low, sum(coalesce(x.kcal_high, x.kcal)) as kcal_high,
           sum(coalesce(x.protein_low, x.protein_g)) as protein_low, sum(coalesce(x.protein_high, x.protein_g)) as protein_high,
           bool_or(x.kind = 'estimate') as is_estimate, bool_or(x.fiber_partial) as fiber_partial, sum(x.missing_count + case when x.kcal is null or x.protein_g is null then 1 else 0 end) as missing_count
    from public.intake_items x where x.intake_meal_id = c.intake_id
  ) r on true
  left join lateral (
    select 0::numeric as kcal, 0::numeric as protein_g, 0::numeric as total_carbs_g, 0::numeric as fat_g, 0::numeric as kcal_low, 0::numeric as kcal_high, 0::numeric as protein_low, 0::numeric as protein_high,
           false as is_estimate, 0::bigint as missing_count, false as fiber_partial where c.status = 'skipped'
    union all select r.kcal, r.protein_g, r.total_carbs_g, r.fat_g, r.kcal_low, r.kcal_high, r.protein_low, r.protein_high, r.is_estimate, r.missing_count, r.fiber_partial where r.kcal is not null
    union all select g.kcal, g.protein_g, null, null, g.kcal_low, g.kcal_high, g.protein_low, g.protein_high, true, coalesce(g.missing_count, 0), false
      where g.kcal is not null and ((c.status = 'elsewhere' and r.kcal is null) or (c.intake_id is null and c.is_over))
    union all select pl.kcal, pl.protein_g, pl.total_carbs_g, pl.fat_g, pl.kcal, pl.kcal, pl.protein_g, pl.protein_g, false, pl.missing_count, pl.fiber_partial
      where pl.kcal is not null and c.intake_id is null and c.is_over and not c.is_away
  ) n on true
$$;

-- What each person ate per day. label, for the whole day:
--   complete   all three meals known                 estimate  the same, but at least one is a guess: show the range
--   at_least   a meal is unknown, or a food has no nutrition    unknown  nothing known about a past day
--   so_far     today, meals still to come            planned   nothing recorded yet, today or later
-- assumed = meals counted as planned because nobody said otherwise. planned_* = what the meals still to come should bring; not part of kcal and protein_g.
create function public.day_totals(p_from date, p_to date, p_eater_id uuid default null)
returns table (eater_id uuid, date date, kcal numeric, protein_g numeric, total_carbs_g numeric, fat_g numeric, kcal_low numeric, kcal_high numeric, protein_low numeric, protein_high numeric,
               known int, assumed int, estimated int, unknown int, still_open int, missing_count int, fiber_partial boolean, planned_kcal numeric, planned_protein_g numeric, label text)
language sql stable security invoker set search_path = '' as $$
  with cells as (
    select x.*, x.kcal is null and x.intake_meal_id is null and x.date >= private.today() as open from public.day_slots(p_from, p_to, p_eater_id) x
  ), days as (
    select c.eater_id, c.date, sum(c.kcal) as kcal, sum(c.protein_g) as protein_g,
           case when count(c.total_carbs_g) = count(c.kcal) then sum(c.total_carbs_g) end as total_carbs_g, case when count(c.fat_g) = count(c.kcal) then sum(c.fat_g) end as fat_g,
           sum(c.kcal_low) as kcal_low, sum(c.kcal_high) as kcal_high, sum(c.protein_low) as protein_low, sum(c.protein_high) as protein_high,
           count(c.kcal)::int as known, (count(*) filter (where c.state = 'assumed'))::int as assumed, (count(*) filter (where c.is_estimate))::int as estimated,
           (count(*) filter (where c.kcal is null and not c.open))::int as unknown, (count(*) filter (where c.open))::int as still_open,
           sum(c.missing_count)::int as missing_count, bool_or(c.fiber_partial) as fiber_partial,
           sum(c.planned_kcal) filter (where c.open) as planned_kcal, sum(c.planned_protein_g) filter (where c.open) as planned_protein_g
    from cells c group by c.eater_id, c.date
  )
  select d.*, case when d.known = 0 and d.unknown = 0 then 'planned' when d.known = 0 and d.still_open = 0 then 'unknown' when d.still_open > 0 then 'so_far'
                   when d.unknown > 0 or d.missing_count > 0 then 'at_least' when d.estimated > 0 then 'estimate' else 'complete' end
  from days d
$$;

-- ---- have / check / missing -----------------------------------------------------------------------------------------

-- For the planned days in p_dates (past ones do not count) plus staples: is it at home?
--   have     seen recently, and even the low guess is enough. Without an amount: at most half a pack is needed
--   missing  known to be gone, or even the high guess is not enough, or a planned ingredient nobody ever recorded; a staple also when nearly empty
--   check    everything in between: may not be enough, not seen for a while, or meals used a lot of it
-- Food for planned days that come earlier but are not in p_dates is set aside first (reserved_g). Not being in a photo is never a reason for "missing".
-- short_g = what to buy; for "check" what to buy if it turns out not to be there.
create function private.home_check(p_dates date[])
returns table (product_id uuid, name text, aisle text, need_g numeric, have_g numeric, reserved_g numeric, short_g numeric, state text, source text, last_seen_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  with uses as (
    select i.product_id, i.grams * pc.batch_factor as g, m.date
    from public.planned_meals m
    join public.planned_components pc on pc.planned_meal_id = m.id
    join public.recipe_ingredients i on i.component_id = pc.recipe_component_id
    where m.status = 'planned' and m.leftover_of is null
      -- still open for somebody; if everyone recorded something else, this meal was not cooked
      and exists (select 1 from public.planned_meal_eaters e where e.planned_meal_id = m.id and e.status = 'eating'
                  and not exists (select 1 from public.intake_meals r where r.eater_id = e.eater_id and r.date = e.date and r.slot = e.slot))
    union all
    select b.product_id, b.grams, m.date from public.planned_boosters b join public.planned_meals m on m.id = b.planned_meal_id
    where m.status = 'planned' and not exists (select 1 from public.intake_meals r where r.eater_id = b.eater_id and r.date = m.date and r.slot = m.slot)
  ), stock as (
    select s.product_id, sum(s.est_g) as est, sum(s.low_g) filter (where not s.is_stale) as low,
           case when bool_or(s.high_g is null) then null else sum(s.high_g) end as high,
           bool_or(s.est_g is null or s.est_g > 0) as any_left, bool_and(s.is_low) filter (where s.est_g is distinct from 0) as is_low,
           bool_and(s.is_stale) filter (where s.est_g is distinct from 0) as is_stale, max(s.last_seen_at) as seen
    from public.stock_amounts s group by s.product_id
  ), need as (
    select u.product_id, bool_or(u.date >= private.today() and u.date = any (p_dates)) as planned,
           coalesce(sum(u.g) filter (where u.date >= private.today() and u.date = any (p_dates)), 0) as g,
           coalesce(sum(u.g) filter (where u.date >= private.today() and u.date <> all (p_dates) and u.date < (select max(d) from unnest(p_dates) d)), 0) as before_g
    from uses u group by u.product_id
  ), joined as (
    select p.id, p.name, p.aisle, coalesce(n.planned, false) as planned, p.is_staple, coalesce(n.g, 0) / p.usable_fraction as g, coalesce(n.before_g, 0) / p.usable_fraction as before_g,
           case when s.est is not null then greatest(s.est - coalesce(n.before_g, 0) / p.usable_fraction, 0) end as est,      -- greatest() alone would turn unknown into 0
           greatest(coalesce(s.low, 0) - coalesce(n.before_g, 0) / p.usable_fraction, 0) as low,
           greatest(s.high - coalesce(n.before_g, 0) / p.usable_fraction, 0) as high, s.high is null as open_ended,
           s.product_id is not null as recorded, coalesce(s.any_left, false) as any_left, coalesce(s.is_low, false) as is_low, coalesce(s.is_stale, false) as is_stale, s.seen
    from public.products p left join need n on n.product_id = p.id left join stock s on s.product_id = p.id
    where not p.never_buy and p.archived_at is null and (n.planned or p.is_staple)
  ), judged as (
    select j.*, case
        when not j.recorded then case when j.is_staple or j.g = 0 then 'check' else 'missing' end   -- never recorded: a staple or a pinch of something is probably there
        when not j.any_left then 'missing'
        when j.g > 0 and not j.open_ended and j.high < 0.95 * j.g then 'missing'
        when j.is_staple and j.is_low then 'missing'
        when j.g > 0 and j.low < 0.95 * j.g then 'check'
        when j.is_stale then 'check'
        else 'have' end as st
    from joined j
  )
  select id, name, aisle, round(g, 1), round(est, 1), round(before_g, 1),
         case when st = 'have' then 0 when st = 'missing' then round(greatest(g - coalesce(est, 0), 0), 1) when open_ended then round(g, 1) else round(greatest(g - low, 0), 1) end, st,
         case when planned then 'plan' else 'staple' end, seen
  from judged
$$;

create function public.home_check(p_dates date[])
returns table (product_id uuid, name text, aisle text, need_g numeric, have_g numeric, reserved_g numeric, short_g numeric, state text, source text, last_seen_at timestamptz)
language plpgsql security invoker set search_path = '' as $$
begin
  perform private.lock_household();
  perform public.settle_past_meals();
  return query select * from private.home_check(p_dates);
end $$;

-- ---- shopping list ----------------------------------------------------------------------------------------------------

-- Bring the open list, if there is one, in line with plan and stock. Never touches check marks or bought amounts.
create function public.sync_shopping_list() returns void
language plpgsql security invoker set search_path = '' as $$
declare v_list public.shopping_lists;
begin
  perform private.lock_household();
  perform private.settle();
  select * into v_list from public.shopping_lists where closed_at is null for update;
  if not found then return; end if;
  with h as materialized (
    select * from private.home_check(v_list.dates) x where x.state <> 'have'
  ), gone as (       -- no longer needed and nothing bought
    delete from public.shopping_items i where i.list_id = v_list.id and i.source <> 'manual' and i.checked_at is null
      and not exists (select 1 from h where h.product_id = i.product_id)
  ), settled as (    -- bought or typed in by hand, and nothing more is needed
    update public.shopping_items i set need_g = i.bought_g where i.list_id = v_list.id and (i.source = 'manual' or i.checked_at is not null)
      and i.product_id is not null and i.need_g <> i.bought_g and not exists (select 1 from h where h.product_id = i.product_id)
  )
  insert into public.shopping_items as si (list_id, source, state, product_id, label, aisle, need_g)
    select v_list.id, h.source, case h.state when 'missing' then 'buy' else 'check' end, h.product_id, h.name, h.aisle, ceil(h.short_g / 5) * 5 from h
  on conflict (list_id, product_id) do update
    -- what is short now, on top of what this list already brought home (that is part of the stock by now)
    set need_g = si.bought_g + case when si.checked_at is not null and excluded.state = 'check' then 0 else excluded.need_g end,
        label = excluded.label, aisle = excluded.aisle,
        state = case when si.checked_at is null then excluded.state else si.state end,
        source = case when si.source = 'manual' then 'manual' else excluded.source end;
end $$;

-- Make a list for these days, or change the days of the open one. Without days: a list for staples and manual items.
-- Manual items nobody bought on the last list come along.
create function public.create_shopping_list(p_dates date[] default null) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare v_id uuid;
begin
  perform private.lock_household();
  insert into public.shopping_lists as l (dates) values (coalesce(p_dates, '{}'))
  on conflict (household_id) where closed_at is null do update set dates = coalesce(p_dates, l.dates)
  returning id into v_id;
  update public.shopping_items set list_id = v_id
    where source = 'manual' and checked_at is null
      and list_id = (select l.id from public.shopping_lists l where l.closed_at is not null order by l.closed_at desc, l.id limit 1)
      and not exists (select 1 from public.shopping_items o where o.list_id = v_id and o.product_id = shopping_items.product_id);
  perform public.sync_shopping_list();
  return v_id;
end $$;

create function public.close_shopping_list(p_list_id uuid) returns void
language sql security invoker set search_path = '' as $$
  update public.shopping_lists set closed_at = coalesce(closed_at, now()) where id = p_list_id
$$;

-- ---- stock ------------------------------------------------------------------------------------------------------------

-- Add or take grams at one place. Keeps pieces as pieces, and unknown as unknown. Returns what really changed; an amount never goes below zero.
-- p_seen false = food goes back on paper (a corrected record), nobody looked at it.
create function private.change_stock(p_product uuid, p_location text, p_delta numeric, p_rough boolean, p_seen boolean default true) returns numeric
language plpgsql security invoker set search_path = '' as $$
declare r public.stock_items; v_est numeric; v_new numeric; v_unit_g numeric;
begin
  if p_delta > 0 then
    insert into public.stock_items (product_id, location, amount, unit, is_rough) values (p_product, p_location, 0, 'g', false) on conflict (product_id, location) do nothing;
  end if;
  select * into r from public.stock_items where product_id = p_product and location = p_location for update;
  if not found then return 0; end if;
  select est_g into v_est from public.stock_amounts where id = r.id;
  if v_est is null then                                                  -- nobody knows how much: only the lower bound moves
    update public.stock_items s set at_least_g = private.floor_g(s.at_least_g, s.level, coalesce(s.pack_g, p.pack_g)) + p_delta, level = null,
        needs_check = s.needs_check and (p_delta <= 0 or not p_seen), last_seen_at = case when p_delta > 0 and p_seen then now() else s.last_seen_at end
      from public.products p where p.id = s.product_id and s.id = r.id;
    return p_delta;
  end if;
  v_new := greatest(v_est + p_delta, 0);
  select case r.unit when 'piece' then p.piece_g when 'pack' then coalesce(r.pack_g, p.pack_g) end into v_unit_g from public.products p where p.id = p_product;
  update public.stock_items set
    amount = v_new / coalesce(v_unit_g, 1), unit = case when v_unit_g is null then 'g' else r.unit end, level = null,
    is_rough = p_rough or (v_est > 0 and r.is_rough),
    needs_check = r.needs_check and (p_delta <= 0 or not p_seen),
    last_seen_at = case when p_delta > 0 and p_seen then now() else r.last_seen_at end,
    counted_at = case when p_delta > 0 and p_seen and v_est = 0 then now() else r.counted_at end
  where id = r.id;
  return v_new - v_est;
end $$;

-- A scan or a correction: this product is at this place. Anything not mentioned stays as it was: not in the photo is not gone.
-- Without an amount it is simply there, and an amount known from before stays. The same product twice in one call: the higher count, never the sum,
-- because two photos may show the same pack. needs_check = start as "look first".
-- p: [{product_id, location, amount, unit, level, pack_g, is_rough, needs_check, is_staple}]; is_staple null = unchanged
create function public.set_stock(p jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  perform private.lock_household();
  perform public.settle_past_meals();
  update public.products pr set is_staple = r.is_staple from jsonb_to_recordset(p) r(product_id uuid, is_staple boolean) where pr.id = r.product_id and pr.is_staple <> r.is_staple;
  insert into public.stock_items as s (product_id, location, amount, unit, level, pack_g, is_rough, needs_check)
    select distinct on (r.product_id, r.location) r.product_id, r.location, r.amount, r.unit, r.level, r.pack_g, coalesce(r.is_rough, true), coalesce(r.needs_check, false)
    from jsonb_to_recordset(p) r(product_id uuid, location text, amount numeric, unit text, level text, pack_g numeric, is_rough boolean, needs_check boolean)
    join public.products pr on pr.id = r.product_id
    order by r.product_id, r.location, private.amount_g(r.amount, r.unit, r.level, pr.piece_g, coalesce(r.pack_g, pr.pack_g)) desc nulls last, r.amount desc nulls last
  on conflict (product_id, location) do update set
    amount = excluded.amount, unit = excluded.unit, level = excluded.level, pack_g = coalesce(excluded.pack_g, s.pack_g), is_rough = excluded.is_rough, at_least_g = null,
    needs_check = excluded.needs_check, last_seen_at = now(), counted_at = now()
    where num_nonnulls(excluded.amount, excluded.level) = 1 or s.amount = 0 or (s.amount is null and s.level is null);
  -- seen again without an amount: what was known stays, only the date is new
  update public.stock_items s set last_seen_at = now(), needs_check = coalesce(r.needs_check, false)
    from jsonb_to_recordset(p) r(product_id uuid, location text, needs_check boolean)
    where s.product_id = r.product_id and s.location = r.location and s.last_seen_at < now();
  perform public.sync_shopping_list();
end $$;

-- "Have it, check", and "I already have this" on a normal line. Enough: at least the need is there, and the line goes.
-- Not enough: stock becomes zero and it is a normal line. Either way the product is no longer "check". A repeated answer changes nothing.
create function public.answer_check(p_item_id uuid, p_enough boolean) returns void
language plpgsql security invoker set search_path = '' as $$
declare i public.shopping_items; v_need numeric; v_loc text; v_est numeric; v_low boolean;
begin
  perform private.lock_household();
  perform public.settle_past_meals();
  select * into i from public.shopping_items where id = p_item_id for update;
  if not found or i.product_id is null or i.checked_at is not null then return; end if;
  select s.location, s.est_g, s.is_low or s.est_g = 0 into v_loc, v_est, v_low from public.stock_amounts s where s.product_id = i.product_id order by s.est_g desc nulls last limit 1;
  if v_loc is null then select p.location into v_loc from public.products p where p.id = i.product_id; end if;
  insert into public.stock_items (product_id, location) values (i.product_id, v_loc) on conflict (product_id, location) do nothing;
  if p_enough then
    select h.need_g + h.reserved_g into v_need from public.shopping_lists l, private.home_check(l.dates) h where l.id = i.list_id and h.product_id = i.product_id;
    v_need := coalesce(v_need, 0);
    -- "enough" is not a number: an amount that fits stays, otherwise it is simply there, at least as much as needed
    update public.stock_items set needs_check = false, last_seen_at = now(), counted_at = now(), is_rough = is_rough and v_need = 0, at_least_g = null
      where product_id = i.product_id and location = v_loc and v_est >= v_need and not v_low and (level is null or v_need = 0);
    if not found then
      update public.stock_items set needs_check = false, last_seen_at = now(), counted_at = now(), amount = null, unit = null, level = null, is_rough = true, at_least_g = nullif(v_need, 0)
        where product_id = i.product_id and location = v_loc;
    end if;
  else
    update public.stock_items set amount = 0, unit = 'g', level = null, is_rough = false, at_least_g = null, needs_check = false, last_seen_at = now(), counted_at = now()
      where product_id = i.product_id;
  end if;
  perform public.sync_shopping_list();
end $$;

-- What a need means at the shelf: whole packs, 5 % short is fine. Without a pack size, the need itself. Same rule as buyText() in shopping.ts.
create function private.buy_g(p_need numeric, p_pack numeric) returns numeric
language sql immutable parallel safe set search_path = '' as $$
  select case when p_pack is null then p_need else greatest(1, ceil(p_need / p_pack - 0.05)) * p_pack end
$$;

-- Tick or untick. Without p_bought_g: what the line shows, in whole packs of that store. p_bought_g is the total bought on this list,
-- so a repeated call changes nothing. Everything bought goes to stock, also what a big pack brings beyond the need;
-- p_freeze_g of it goes to the freezer. Remembers the store and, if given, its pack size.
create function public.check_item(p_item_id uuid, p_checked boolean, p_bought_g numeric default null, p_store_id uuid default null,
                                  p_freeze_g numeric default 0, p_pack_g numeric default null) returns void
language plpgsql security invoker set search_path = '' as $$
declare i public.shopping_items; v_total numeric; v_delta numeric; v_loc text; v_back numeric; v_freeze numeric; v_store uuid; v_pack numeric; v_settled int;
begin
  perform private.lock_household();
  v_settled := private.settle();
  select * into i from public.shopping_items where id = p_item_id for update;
  if not found then raise exception 'item not found' using errcode = 'P0002'; end if;
  -- a store is learned from where somebody is or what they chose, never from the app's own suggestion
  select coalesce(p_store_id, case when not l.is_suggested_store then l.store_id end), l.pack_g into v_store, v_pack from public.shopping_lines l where l.id = i.id;
  if p_store_id is not null then
    select coalesce(ps.pack_g, p.pack_g) into v_pack from public.products p left join public.product_stores ps on ps.product_id = p.id and ps.store_id = p_store_id where p.id = i.product_id;
  end if;
  v_total := case when not p_checked then 0
                  when p_bought_g is not null then p_bought_g
                  when i.checked_at is not null and i.bought_g >= 0.95 * i.need_g then i.bought_g          -- already done
                  else i.bought_g + private.buy_g(greatest(i.need_g - i.bought_g, 0), coalesce(p_pack_g, v_pack)) end;
  v_delta := v_total - i.bought_g;

  update public.shopping_items set bought_g = v_total, state = 'buy', store_id = case when p_checked then v_store else store_id end,
    checked_at = case when p_checked then coalesce(checked_at, now()) end, checked_by = case when p_checked then coalesce(checked_by, auth.uid()) end where id = i.id;
  if i.product_id is null then
    if v_settled > 0 then perform public.sync_shopping_list(); end if;
    return;
  end if;

  select location into v_loc from public.products where id = i.product_id;
  if v_delta > 0 then
    v_freeze := least(greatest(coalesce(p_freeze_g, 0), 0), v_delta);
    if v_freeze > 0 then perform private.change_stock(i.product_id, 'freezer', v_freeze, false); end if;
    if v_delta > v_freeze then perform private.change_stock(i.product_id, v_loc, v_delta - v_freeze, false); end if;
  elsif v_delta < 0 then
    v_back := private.change_stock(i.product_id, v_loc, v_delta, false);                 -- negative
    if v_back > v_delta and v_loc <> 'freezer' then perform private.change_stock(i.product_id, 'freezer', v_delta - v_back, false); end if;
  elsif p_checked and i.checked_at is null then                                          -- bought, size unknown: "some"
    insert into public.stock_items as s (product_id, location) values (i.product_id, v_loc)
    on conflict (product_id, location) do update set needs_check = false, last_seen_at = now(), counted_at = now(), amount = null, unit = null, level = null, is_rough = true, at_least_g = null;
  end if;
  if p_checked and v_store is not null then
    insert into public.product_stores as ps (product_id, store_id, pack_g, last_used_at) values (i.product_id, v_store, p_pack_g, now())
    on conflict (product_id, store_id) do update set last_used_at = now(), pack_g = coalesce(excluded.pack_g, ps.pack_g);
  end if;
  if v_settled > 0 then perform public.sync_shopping_list(); end if;      -- after the tick, so that the line cannot vanish under the finger
end $$;

-- Move a line to another store. The app remembers it for this product, also before anything is bought there.
create function public.move_item(p_item_id uuid, p_store_id uuid) returns void
language plpgsql security invoker set search_path = '' as $$
declare v_product uuid;
begin
  perform private.lock_household();
  if not exists (select 1 from public.stores where id = p_store_id) then raise exception 'store not found' using errcode = 'P0002'; end if;   -- a foreign key alone ignores RLS
  update public.shopping_items set store_id = p_store_id where id = p_item_id returning product_id into v_product;
  if not found then raise exception 'item not found' using errcode = 'P0002'; end if;
  if v_product is not null then
    insert into public.product_stores (product_id, store_id) values (v_product, p_store_id) on conflict (product_id, store_id) do update set last_used_at = now();
  end if;
end $$;

-- ---- products and recipes ---------------------------------------------------------------------------------------------

create function private.source_strength(p text) returns int
language sql immutable parallel safe set search_path = '' as $$
  select case p when 'missing' then 0 when 'generic' then 1 when 'database' then 2 else 3 end
$$;

-- Better source replaces weaker or equal; weaker replaces stronger only with p_force. Returns whether it was applied.
-- Recipes follow at once (they are calculated), planned meals from today on are refreshed, cooked meals and intake never change.
create function public.set_product_nutrition(p_product_id uuid, p_source text, p jsonb, p_ref text default null, p_force boolean default false) returns boolean
language plpgsql security invoker set search_path = '' as $$
begin
  perform private.lock_household();
  update public.products set nutrition_source = p_source, nutrition_ref = p_ref,
    kcal = (p->>'kcal')::numeric, protein_g = (p->>'protein_g')::numeric, carbs_g = (p->>'carbs_g')::numeric, fat_g = (p->>'fat_g')::numeric,
    fiber_g = (p->>'fiber_g')::numeric, sat_fat_g = (p->>'sat_fat_g')::numeric, sugars_g = (p->>'sugars_g')::numeric, sodium_mg = (p->>'sodium_mg')::numeric,
    label = coalesce(nullif(p->'label_as_printed', 'null'::jsonb), label)
  where id = p_product_id and (p_force or private.source_strength(p_source) >= private.source_strength(nutrition_source));
  if not found then return false; end if;
  perform public.refresh_planned_nutrition(array(select c.recipe_id from public.recipe_ingredients i join public.recipe_components c on c.id = i.component_id where i.product_id = p_product_id));
  return true;
end $$;

-- New product with its measures. p is ProductInput in snake_case, id from the client. Calling it again changes nothing.
create function public.save_product(p jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare v_id uuid := (p->>'id')::uuid; n jsonb := p->'per_100g';
begin
  insert into public.products (id, name, brand, aisle, food_group, location, nutrition_source, nutrition_ref, kcal, protein_g, carbs_g, fat_g, fiber_g, sat_fat_g, sugars_g, sodium_mg,
    density_g_per_ml, cook_yield, usable_fraction, pack_g, portion_g, piece_g, is_staple, never_buy, booster_g, is_supplement, barcode, photo_id, label, import_id)
  values (v_id, p->>'name', p->>'brand', coalesce(p->>'aisle', 'other'), coalesce(p->>'food_group', 'other'), coalesce(p->>'location', 'cupboard'), p->>'nutrition_source', p->>'nutrition_ref',
    (n->>'kcal')::numeric, (n->>'protein_g')::numeric, (n->>'carbs_g')::numeric, (n->>'fat_g')::numeric, (n->>'fiber_g')::numeric, (n->>'sat_fat_g')::numeric, (n->>'sugars_g')::numeric, (n->>'sodium_mg')::numeric,
    (p->>'density_g_per_ml')::numeric, (p->>'cook_yield')::numeric, coalesce((p->>'usable_fraction')::numeric, 1), (p->>'pack_g')::numeric, (p->>'portion_g')::numeric, (p->>'piece_g')::numeric,
    coalesce((p->>'is_staple')::boolean, false), coalesce((p->>'never_buy')::boolean, false), (p->>'booster_g')::numeric, coalesce((p->>'is_supplement')::boolean, false),
    p->>'barcode', (p->>'photo_id')::uuid, nullif(p->'label_as_printed', 'null'::jsonb), (p->>'import_id')::uuid)
  on conflict (id) do nothing;
  insert into public.product_measures (product_id, unit, grams, source)
    select v_id, x.unit, x.grams, x.source from jsonb_to_recordset(coalesce(p->'measures', '[]')) x(unit text, grams numeric, source text)
  on conflict (product_id, unit) do nothing;
  return v_id;
end $$;

-- Insert or replace a recipe with its components and ingredients in one transaction. p is RecipeInput in snake_case.
create function public.save_recipe(p jsonb, p_recipe_id uuid default null) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid := coalesce(p_recipe_id, (p->>'id')::uuid, gen_random_uuid());   -- a new recipe gets its id from the client
  c jsonb; v_component uuid; c_pos int := 0;
begin
  insert into public.recipes (id, title, servings, import_id)
  values (v_id, p->>'title', (p->>'servings')::numeric, (p->>'import_id')::uuid) on conflict (id) do nothing;
  update public.recipes set
    title = p->>'title', short_title = p->>'short_title', servings = (p->>'servings')::numeric, total_minutes = (p->>'total_minutes')::smallint,
    slots = array(select jsonb_array_elements_text(p->'slots')),
    tags  = array(select jsonb_array_elements_text(coalesce(p->'tags', '[]'))),
    steps = coalesce(nullif(p->'steps', 'null'::jsonb), '[]'),
    source_type = coalesce(p->>'source_type', 'manual'), source_url = p->>'source_url', source_site = p->>'source_site',
    stated_nutrition = nullif(nullif(p->'stated_per_serving', '[]'::jsonb), 'null'::jsonb), photo_id = (p->>'photo_id')::uuid
  where id = v_id;
  if not found then raise exception 'recipe not found' using errcode = 'P0002'; end if;

  -- Parts keep their id, so planned meals stay linked to the right one after an edit, a removal or a reorder.
  -- A planned meal whose part was removed keeps its own copy and is no longer refreshed.
  delete from public.recipe_components where recipe_id = v_id
    and id not in (select (x->>'id')::uuid from jsonb_array_elements(p->'components') x where x->>'id' is not null);
  for c in select * from jsonb_array_elements(p->'components') loop
    insert into public.recipe_components as rc (id, recipe_id, position, name, role, cooked_weight_g)
    values (coalesce((c->>'id')::uuid, gen_random_uuid()), v_id, c_pos, c->>'name', c->>'role', (c->>'cooked_weight_g')::numeric)
    on conflict (id) do update
      set position = excluded.position, name = excluded.name, role = excluded.role, cooked_weight_g = excluded.cooked_weight_g
      where rc.recipe_id = v_id
    returning id into v_component;
    if v_component is null then raise exception 'component belongs to another recipe' using errcode = 'P0002'; end if;
    delete from public.recipe_ingredients where component_id = v_component;
    insert into public.recipe_ingredients (component_id, position, product_id, grams, quantity, unit, grams_source, preparation, optional)
    select v_component, (o - 1)::smallint, (i->>'product_id')::uuid, (i->>'grams')::numeric, (i->>'quantity')::numeric, i->>'unit',
           coalesce(i->>'grams_source', 'exact'), i->>'preparation', coalesce((i->>'optional')::boolean, false)
    from jsonb_array_elements(c->'ingredients') with ordinality as t(i, o);
    c_pos := c_pos + 1;
  end loop;
  return v_id;
end $$;

-- "You already have this one": recipes imported from the same page.
create function public.find_recipe_by_url(p_url text) returns table (id uuid, title text)
language sql stable security invoker set search_path = '' as $$
  select r.id, r.title from public.recipes r where r.source_key = private.url_key(p_url) and r.archived_at is null
$$;

-- Save everything a review contains in one go. A second tap finds the import already saved and does nothing.
-- p: {products: [ProductInput], nutrition: [{product_id, source, per_100g, ref}], aliases: [{alias, product_id}], recipes: [RecipeInput], stock: [StockItemInput]}
create function public.save_import(p_import_id uuid, p jsonb) returns boolean
language plpgsql security invoker set search_path = '' as $$
declare v_status text; x jsonb;
begin
  perform private.lock_household();
  select status into v_status from public.imports where id = p_import_id for update;
  if not found then raise exception 'import not found' using errcode = 'P0002'; end if;
  if v_status = 'saved' then return false; end if;
  for x in select * from jsonb_array_elements(coalesce(p->'products', '[]')) loop perform public.save_product(x || jsonb_build_object('import_id', p_import_id)); end loop;
  for x in select * from jsonb_array_elements(coalesce(p->'nutrition', '[]')) loop
    perform public.set_product_nutrition((x->>'product_id')::uuid, x->>'source', (x->'per_100g') || jsonb_build_object('label_as_printed', x->'label_as_printed'), x->>'ref');
  end loop;
  insert into public.product_aliases (alias, product_id)
    select lower(btrim(a.alias)), a.product_id from jsonb_to_recordset(coalesce(p->'aliases', '[]')) a(alias text, product_id uuid)
  on conflict (household_id, alias) do update set product_id = excluded.product_id;
  for x in select * from jsonb_array_elements(coalesce(p->'recipes', '[]')) loop perform public.save_recipe(x || jsonb_build_object('import_id', p_import_id)); end loop;
  if jsonb_array_length(coalesce(p->'stock', '[]')) > 0 then perform public.set_stock(p->'stock'); end if;
  update public.imports set status = 'saved' where id = p_import_id;
  return true;
end $$;

-- ---- first run ----------------------------------------------------------------------------------------------------------

-- From today on, this person usually eats these meals elsewhere, and all others with us. p: [{weekday, slot, estimate | null}]
-- Meals that are planned already do not change.
create function public.set_usual_meals(p_eater_id uuid, p jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  perform private.lock_household();
  if not exists (select 1 from public.eaters where id = p_eater_id) then raise exception 'person not found' using errcode = 'P0002'; end if;
  delete from public.usual_meals where eater_id = p_eater_id and effective_from >= private.today();
  insert into public.usual_meals (eater_id, weekday, slot, effective_from, is_away, estimate)
    select p_eater_id, a.weekday, a.slot, private.today(), true, nullif(a.estimate, 'null'::jsonb) from jsonb_to_recordset(p) a(weekday smallint, slot text, estimate jsonb);
  insert into public.usual_meals (eater_id, weekday, slot, effective_from, is_away)          -- the others eat with us again
    select distinct p_eater_id, u.weekday, u.slot, private.today(), false from public.usual_meals u where u.eater_id = p_eater_id
  on conflict do nothing;
end $$;

-- The first adult to open the app names the eaters, sets targets and says who usually eats elsewhere. Works once: whoever comes second,
-- or taps twice, gets already_set_up and nothing changes. Later edits: eaters and eater_targets directly, usual meals with set_usual_meals().
-- p: [{id, name, is_me, target_mode, target: {kcal_min, kcal_target, kcal_max, protein_g, carbs_g, fat_g, fiber_g, review_on} | null, usually_away: [{weekday, slot, estimate}]}]
-- Returns created | already_set_up | not_a_member
create function public.setup_eaters(p jsonb) returns text
language plpgsql security invoker set search_path = '' as $$
declare e jsonb;
begin
  perform private.lock_household();
  if private.my_household_id() is null then return 'not_a_member'; end if;
  if exists (select 1 from public.eaters) then return 'already_set_up'; end if;
  insert into public.eaters (id, name, user_id, target_mode, position)
    select (x->>'id')::uuid, x->>'name', case when (x->>'is_me')::boolean then auth.uid() end, coalesce(x->>'target_mode', 'range'), o - 1
    from jsonb_array_elements(p) with ordinality t(x, o);
  insert into public.eater_targets (eater_id, effective_from, kcal_min, kcal_target, kcal_max, protein_g, carbs_g, fat_g, fiber_g, review_on)
    select (x->>'id')::uuid, private.today(), t.kcal_min, t.kcal_target, t.kcal_max, t.protein_g, t.carbs_g, t.fat_g, t.fiber_g, t.review_on
    from jsonb_array_elements(p) x
    cross join lateral jsonb_to_record(x->'target') t(kcal_min numeric, kcal_target numeric, kcal_max numeric, protein_g numeric, carbs_g numeric, fat_g numeric, fiber_g numeric, review_on date)
    where jsonb_typeof(x->'target') = 'object';
  for e in select * from jsonb_array_elements(p) loop
    perform public.set_usual_meals((e->>'id')::uuid, coalesce(e->'usually_away', '[]'));
  end loop;
  return 'created';
end $$;

-- ---- plan ---------------------------------------------------------------------------------------------------------------

-- Copy current recipe nutrition into planned meals from today on. Past, cooked and cancelled meals are never touched.
-- Returns the affected meals; the app then recalculates their portions.
create function public.refresh_planned_nutrition(p_recipe_ids uuid[]) returns setof uuid
language sql security invoker set search_path = '' as $$
  select private.lock_household();       -- like everything that writes meals, or two of them wait for each other
  with changed as (
    update public.planned_components pc set
      name = n.name, role = n.role, missing_count = n.missing_count, cooked_g = round(n.new_g, 1), fiber_partial = n.fiber_partial,
      kcal      = n.kcal      * pc.batch_factor * 100 / n.new_g,
      protein_g = n.protein_g * pc.batch_factor * 100 / n.new_g,
      carbs_g   = n.carbs_g   * pc.batch_factor * 100 / n.new_g,
      fat_g     = n.fat_g     * pc.batch_factor * 100 / n.new_g,
      fiber_g   = n.fiber_g   * pc.batch_factor * 100 / n.new_g
    from (
      select c.id as planned_component_id, case when c.cooked_g_measured then c.cooked_g else v.cooked_g * c.batch_factor end as new_g, v.*
      from public.planned_components c
      join public.planned_meals m on m.id = c.planned_meal_id
      join public.component_nutrition v on v.recipe_component_id = c.recipe_component_id
      where v.recipe_id = any (p_recipe_ids) and m.status = 'planned' and m.date >= private.today()
    ) n
    where pc.id = n.planned_component_id
    returning pc.planned_meal_id
  )
  update public.planned_meals set updated_at = now() where id in (select planned_meal_id from changed) returning id   -- Realtime watches this table
$$;

-- A leftover meal goes its own way: the meal it came from cooks that much less, if it is not in the pot yet.
create function private.unlink_leftover(p_id uuid) returns void
language plpgsql security invoker set search_path = '' as $$
declare v_source uuid;
begin
  select m.leftover_of into v_source from public.planned_meals m where m.id = p_id;
  if v_source is null then return; end if;
  update public.planned_meals set leftover_of = null where id = p_id;
  if exists (select 1 from public.planned_meals where id = v_source and status = 'planned' and date >= private.today()) then
    update public.planned_components c set batch_factor = c.batch_factor * n.g / c.cooked_g, cooked_g = n.g
      from public.planned_components l
      cross join lateral (select greatest(sc.cooked_g - l.cooked_g, (select sum(o.grams) from public.portions o where o.planned_component_id = sc.id), 5) as g
                          from public.planned_components sc where sc.planned_meal_id = v_source and sc.recipe_component_id = l.recipe_component_id) n
      where l.planned_meal_id = p_id and c.planned_meal_id = v_source and c.recipe_component_id = l.recipe_component_id and not c.cooked_g_measured and n.g < c.cooked_g;
    update public.planned_meals s set extra_servings = 0
      where s.id = v_source and not exists (select 1 from public.planned_meals o where o.leftover_of = v_source and o.status <> 'cancelled');
  end if;
end $$;

-- Is this still the meal the person was looking at? p is that meal as their phone showed it: {recipe_id, title, date, slot, status}.
-- Date and slot count too: when two dinners trade places, each keeps its id. Without p the answer is no.
create function private.as_seen(m public.planned_meals, p jsonb) returns boolean
language sql stable set search_path = '' as $$
  select coalesce((p->>'date')::date = m.date and p->>'slot' = m.slot
                  and case when m.recipe_id is null then p->>'recipe_id' is null and p->>'title' = m.title else (p->>'recipe_id')::uuid = m.recipe_id end, false)
$$;

create function private.write_planned_meal(p jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare v_id uuid := (p->>'id')::uuid; v_status text;
begin
  select status into v_status from public.planned_meals where id = v_id for update;
  if v_status = 'cooked' then raise exception 'this meal was already eaten' using errcode = 'P0001'; end if;
  insert into public.planned_meals as m (id, date, slot, recipe_id, leftover_of, title, is_pinned, extra_servings)
  values (v_id, (p->>'date')::date, p->>'slot', (p->>'recipe_id')::uuid, (p->>'leftover_of')::uuid,
          p->>'title', coalesce((p->>'is_pinned')::boolean, false), coalesce((p->>'extra_servings')::numeric, 0))
  on conflict (id) do update set date = excluded.date, slot = excluded.slot, recipe_id = excluded.recipe_id, status = 'planned',
    leftover_of = excluded.leftover_of, title = excluded.title, is_pinned = excluded.is_pinned, extra_servings = excluded.extra_servings;

  -- A part that is still the same keeps its id: another phone may be about to weigh it or to record how much of it was eaten.
  delete from public.planned_components c where c.planned_meal_id = v_id and not exists (
    select 1 from jsonb_to_recordset(coalesce(p->'components', '[]')) x(position smallint, recipe_component_id uuid)
    where x.position = c.position and x.recipe_component_id is not distinct from c.recipe_component_id);
  delete from public.planned_boosters where planned_meal_id = v_id;
  delete from public.planned_meal_eaters where planned_meal_id = v_id;
  insert into public.planned_meal_eaters (planned_meal_id, eater_id, date, slot, status, estimate)
    select v_id, e.eater_id, (p->>'date')::date, p->>'slot', coalesce(e.status, 'eating'), nullif(e.estimate, 'null'::jsonb)
    from jsonb_to_recordset(p->'eaters') e(eater_id uuid, status text, estimate jsonb);
  insert into public.planned_components (planned_meal_id, recipe_component_id, position, name, role, batch_factor, cooked_g, cooked_g_measured,
                                         kcal, protein_g, carbs_g, fat_g, fiber_g, fiber_partial, missing_count)
    select v_id, c.recipe_component_id, c.position, c.name, c.role, c.batch_factor, c.cooked_g, coalesce(c.cooked_g_measured, false),
           c.kcal, c.protein_g, c.carbs_g, c.fat_g, coalesce(c.fiber_g, 0), coalesce(c.fiber_partial, false), coalesce(c.missing_count, 0)
    from jsonb_to_recordset(coalesce(p->'components', '[]')) c(recipe_component_id uuid, position smallint, name text, role text, batch_factor numeric, cooked_g numeric,
      cooked_g_measured boolean, kcal numeric, protein_g numeric, carbs_g numeric, fat_g numeric, fiber_g numeric, fiber_partial boolean, missing_count smallint)
  on conflict (planned_meal_id, position) do update set name = excluded.name, role = excluded.role, batch_factor = excluded.batch_factor, cooked_g = excluded.cooked_g,
    cooked_g_measured = excluded.cooked_g_measured, kcal = excluded.kcal, protein_g = excluded.protein_g, carbs_g = excluded.carbs_g, fat_g = excluded.fat_g,
    fiber_g = excluded.fiber_g, fiber_partial = excluded.fiber_partial, missing_count = excluded.missing_count;
  insert into public.portions (planned_component_id, planned_meal_id, eater_id, grams, is_locked)
    select pc.id, v_id, x.eater_id, x.grams, coalesce(x.is_locked, false)
    from jsonb_to_recordset(coalesce(p->'portions', '[]')) x(position smallint, eater_id uuid, grams numeric, is_locked boolean)
    join public.planned_components pc on pc.planned_meal_id = v_id and pc.position = x.position;
  insert into public.planned_boosters (planned_meal_id, eater_id, product_id, grams, kcal, protein_g, carbs_g, fat_g, fiber_g)
    select v_id, b.eater_id, b.product_id, b.grams, coalesce(pr.kcal, 0), coalesce(pr.protein_g, 0), coalesce(pr.carbs_g, 0), coalesce(pr.fat_g, 0), pr.fiber_g
    from jsonb_to_recordset(coalesce(p->'boosters', '[]')) b(eater_id uuid, product_id uuid, grams numeric)
    join public.products pr on pr.id = b.product_id;
  perform private.take_stock(v_id);        -- a past meal that is corrected gives back what the wrong dish took
  return v_id;
end $$;

-- Save one or more planned meals: a new plan, more days, changed portions, or two meals trading places.
-- Numbers come from portioning.ts, ids from the client. A meal that exists already also needs "expected": that meal as the phone showed it.
-- All or nothing. Returns saved | changed_by_someone_else | cancelled | already_eaten
create function public.save_plan(p_meals jsonb) returns text
language plpgsql security invoker set search_path = '' as $$
declare x jsonb; m public.planned_meals; v_ids uuid[]; r record;
begin
  perform private.lock_household();
  select array_agg((e->>'id')::uuid) into v_ids from jsonb_array_elements(p_meals) e;
  for x in select * from jsonb_array_elements(p_meals) loop
    select * into m from public.planned_meals where id = (x->>'id')::uuid for update;
    if not found then continue; end if;
    if m.status = 'cooked' then return 'already_eaten'; end if;
    -- bringing a cancelled meal back must be meant: the phone has seen that it was cancelled
    if m.status = 'cancelled' and x->'expected'->>'status' is distinct from 'cancelled' then return 'cancelled'; end if;
    if not (private.as_seen(m, x->'expected') or private.as_seen(m, x)) then return 'changed_by_someone_else'; end if;   -- as_seen(x): saved a second time
  end loop;
  delete from public.planned_meal_eaters where planned_meal_id = any (v_ids);       -- so that two meals can trade places
  for x in select * from jsonb_array_elements(p_meals) loop perform private.write_planned_meal(x); end loop;
  -- Leftovers must be the same dish, eaten later. Otherwise the meal is cooked on its own.
  for r in select l.id from public.planned_meals l join public.planned_meals s on s.id = l.leftover_of
           where (l.id = any (v_ids) or s.id = any (v_ids)) and l.status = 'planned'
             and (l.recipe_id is distinct from s.recipe_id or (l.date, private.slot_order(l.slot)) <= (s.date, private.slot_order(s.slot))) loop
    perform private.unlink_leftover(r.id);
  end loop;
  perform public.sync_shopping_list();
  return 'saved';
end $$;

-- "Don't like this": swap the dish. p_expected is the meal as the phone showed it, here and in the functions below.
-- Returns replaced | already | changed_by_someone_else | cancelled | already_eaten | not_found
create function public.replace_meal(p_expected jsonb, p_meal jsonb, p_reaction jsonb default null) returns text
language plpgsql security invoker set search_path = '' as $$
declare m public.planned_meals;
begin
  perform private.lock_household();
  select * into m from public.planned_meals where id = (p_meal->>'id')::uuid for update;
  if not found then return 'not_found'; end if;
  if m.status = 'cooked' then return 'already_eaten'; end if;
  if m.status = 'cancelled' then return 'cancelled'; end if;
  if private.as_seen(m, p_meal) then return 'already'; end if;
  if not private.as_seen(m, p_expected) then return 'changed_by_someone_else'; end if;
  perform private.unlink_leftover(m.id);                                       -- this was a leftover meal
  update public.planned_meals set leftover_of = null where leftover_of = m.id;  -- others wanted its leftovers: they are cooked on their own now
  perform private.write_planned_meal(p_meal);
  if p_reaction is not null then
    insert into public.reactions (id, eater_id, recipe_id, product_id, food_group, reaction, from_date, until_date)
    select (p_reaction->>'id')::uuid, (p_reaction->>'eater_id')::uuid, (p_reaction->>'recipe_id')::uuid, (p_reaction->>'product_id')::uuid, p_reaction->>'food_group',
           'dislike', (p_reaction->>'from_date')::date, (p_reaction->>'until_date')::date
    on conflict (id) do nothing;
  end if;
  perform public.sync_shopping_list();
  return 'replaced';
end $$;

-- Everyone eats elsewhere. Food that was already bought stays in stock. Leftover meals that depended on it become normal meals.
-- Returns cancelled | changed_by_someone_else | already_eaten | not_found
create function public.cancel_meal(p_meal_id uuid, p_expected jsonb) returns text
language plpgsql security invoker set search_path = '' as $$
declare m public.planned_meals;
begin
  perform private.lock_household();
  select * into m from public.planned_meals where id = p_meal_id for update;
  if not found then return 'not_found'; end if;
  if m.status = 'cooked' then return 'already_eaten'; end if;
  if not private.as_seen(m, p_expected) then return 'changed_by_someone_else'; end if;
  if m.status = 'planned' then
    perform private.unlink_leftover(p_meal_id);
    update public.planned_meals set status = 'cancelled' where id = p_meal_id;
    delete from public.portions where planned_meal_id = p_meal_id;
    delete from public.planned_boosters where planned_meal_id = p_meal_id;
    update public.planned_meal_eaters set status = 'away' where planned_meal_id = p_meal_id;
    update public.planned_meals set leftover_of = null where leftover_of = p_meal_id;
    perform private.take_stock(p_meal_id);
    perform public.sync_shopping_list();
  end if;
  return 'cancelled';
end $$;

-- One person eats elsewhere. The others keep their portions, less is cooked. The last person leaving cancels the meal.
-- To come back, or to enter an estimate that changes the other meals of the day, the app recalculates and calls save_plan.
-- Returns cancelled | changed_by_someone_else | already_eaten | not_found
create function public.cancel_for_eater(p_meal_id uuid, p_expected jsonb, p_eater_id uuid, p_estimate jsonb default null) returns text
language plpgsql security invoker set search_path = '' as $$
declare m public.planned_meals; v_was text;
begin
  perform private.lock_household();
  select * into m from public.planned_meals where id = p_meal_id for update;
  if not found then return 'not_found'; end if;
  if m.status = 'cooked' then return 'already_eaten'; end if;
  if not private.as_seen(m, p_expected) then return 'changed_by_someone_else'; end if;
  select status into v_was from public.planned_meal_eaters where planned_meal_id = p_meal_id and eater_id = p_eater_id;
  if not found then return 'not_found'; end if;
  if v_was = 'eating' and not exists (select 1 from public.planned_meal_eaters where planned_meal_id = p_meal_id and eater_id <> p_eater_id and status = 'eating') then
    perform public.cancel_meal(p_meal_id, p_expected);
  elsif v_was = 'eating' then
    update public.planned_components c set batch_factor = c.batch_factor * (c.cooked_g - o.grams) / c.cooked_g, cooked_g = c.cooked_g - o.grams
      from public.portions o where o.planned_component_id = c.id and o.planned_meal_id = p_meal_id and o.eater_id = p_eater_id
        and c.cooked_g > o.grams and not c.cooked_g_measured;      -- already weighed: it stays in the pot, as leftovers
    delete from public.planned_components c using public.portions o where o.planned_component_id = c.id and o.planned_meal_id = p_meal_id and o.eater_id = p_eater_id
        and c.cooked_g <= o.grams and not c.cooked_g_measured;     -- only this person was having it
    delete from public.portions where planned_meal_id = p_meal_id and eater_id = p_eater_id;
    delete from public.planned_boosters where planned_meal_id = p_meal_id and eater_id = p_eater_id;
  end if;
  update public.planned_meal_eaters set status = 'away', estimate = nullif(p_estimate, 'null'::jsonb)
    where planned_meal_id = p_meal_id and eater_id = p_eater_id;
  perform private.take_stock(p_meal_id);
  perform public.sync_shopping_list();
  return 'cancelled';
end $$;

-- The pot was weighed. Everyone keeps their share and macros; only the grams on the scale change.
create function public.weigh_component(p_planned_component_id uuid, p_cooked_g numeric, p_remember boolean default true) returns void
language plpgsql security invoker set search_path = '' as $$
declare c public.planned_components; f numeric;
begin
  perform private.lock_household();
  select * into c from public.planned_components where id = p_planned_component_id for update;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
  f := p_cooked_g / c.cooked_g;
  update public.planned_components set cooked_g = p_cooked_g, cooked_g_measured = true, kcal = kcal / f, protein_g = protein_g / f,
    carbs_g = carbs_g / f, fat_g = fat_g / f, fiber_g = fiber_g / f where id = c.id;
  update public.portions set grams = round(grams * f) where planned_component_id = c.id;
  update public.planned_meals set updated_at = now() where id = c.planned_meal_id;      -- Realtime watches this table: the other phone fetches again
  if p_remember then
    update public.recipe_components set cooked_weight_g = p_cooked_g / c.batch_factor where id = c.recipe_component_id;
  end if;
end $$;

-- ---- eaten --------------------------------------------------------------------------------------------------------------

-- When a meal was eaten, for comparing with the moment food was counted. Recorded on the day itself: the time of the first record, which later corrections do not move.
-- Otherwise the usual end of that meal.
create function private.meal_time(p_date date, p_slot text, p_recorded timestamptz default null) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select case when p_recorded is not null and (p_recorded at time zone h.timezone)::date <= p_date then p_recorded
              else (p_date + case p_slot when 'breakfast' then time '10:00' when 'lunch' then time '14:00' else time '20:00' end) at time zone h.timezone end
  from public.households h where h.id = private.my_household_id()
$$;

-- Take an amount from fridge, then cupboard, then freezer, and remember it. Food counted after the meal is left alone: the count already knows about it.
create function private.use_stock(p_meal uuid, p_intake uuid, p_product uuid, p_grams numeric, p_at timestamptz) returns void
language plpgsql security invoker set search_path = '' as $$
declare v_left numeric := p_grams; v_taken numeric; r record;
begin
  for r in select location from public.stock_items where product_id = p_product and counted_at <= p_at order by array_position('{fridge,cupboard,freezer}'::text[], location) loop
    exit when v_left <= 0;
    v_taken := -private.change_stock(p_product, r.location, -v_left, true);
    insert into public.stock_uses as u (planned_meal_id, intake_meal_id, product_id, location, taken_g, used_at) values (p_meal, p_intake, p_product, r.location, v_taken, p_at)
      on conflict (planned_meal_id, intake_meal_id, product_id, location) do update set taken_g = u.taken_g + excluded.taken_g;
    v_left := v_left - v_taken;
  end loop;
end $$;

-- Give it back, unless the food was counted since: then the count is the truth.
create function private.put_back(p_meal uuid, p_intake uuid) returns void
language plpgsql security invoker set search_path = '' as $$
declare u record;
begin
  for u in delete from public.stock_uses where planned_meal_id = p_meal or intake_meal_id = p_intake returning * loop
    if u.taken_g > 0 and exists (select 1 from public.stock_items s where s.product_id = u.product_id and s.location = u.location and s.counted_at <= u.used_at) then
      perform private.change_stock(u.product_id, u.location, u.taken_g, true, false);
    end if;
  end loop;
end $$;

-- What this meal took from stock, worked out afresh. Safe to repeat. It counts as cooked if somebody recorded eating it, or if its day is over and somebody at
-- the table said nothing else. Then its ingredients are gone, and after its day also the extras of those who said nothing.
create function private.take_stock(p_meal uuid) returns void
language plpgsql security invoker set search_path = '' as $$
declare m public.planned_meals; v_at timestamptz; v_over boolean; u record;
begin
  select * into m from public.planned_meals where id = p_meal for update;
  m.cooked_at := least(m.cooked_at, (select min(r.created_at) from public.intake_meals r where r.planned_meal_id = m.id and r.status in ('as_planned','changed')));
  v_at := private.meal_time(m.date, m.slot, m.cooked_at);
  v_over := m.date < private.today();
  perform private.put_back(m.id, null);
  for u in
    with silent as (
      select e.eater_id from public.planned_meal_eaters e where v_over and m.status <> 'cancelled' and e.planned_meal_id = m.id and e.status = 'eating'
        and not exists (select 1 from public.intake_meals r where r.eater_id = e.eater_id and r.date = e.date and r.slot = e.slot))
    select x.product_id, sum(x.g) as g from (
      select i.product_id, i.grams * c.batch_factor / pr.usable_fraction as g
      from public.planned_components c join public.recipe_ingredients i on i.component_id = c.recipe_component_id join public.products pr on pr.id = i.product_id
      where c.planned_meal_id = m.id and i.grams is not null and m.leftover_of is null and (m.status = 'cooked' or exists (select 1 from silent))
      union all
      select b.product_id, b.grams from public.planned_boosters b join silent on silent.eater_id = b.eater_id where b.planned_meal_id = m.id) x
    group by x.product_id loop
    perform private.use_stock(m.id, null, u.product_id, u.g, v_at);
  end loop;
  update public.planned_meals set is_settled = v_over, cooked_at = m.cooked_at
    where id = m.id and (is_settled <> v_over or cooked_at is distinct from m.cooked_at);
end $$;

-- Nobody has to confirm anything: once a day is over, its meals take their ingredients from stock. Doing it again does nothing.
create function private.settle() returns int
language plpgsql security invoker set search_path = '' as $$
declare v_id uuid; v_count int := 0;
begin
  perform private.lock_household();
  for v_id in select id from public.planned_meals where not is_settled and date < private.today() order by date, private.slot_order(slot) loop
    perform private.take_stock(v_id);
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

-- The app calls this when it opens. Functions that use stock call it themselves. An open shopping list follows. Returns how many meals were settled.
create function public.settle_past_meals() returns int
language plpgsql security invoker set search_path = '' as $$
declare v_count int := private.settle();
begin
  if v_count > 0 then perform public.sync_shopping_list(); end if;
  return v_count;
end $$;

-- Record what people ate. Each entry replaces that person's record for the slot, so repeating it is harmless.
-- p_meal_id null = nothing was planned (then p_date and p_slot are used and p_expected is ignored).
-- p_entries: [{eater_id, status, title, note, items: [{planned_component_id | product_id, grams} | an estimate, or typed numbers {name, source: typed, kcal, protein_g, carbs_g, fat_g}]}]
-- Typed carbs are taken as printed, fiber included.
-- The first entry that ate the planned meal marks it cooked. Its ingredients leave stock once. New portion sizes of the same dish are fine.
-- Returns recorded | changed_by_someone_else | cancelled | person_is_away | not_found. Anything but "recorded" means that nothing was written.
create function public.record_intake(p_meal_id uuid, p_expected jsonb, p_entries jsonb, p_date date default null, p_slot text default null) returns text
language plpgsql security invoker set search_path = '' as $$
declare m public.planned_meals; e jsonb; v_id uuid; v_at timestamptz; v_date date := p_date; v_slot text := p_slot; v_eater uuid; v_status text; u record;
begin
  perform private.lock_household();
  if p_meal_id is not null then
    select * into m from public.planned_meals where id = p_meal_id for update;
    if not found then return 'not_found'; end if;
    if not private.as_seen(m, p_expected) then return 'changed_by_someone_else'; end if;
    v_date := m.date; v_slot := m.slot;
  end if;
  -- everything is checked before anything is written
  for e in select * from jsonb_array_elements(p_entries) loop
    if e->>'status' in ('as_planned','changed') then
      if m.id is null then raise exception 'eaten as planned needs a planned meal' using errcode = '22023'; end if;
      if m.status = 'cancelled' then return 'cancelled'; end if;
      if not exists (select 1 from public.planned_meal_eaters pe where pe.planned_meal_id = m.id and pe.eater_id = (e->>'eater_id')::uuid and pe.status = 'eating') then return 'person_is_away'; end if;
    end if;
    -- a part that is gone (the recipe was edited meanwhile) must not turn into an entry without numbers
    if exists (select 1 from jsonb_array_elements(coalesce(e->'items', '[]')) i where i->>'planned_component_id' is not null
               and not exists (select 1 from public.planned_components c where c.id = (i->>'planned_component_id')::uuid and c.planned_meal_id = m.id)) then return 'changed_by_someone_else'; end if;
    if exists (select 1 from jsonb_array_elements(coalesce(e->'items', '[]')) i where i->>'product_id' is not null
               and not exists (select 1 from public.products q where q.id = (i->>'product_id')::uuid)) then raise exception 'product not found' using errcode = 'P0002'; end if;
  end loop;

  for e in select * from jsonb_array_elements(p_entries) loop
    v_eater := (e->>'eater_id')::uuid; v_status := e->>'status';
    insert into public.intake_meals (eater_id, date, slot, status, planned_meal_id, title, note, from_plan)
    values (v_eater, v_date, v_slot, v_status, p_meal_id, coalesce(e->>'title', case when v_status in ('as_planned','changed') then m.title end, ''), e->>'note',
            v_status = 'as_planned' or coalesce((e->>'from_plan')::boolean, false))
    on conflict (eater_id, date, slot) do update set status = excluded.status, planned_meal_id = excluded.planned_meal_id, title = excluded.title, note = excluded.note,
      from_plan = excluded.from_plan, recorded_by = auth.uid()
    returning id, private.meal_time(v_date, v_slot, created_at) into v_id, v_at;
    perform private.put_back(null, v_id);
    delete from public.intake_items where intake_meal_id = v_id;

    if v_status = 'as_planned' then
      insert into public.intake_items (intake_meal_id, position, kind, name, product_id, grams, kcal, protein_g, carbs_g, fat_g, fiber_g, fiber_partial, missing_count)
        select v_id, row_number() over (order by y.kind desc, y.position), y.kind, y.name, y.product_id, y.grams,
               y.grams * y.kcal / 100, y.grams * y.protein_g / 100, y.grams * y.carbs_g / 100, y.grams * y.fat_g / 100, y.grams * y.fiber_g / 100, y.fiber_partial, y.missing_count
        from (select 'part' as kind, c.position, c.name, null::uuid as product_id, o.grams, c.kcal, c.protein_g, c.carbs_g, c.fat_g, c.fiber_g, c.fiber_partial, c.missing_count
              from public.portions o join public.planned_components c on c.id = o.planned_component_id
              where o.planned_meal_id = p_meal_id and o.eater_id = v_eater and o.grams > 0
              union all
              select 'extra', 0, pr.name, pr.id, b.grams, b.kcal, b.protein_g, b.carbs_g, b.fat_g, b.fiber_g, b.fiber_g is null and b.carbs_g > 0, case when pr.kcal is null then 1 else 0 end
              from public.planned_boosters b join public.products pr on pr.id = b.product_id
              where b.planned_meal_id = p_meal_id and b.eater_id = v_eater) y;
    elsif v_status in ('changed','elsewhere') then
      insert into public.intake_items (intake_meal_id, position, kind, name, product_id, grams, kcal, protein_g, carbs_g, fat_g, fiber_g, fiber_partial,
                                       kcal_low, kcal_high, protein_low, protein_high, source, missing_count)
        select v_id, t.o, k.kind, coalesce(c.name, pr.name, t.i->>'name', 'Meal'), pr.id, (t.i->>'grams')::numeric,
               case k.kind when 'part' then g.x * c.kcal      when 'extra' then g.x * pr.kcal      else (t.i->>'kcal')::numeric end,
               case k.kind when 'part' then g.x * c.protein_g when 'extra' then g.x * pr.protein_g else (t.i->>'protein_g')::numeric end,
               case k.kind when 'part' then g.x * c.carbs_g   when 'extra' then g.x * pr.carbs_g   else (t.i->>'carbs_g')::numeric end,
               case k.kind when 'part' then g.x * c.fat_g     when 'extra' then g.x * pr.fat_g     else (t.i->>'fat_g')::numeric end,
               case k.kind when 'part' then g.x * c.fiber_g   when 'extra' then g.x * pr.fiber_g end,
               case k.kind when 'part' then c.fiber_partial   when 'extra' then coalesce(pr.fiber_g is null and pr.carbs_g > 0, false) else false end,
               e2.kcal_low, e2.kcal_high, e2.protein_low, e2.protein_high, e2.source, case k.kind when 'part' then c.missing_count when 'extra' then 0 else coalesce(e2.missing_count, 0) end
        from jsonb_array_elements(coalesce(e->'items', '[]')) with ordinality t(i, o)
        cross join lateral (select (t.i->>'grams')::numeric / 100 as x) g
        left join public.planned_components c on c.id = (t.i->>'planned_component_id')::uuid and c.planned_meal_id = p_meal_id
        left join public.products pr on pr.id = (t.i->>'product_id')::uuid
        cross join lateral (select case when c.id is not null then 'part' when pr.id is not null then 'extra' else 'estimate' end as kind) k
        left join lateral (select r.kcal_low, r.kcal_high, r.protein_low, r.protein_high, coalesce(r.source, 'typed') as source, r.missing_count
                           from jsonb_to_record(t.i) r(kcal_low numeric, kcal_high numeric, protein_low numeric, protein_high numeric, source text, missing_count smallint)
                           where k.kind = 'estimate') e2 on true;
    end if;
    for u in select product_id, sum(grams) as g from public.intake_items where intake_meal_id = v_id and product_id is not null and grams > 0 group by product_id loop
      perform private.use_stock(null, v_id, u.product_id, u.g, v_at);
    end loop;

    if v_status in ('as_planned','changed') then update public.planned_meals set status = 'cooked' where id = m.id and status = 'planned'; end if;
  end loop;
  if m.id is not null then perform private.take_stock(m.id); end if;
  perform public.sync_shopping_list();
  return 'recorded';
end $$;

-- One tap for everyone who has no record yet: at the table = as planned, away with an estimate = that estimate.
-- Away without an estimate gets no record: it counts as a normal meal once the day is over. Never overwrites what somebody already entered.
-- Returns confirmed | already (everyone has a record) | changed_by_someone_else | cancelled | not_found
create function public.confirm_meal(p_meal_id uuid, p_expected jsonb) returns text
language plpgsql security invoker set search_path = '' as $$
declare m public.planned_meals; v jsonb;
begin
  perform private.lock_household();
  select * into m from public.planned_meals where id = p_meal_id for update;
  if not found then return 'not_found'; end if;
  if not private.as_seen(m, p_expected) then return 'changed_by_someone_else'; end if;
  select jsonb_agg(case when pe.status = 'eating' then jsonb_build_object('eater_id', pe.eater_id, 'status', 'as_planned')
                        else jsonb_build_object('eater_id', pe.eater_id, 'status', 'elsewhere', 'from_plan', true, 'title', pe.estimate->>'name', 'items', jsonb_build_array(pe.estimate)) end) into v
    from public.planned_meal_eaters pe
    where pe.planned_meal_id = p_meal_id and (pe.status = 'eating' or pe.estimate is not null)
      and not exists (select 1 from public.intake_meals i where i.eater_id = pe.eater_id and i.date = pe.date and i.slot = pe.slot);
  if v is null then
    return case when m.status = 'cancelled' and not exists (select 1 from public.intake_meals i where i.planned_meal_id = m.id) then 'cancelled' else 'already' end;
  end if;
  perform public.record_intake(p_meal_id, p_expected, v);
  return 'confirmed';
end $$;

-- Undo the one tap: "as planned" records and the estimates it filled in go. What somebody entered by hand stays, and then the meal was
-- cooked after all. Otherwise the ingredients go back to stock and the meal is planned again.
-- Returns planned (no record is left; a past day then counts as planned again) | still_eaten (a typed entry remains) | cancelled | not_found
create function public.unconfirm_meal(p_meal_id uuid) returns text
language plpgsql security invoker set search_path = '' as $$
declare i record; v_status text;
begin
  perform private.lock_household();
  perform 1 from public.planned_meals where id = p_meal_id for update;
  if not found then return 'not_found'; end if;
  for i in select m.id from public.intake_meals m where m.planned_meal_id = p_meal_id and m.from_plan loop
    perform private.put_back(null, i.id);
    delete from public.intake_meals where id = i.id;
  end loop;
  if not exists (select 1 from public.intake_meals where planned_meal_id = p_meal_id and status = 'changed') then
    update public.planned_meals set status = 'planned' where id = p_meal_id and status = 'cooked';
  end if;
  perform private.take_stock(p_meal_id);
  perform public.sync_shopping_list();
  select case status when 'cooked' then 'still_eaten' else status end into v_status from public.planned_meals where id = p_meal_id;
  return v_status;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Row level security: one rule for every table
-- ---------------------------------------------------------------------------------------------------------------------

-- Nobody may call anything by default; anon is named because older Supabase projects grant new functions to it directly.
revoke all on all functions in schema private from public;
revoke all on all functions in schema public from public, anon, authenticated;
grant usage on schema private to authenticated, service_role;
-- By name: the login hooks live in the same schema and are nobody else's business.
grant execute on function private.my_household_ids(), private.my_household_id(), private.is_estimate(jsonb), private.total_carbs(numeric, numeric), private.local_date(timestamptz), private.today(), private.slot_order(text), private.url_key(text), private.lock_household(), private.source_strength(text), 
  private.buy_g(numeric, numeric), private.floor_g(numeric, text, numeric), private.amount_g(numeric, text, text, numeric, numeric), private.change_stock(uuid, text, numeric, boolean, boolean), private.use_stock(uuid, uuid, uuid, numeric, timestamptz),
  private.put_back(uuid, uuid), private.take_stock(uuid), private.settle(), private.meal_time(date, text, timestamptz), private.normal_meal(uuid, date, text), private.home_check(date[]), private.unlink_leftover(uuid), private.as_seen(public.planned_meals, jsonb), private.write_planned_meal(jsonb) to authenticated, service_role;
grant execute on all functions in schema public to authenticated, service_role;

do $$
declare t text;
begin
  foreach t in array array[
    'eaters','eater_targets','usual_meals','imports','stores','products','product_measures','product_stores','product_aliases','recipes','recipe_components',
    'recipe_ingredients','recipe_ratings','reactions','planned_meals','planned_meal_eaters','planned_components','portions','planned_boosters',
    'intake_meals','intake_items','stock_items','stock_uses','shopping_lists','shopping_items'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy household_members_all on public.%I for all to authenticated
                      using (household_id in (select private.my_household_ids()))
                      with check (household_id in (select private.my_household_ids()))', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated, service_role', t);
  end loop;
end $$;

alter table public.reference_foods enable row level security;
revoke all on public.reference_foods from public, anon, authenticated;
grant select on public.reference_foods to authenticated;
grant select, insert, update, delete on public.reference_foods to service_role;
create policy signed_in_read on public.reference_foods for select to authenticated using (exists (select private.my_household_ids()));

-- Households and membership are read-only for the app; rows are created by hand in the SQL editor.
alter table public.households enable row level security;
alter table public.household_members enable row level security;
revoke all on public.households, public.household_members from public, anon, authenticated;
grant select, update (name, timezone, cooldown_days) on public.households to authenticated;
grant select on public.household_members to authenticated;
grant select, insert, update, delete on public.households, public.household_members to service_role;
create policy members_read on public.households for select to authenticated using (id in (select private.my_household_ids()));
create policy members_update on public.households for update to authenticated
  using (id in (select private.my_household_ids())) with check (id in (select private.my_household_ids()));
create policy members_read on public.household_members for select to authenticated
  using (household_id in (select private.my_household_ids()));

revoke all on public.component_nutrition, public.recipe_nutrition, public.stock_amounts, public.shopping_lines from public, anon, authenticated;
grant select on public.component_nutrition, public.recipe_nutrition, public.stock_amounts, public.shopping_lines to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------------
-- Realtime: what two phones look at together. Every event only means "fetch again"; deletes carry just the random row id.
-- ---------------------------------------------------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.shopping_items, public.shopping_lists, public.planned_meals, public.planned_meal_eaters, public.intake_meals;
  end if;
end $$;
