# Data model and domain logic

Fourth version. It follows DECISIONS 1 to 42. The small additions in point 43 come with their build steps and are not in the schema yet. All files are in `schema`.

**What changed since the second version**
- **A tap counts only for the meal that was on the screen.** If the other phone changed, moved or cancelled it, nothing is written and the screen gets a reason (section 3).
- **An empty database now works from start to finish:** household, members, first-run setup, first planned meal (section 2).
- **Nobody has to confirm meals** (DECISIONS 36e). A planned meal counts as eaten once its day is over, and its ingredients leave the stock then (sections 5 and 6).
- **A meal eaten elsewhere counts as a normal meal,** marked as an estimate (36f to 38).
- **Every shopping line has a store,** suggested if need be (39).

| File | Content |
|---|---|
| `schema.sql` | 28 tables, 4 views, 27 functions for the app, access rules, Realtime |
| `drafts.ts` | Shapes for products, recipes and stock: `*Draft` (what the AI fills in, as printed) and `*Input` (reviewed and saved) |
| `plan.ts` | Shapes for planning, eating and first-run setup; the Small, Normal and Big guess |
| `rpc.ts` | Turns those shapes into the JSON the database functions read. The only place that knows both spellings |
| `portioning.ts`, `rotation.ts`, `shopping.ts`, `normalize.ts` | Pure functions, prototype quality |
| `db.test.ts`, `mutate.py`, `cases.ts`, `extras.ts`, `drafts.check.ts` | What I ran. `shim.sql` and `seed.ts` are test data only |

## 1. Decisions

1. **The plan is just the planned meals of the coming days.** There is no plan or week table to create first. "Three more days" means saving three more days of meals.
2. **Planned and eaten are separate records.** Neither changes the other.
3. **Unknown is never zero.** A past day with no plan and no record stays empty. A past planned meal nobody touched counts as eaten as planned, and the day says how many meals were assumed. Nothing is written down for it, so a later correction always wins.
4. **Recipes have 1 to 5 parts** (chicken, rice, salad). Without parts, three people can only eat different amounts of the same mix.
5. **Portion rule:** the same plate for everyone, scaled to their calories. If that is short of protein, swap carbs for the protein part. If it is still short, the planner adds an ordinary side by itself (`withSide`), never a supplement. The screen shows the side as food, without numbers.
6. **A person in "floor" mode has no maximum.** The database has nothing to compute an "over" state from.
7. **Stock records that food is there, not how much.** An amount is optional, and the app never makes one up.
8. **One SQL function decides what to buy.** The app only displays its answer, so there is no second version of the rule in TypeScript.
9. **Every button sets a target state.** Tapping twice, or on two phones, gives the same result as tapping once.
10. **A guess is always marked.** It carries its range and its source. Food without nutrition can be saved, is counted, and turns totals into "at least".

## 2. Tables

```mermaid
erDiagram
  households ||--o{ household_members : "access"
  households ||--o{ eaters : ""
  eaters ||--o{ eater_targets : "from date"
  eaters ||--o{ usual_meals : "weekday + meal, from date"
  imports |o--o{ products : "created"
  imports |o--o{ recipes : "created"
  products ||--o{ product_measures : "1 cup = 185 g"
  products ||--o{ product_aliases : "learned names"
  products ||--o{ product_stores : "usual store, pack size"
  stores ||--o{ product_stores : ""
  recipes ||--|{ recipe_components : "parts"
  recipe_components ||--|{ recipe_ingredients : ""
  products ||--o{ recipe_ingredients : "grams"
  eaters ||--o{ recipe_ratings : "lasting"
  recipes ||--o{ recipe_ratings : ""
  eaters ||--o{ reactions : "a few days"
  recipes |o--o{ planned_meals : "date + slot"
  planned_meals |o--o{ planned_meals : "leftover_of"
  planned_meals ||--o{ planned_meal_eaters : "eating or away"
  planned_meals ||--o{ planned_components : "nutrition copy"
  planned_components ||--o{ portions : "cooked grams"
  planned_meal_eaters ||--o{ portions : ""
  planned_meal_eaters ||--o{ planned_boosters : "extras"
  products ||--o{ planned_boosters : ""
  eaters ||--o{ intake_meals : "date + slot"
  planned_meals |o--o{ intake_meals : ""
  intake_meals ||--o{ intake_items : "nutrition copy"
  products ||--o{ stock_items : "per place"
  planned_meals ||--o{ stock_uses : "what cooking took"
  intake_meals ||--o{ stock_uses : "what an extra took"
  shopping_lists ||--o{ shopping_items : ""
  products |o--o{ shopping_items : ""
  stores |o--o{ shopping_items : ""
```

`reference_foods` (USDA) stands alone. `kind = generic` fills in a product's macros, and the product notes the entry in `nutrition_ref`. `kind = prepared` holds the USDA Survey foods for meals eaten elsewhere, with small, medium and large sizes where USDA has them. **The table is empty; the import is still to be written.** It must subtract fiber from the USDA carbohydrate value.

**From an empty database to the first plan**
1. **Migrations, in this order:** infra's `01_auth_gate.sql`, my `schema.sql`, infra's `03_storage.sql`, `08_photo_cleanup.sql`, `09_person_data.sql`, `10_household.sql`. The last one creates the one household; a trigger adds its time zone and the four stores.
2. Both adults sign in once. infra's snippet B makes them members. It stops with an error if the household is missing.
3. The first adult to open the app names the people, sets targets and marks who usually eats elsewhere: `setup_eaters(...)`. It works once. The second adult gets `already_set_up`, and a signed-in stranger gets `not_a_member`. A target can be left out and added later.
4. The first meal can be planned.

**Units**

| Question | Rule |
|---|---|
| Storage | Per 100 g of the product as sold. Carbs and fiber are stored separately. Sodium is stored; salt = sodium x 2.5 ([EU annex I](https://www.legislation.gov.uk/eur/2011/1169/annex/I)). |
| Raw or cooked | Ingredients are weighed as bought. Portions are cooked grams. `cook_yield` links the two until someone weighs the pot. |
| Weighing the pot | Everyone keeps their share and macros; only the grams change. 594 g planned, 540 g measured: 200 g becomes 182 g, still 263 kcal. |
| US labels | Value / serving grams x 100. Rounding on the label ([21 CFR 101.9(c)](https://www.govinfo.gov/content/pkg/CFR-2024-title21-vol2/pdf/CFR-2024-title21-vol2-sec101-9.pdf)) means +-1.6 g protein per 100 g for a 32 g serving and +-10 g for a 5 g serving. The app warns above 3 g. |
| Carbs on screen | As on a US label: carbs plus fiber, called `total_carbs_g` in every total. If an EU label states no fiber, `fiber_partial` is true and the screen says "fiber not stated". The review screen shows the printed numbers. |
| Reading a US label | Printed carbs minus fiber. If the fiber row is missing, it is below 1 g (same section) and counts as 0. |
| Cups, spoons, pieces | The product's own measure, then density, then an estimate shown as such, else ask. |
| Drained, peel | `usable_fraction`: 0.6 for canned beans. The list divides by it. |

## 3. What each button calls

All are Postgres functions called with `rpc()`. They run as the signed-in user, so the access rules apply inside them too. Nobody who is not signed in can call any of them. This section describes the functions after all migrations up to `20261222001600`; the SQL files are the truth if the two ever differ.

"Same" means: no answer, and a second tap changes nothing.

**Setup and people**

| Action | Function | Answer, and what a second tap does |
|---|---|---|
| First-run setup | `setup_eaters(people)` | `created`, then `already_set_up` |
| "Which one are you?" | `link_me(person)` | `saved`, then `already`. An account is one person at most: choosing another one lets go of the first. `taken` if the other account is that person |
| Who usually eats elsewhere | `set_usual_meals(person, meals)` | Same. Holds from today on; meals that are planned already do not change. Each meal has a size (small, normal, big) or a guess. The numbers of small and big follow that person's calorie target, also when it changes later |
| New targets | `set_targets(from, targets)` | Same. One or more people, all or nothing. Replaces what was set for later days. Earlier days keep theirs, and a `from` before today is refused |
| Order of the shops | `order_stores(ids)` | Same. A shop that is not in the list comes last |
| Copy of one person's record | `export_eater(person)` | One JSON document; null if there is no such person. Meals that were only assumed are listed separately |
| Delete one person's record | `delete_eater_history(person, before)` | Number of eaten meals deleted, then 0. Past days only, whatever date is sent. Targets stay |

**Plan**

| Action | Function | Answer, and what a second tap does |
|---|---|---|
| Save, extend or rearrange the plan | `save_plan(meals)` | `saved` again. All or nothing. Two meals can trade places |
| Undo of "Plan more days" | `remove_meals(meals)` | `removed` again. All or nothing. The open list follows: what nobody bought goes, what was bought stays bought |
| Replace a meal | `replace_meal(seen, meal, reaction)` | `replaced`, then `already` |
| Cancel for everyone | `cancel_meal(id, seen)` | `cancelled` again |
| Cancel for one person | `cancel_for_eater(id, seen, person, guess)` | `cancelled` again. Less is cooked, but never less than what is on the other plates. The last person leaving cancels the meal |
| Pot weighed | `weigh_component(id, grams, remember)` | Same. With `remember` (the default) the recipe keeps the cooked weight for next time |

**What was eaten**

| Action | Function | Answer, and what a second tap does |
|---|---|---|
| App opens | `settle_past_meals()` | Number of past meals whose ingredients left the stock; then 0 |
| Correct or enter what was eaten | `record_intake(id, seen, entries, date, slot)` | `recorded` again. Replaces that person's record. Date and slot count only if nothing was planned (`id` null) |
| Undo of "as planned" records | `unconfirm_meal(id)` | `planned` again, or `still_eaten` if a typed entry remains. A past day then counts as planned again |
| "We ate this" (optional) | `confirm_meal(id, seen)` | `confirmed`, then `already`. Stock goes down once. **No screen calls it:** a planned meal counts as eaten once its day is over |

**Shopping**

| Action | Function | Answer, and what a second tap does |
|---|---|---|
| Make a list, or change its days | `create_shopping_list(days)` | Id of the open list, the same one again. Without days: a new list has staples and hand-written items only, an open one keeps its days |
| Finish the list | `close_shopping_list(id)` | Same |
| Undo of "Finish" | `reopen_shopping_list(id)` | Same. Refused if there is a newer list |
| Tick or untick | `check_item(id, checked, bought, store, to_freezer, pack, at)` | Same. `bought` is the total bought on this list, as a target; see below |
| "Freeze the rest?" after a tick | `freeze_item(id, grams)` | Same. `grams` is how much of what this line brought is in the freezer. Moves only what is still there |
| Move a line to another store | `move_item(id, store)` | Same. The app remembers it for the product |
| "Buy", or "I already have this" on an open line | `answer_check(id, enough, tap)` | The stock before and after the answer, for Undo; null if nothing changed, because the line is gone, ticked or not a known food. `tap` is an id from the phone: sent again with it, nothing changes and the first answer comes back (null once it was undone) |
| Undo of that | `undo_answer(null, tap)`, or `undo_answer(answer)` | Same. Refused if the food was bought, or its stock changed in any way, since the answer |
| "+ Add something" | `add_shopping_item(id, text, amount, aisle, store)` | Id of the line, the same one again. It is another id if the thing was waiting on the list already; if that line stood under "Maybe at home", it is now to be bought. A text that is exactly the name of a saved food belongs to that food |
| "Remove from the list", and Undo of "+ Add something" | `remove_shopping_item(id)` | Same. Only a hand-written line that is not ticked; any other line stays, without an error |

**At home**

| Action | Function | Answer, and what a second tap does |
|---|---|---|
| Open "At home" | `home_check(days)` | What the days and the staples need and what is there, one row per food. Writes too: it settles past meals first |
| Stock scan or correction | `set_stock(items)` | Same |
| Undo of a correction | `restore_stock(food, place, set, was)` | `true`. `false` and nothing written if the amount or level is no longer the one the tap had set (`set`), so usually also on a second tap. `was` is the row as it was; null = there was none |
| Name, place, usual shop, "Always keep" of a food | `set_food(food, changes)` | Same. What is not mentioned stays. The old name still finds the food. What is at home moves along to the new place, unless that place has some already. Two foods may get the same name: nothing refuses that |

**Recipes, foods and imports**

| Action | Function | Answer, and what a second tap does |
|---|---|---|
| New food | `save_product(food)` | Its id. Sent again, it changes nothing |
| Save a recipe | `save_recipe(recipe, id)` | Its id, the same one again. Parts keep their ids, so planned meals stay linked |
| After that | `refresh_planned_nutrition(recipes)` | Ids of the planned meals from today on whose numbers were copied again. Portions stay as they are |
| Better macros for a product | `set_product_nutrition(food, source, numbers, ref, force)` | `true` again. `false` if the source is weaker than the one there, unless `force`. It refreshes planned meals by itself |
| Link pasted: do we have it? | `find_recipe_by_url(address)` | Id and title of saved recipes from that page, without archived ones |
| Save a reviewed import | `save_import(id, everything)` | `true`, then `false`: nothing is saved again |

**Nutrition page (reads only)**

| Action | Function | Answer |
|---|---|---|
| Meals of each person | `day_slots(from, to, person)` | One row per person, day and meal. At most 367 days per call. Without a person: everyone who is active |
| Days of each person | `day_totals(from, to, person)` | One row per person and day |
| Where the protein came from | `protein_sources(from, to, person)` | Protein per person and food. Adds up to `day_totals`. `kind` is `food`, `dish` (cannot be divided) or `elsewhere` (a guess) |
| Food without nutrition | `missing_food(from, to, person)` | One row per meal that had some, with its raw grams. Null grams = nobody can tell |

**Clean-up of import photos,** run by the app as the signed-in adult

| Action | Function | Answer, and what a second call does |
|---|---|---|
| Is it my turn today? | `claim_photo_cleanup()` | `true` for the first caller of the day, then `false` |
| What can go | `photos_to_delete(cutoff)` | Names of the files that are due, at most 1000 |
| After deleting the files | `mark_photos_deleted()` | Same. Marks only imports whose files are really gone |

`sync_shopping_list()` brings the open list in line with plan and stock. The functions above call it themselves, and no screen does.

**A tick is a target, not an addition.** Ticks wait on a phone without signal, so they arrive late, twice, or after the plan has grown.
- `bought` is everything bought on this list after the tap, as the phone showed it. A tick never lowers what is there; an older or repeated one changes nothing.
- An untick goes back to `bought`: the phone sends `before_g` of `shopping_lines`, the total before the last tick.
- **The phone must always send `bought`.** Without it, a tick buys what the line shows at that moment, and one that is sent again after the plan grew buys twice.
- `store` is the shop whose heading the line stood under. It is remembered for the product. A tick also saves shop and time (`at`) in `shopping_visits`, for "<name> is here".
- `to_freezer` and `pack` exist, but the Shopping page does not send them; it uses `freeze_item`.

**`seen` is the meal as the phone showed it:** recipe, title, date and slot. The recipe alone is not enough: when two dinners trade places, each keeps its id and its recipe, so an old screen could confirm a dish on the wrong day.

**What the app sends as `seen`:** `{recipe_id, title, date, slot, status}`, built with `seenJson()`. `save_plan` takes it as `expected` inside each meal that already exists, and `remove_meals` takes id, recipe, title, date and slot of each meal. `status` matters only in `save_plan`, to bring back a canceled meal on purpose. `unconfirm_meal` does not need it.

| Function | Done | Nothing was written |
|---|---|---|
| `save_plan` | `saved` | `changed_by_someone_else`, `cancelled`, `already_eaten` |
| `remove_meals` | `removed` (also if the meals are gone already) | `changed_by_someone_else`, `cancelled`, `already_eaten` |
| `replace_meal` | `replaced`, `already` | `changed_by_someone_else`, `cancelled`, `already_eaten`, `not_found` |
| `cancel_meal`, `cancel_for_eater` | `cancelled` | `changed_by_someone_else`, `already_eaten`, `not_found` |
| `confirm_meal` | `confirmed`, `already` | `changed_by_someone_else`, `cancelled`, `not_found` |
| `record_intake` | `recorded` | `changed_by_someone_else`, `cancelled`, `person_is_away`, `not_found` |
| `unconfirm_meal` | `planned`, `cancelled` (the meal was a canceled one), `still_eaten` (a typed record stays) | `not_found` |
| `setup_eaters` | `created` | `already_set_up`, `not_a_member` |
| `link_me` | `saved`, `already` | `taken`, `not_found` |

- **`changed_by_someone_else`:** another dish, another day, or a part of the meal is gone. New portion sizes of the same dish are fine.
- **`already_eaten`:** somebody recorded eating it; undo that first. A past meal nobody recorded can still be replaced or canceled.
- **`person_is_away`:** that person was marked as eating elsewhere.
- **`not_found`:** gone, or not this household's.
- When nothing was written, the screen shows a message and fetches again.

**The other functions refuse with an error.** Nothing is written then, and sending the same again does not help.

| Code | Meaning | From |
|---|---|---|
| `P0001` | Bought meanwhile | `undo_answer` |
| `P0001` | There is a newer list | `reopen_shopping_list` |
| `P0010` | The stock has changed since | `undo_answer` |
| `P0002` | The line, list, shop, food, recipe, import, part or person is gone, or not this household's | `check_item`, `freeze_item`, `move_item`, `undo_answer`, `add_shopping_item` (no open list), `reopen_shopping_list`, `set_food`, `set_usual_meals`, `set_targets`, `save_recipe`, `save_import`, `weigh_component`, `record_intake` (a food in an entry) |
| `22023` | Targets for a past day; or "eaten as planned" without a planned meal | `set_targets`; `record_intake` |
| `22004` | No date given | `delete_eater_history` |
| `23505` | One person would eat two planned meals at the same time: the other phone planned that day a moment earlier. The Meals screens show it as `changed_by_someone_else` | `save_plan`, `replace_meal` |

**Undo of Replace and "Eating out" goes through `save_plan`,** not `replace_meal`: send the old plan of the meal and of every meal linked to it as leftovers, each with `expected` as on the screen now. `replace_meal` would lose the leftover link. A "not now" note saved with the replacement stays and is deleted by its id. (Found and tested by stack.)

- **Views to read:** `shopping_lines`, `recipe_nutrition`, `component_nutrition`, `stock_amounts`.
- **`home_check(days)` reads and writes,** so it cannot run as a GET or in a read-only transaction.
- **Ids come from the client** for people, meals, products, recipes, recipe parts, reactions, hand-written lines, and the taps "Buy" and "I already have this". Parts of a planned meal keep their id when it is saved again.
- **Undo keeps what someone typed in.** If a hand-made record of the meal remains, it was cooked and stock stays reduced.
- **Realtime** publishes `planned_meals`, `planned_meal_eaters`, `intake_meals`, `shopping_lists`, `shopping_items`, `shopping_visits` and `stock_items`. An event only means "fetch again". Each of these tables has one random id as its key, because [delete events ignore the access rules](https://supabase.com/docs/guides/realtime/postgres-changes) and carry that key. Weighing a pot and better macros also touch `planned_meals`, so the other phone notices.
- **One lock per household.** Functions that change plan, stock, list or people take it first, so two phones wait for each other for a moment instead of mixing their changes. `close_shopping_list` needs none, it changes one row. `save_product`, `save_recipe` and `refresh_planned_nutrition` do not take it when they are called on their own.

## 4. Portioning

**What a meal should give:** (day target - the day's other meals) x this meal's share of what is still open.
- Shares are breakfast 25%, lunch 35%, dinner 40%. They cover the whole day. This is my judgement, not a nutrition rule.
- The result stays within 50 to 140% of a normal meal, so a skipped lunch does not double dinner.
- Other meals count as recorded, else as planned or estimated. A meal eaten elsewhere counts as a normal meal.

**The plate:** salad and sauce at one serving, the rest scaled to calories, carbs swapped for protein if short. Rounded to 5 g or whole pieces, inside limits per part. If it is still more than 5 g short, the planner adds one ordinary side by itself.

**Options compared** (600 random three-part plates for adults, before extras):

| Option | Protein shortfall | Calorie miss | Plates with far too much rice |
|---|---|---|---|
| A. Scale the whole plate | 9.1% | 2.2% | 0% |
| **B. Scale, then swap (chosen)** | **3.6%** | 7.1% | 0.8% |
| C. Try every combination | 2.8% | 5.7% | 0% |
| D. Hit protein and calories exactly | 5.4% | 10.1% | 50.3% |

B is close to the best possible and fits in one sentence. D cuts chicken and piles up rice, the opposite of the goal.

**Cases** (sample targets: Adult 1 2,400 kcal and 150 g protein; Adult 2 1,900 and 115; Teen floor 2,200, aim 2,500, no maximum, 55 g):

| Case | Result |
|---|---|
| Chicken, rice, salad on a normal day | Adult 1: 245 + 315 + 175 g, 966 kcal, 86 g protein. Adult 2: 190 + 245 + 175 g, 777 kcal, 68 g. Teen: 255 + 330 + 175 g, 1,003 kcal |
| One-pot stew | 850, 730 and 850 g. One number per person: calories decide |
| **Adult 2 cancels** | Chicken to cook drops from 690 to 500 g. The other plates do not change |
| **Lunch unknown** (recorded so, or no target yet) | Adult 1's dinner stays normal (966 kcal). The day shows 1,566 kcal "at least" and is never called short |
| Lunch elsewhere, about 1,100 kcal | Dinner becomes 698 kcal with 77 g protein. The teen's dinner is not reduced |
| Lunch skipped | Dinner grows to 1,249 kcal, not to the full missing amount |
| Protein out of reach (light day, tomato pasta) | Adult 1 gets 32 of 84 g. The best side leaves 8 g open. Nothing appears on the everyday screens; such a meal scores lower in the suggestions |
| Teen, vegetable soup | Bread, milk, yogurt and eggs are added to reach the floor: 958 kcal |

**Can three meals reach the day?** I combined every sample breakfast, lunch and dinner (32 days per person) and let the planner add one side per meal, without protein powder:

| | Protein reached | Without sides | Calories inside the range |
|---|---|---|---|
| Adult 1 | 28 of 32 | 16 | 22 |
| Adult 2 | 32 of 32 | 20 | 26 |
| Teen | 32 of 32 | 32 | 32 (floor) |

Every day outside the calorie range had the vegetable soup (37 kcal per 100 g) as a whole meal. **Sides are part of the plan, not an exception.**

**The floor:** in 60,000 random portions it was reached every time a side food was available. A single meal cannot repair a day of tiny meals; such days are reported in `day.shortKcal`.

## 5. What was eaten

`day_slots` returns one row per person, day and meal, also where nothing is planned.

| State | Meaning | Counts as |
|---|---|---|
| `as_planned`, `changed` | Recorded: ate the meal; "changed" has corrected grams, extras or a guess | Its numbers |
| `skipped` | Recorded: ate nothing | A real zero |
| `elsewhere` | Recorded, with typed numbers, a guess, or nothing | The numbers or the guess; otherwise a normal meal |
| `unknown` | Recorded: nobody knows | Unknown |
| `assumed` | Planned, the day is over, nobody said otherwise | The plan |
| `away` | Marked as eating elsewhere, not recorded | Once the day is over: the guess for that day, else the usual guess, else a normal meal |
| `planned` | Today or later | Nothing yet |
| `none` | Nothing planned, nothing recorded | Nothing; a past day stays empty |

- **A normal meal** is the calorie target in effect that day x the meal's share (25/35/40%), +-25%, with 10 to 20% of the calories from protein. For the sample teen, a normal lunch is 660 to 1,090 kcal and 16 to 55 g protein. It does not look at past meals. A person without a target has no normal meal, so it stays unknown.
- **Small, Normal, Big** (`guessMeal`) multiply it by 0.7, 1 or 1.5.
- **A typed meal** (`guessFromDescription`): every food found, what was found counts; some found, the larger of that and a normal meal; none found, a normal meal. The typed words stay as its name.
- **Usual meals** (school lunch, for example): one row per person, weekday and meal, with an optional standing guess. New planned meals start from it, and any single day can differ. A change counts from that day on; past days keep the guess they had.
- **`day_totals`** adds up a day: numbers, range, and how many meals are known, assumed, estimated, unknown and still open. The label is complete, estimate, at least, unknown, so far or planned. Meals still to come are kept apart from what was eaten. A count like "15 as planned, 4 changed, 2 estimated" comes from the states in `day_slots`; recorded meals have an `intake_meal_id`.
- **Not built: the foods that gave the most protein.** The lead asked for it for the Nutrition page. It needs one more read function, because assumed meals are not written down and have to be split into foods through the recipe.
- Carbs and fat are left out of a day with a guess in it. Guesses carry only calories and protein.
- **Later edits do not reach past days.** Numbers are copied into the plan and into each record.
- A dish without any nutrition counts as 0 and "at least", not as a normal meal. A planned meal without a recipe ("Pizza night") counts as a normal meal.
- Dates are plain local dates. Changing the household's time zone moves nothing. Default: `America/Los_Angeles`.
- **Export and deletion for one person** are infra's `09_person_data.sql`. The export lists assumed meals separately. Deleted days stay empty: neither an assumed meal nor the usual guess fills them again. Before a whole person is deleted from `eaters`, call `settle_past_meals()`; otherwise the food of their last meals stays in stock.

## 6. Stock and shopping

**What is stored:** one row per product and place (fridge, freezer, cupboard). Normally it only says "it is there". Optional: grams, pieces, packs, or a level (full, half, nearly empty).

| Event | Effect on stock |
|---|---|
| Photo scan | The food is there. A count from the photo is a suggestion until someone taps it. An amount known from before stays. Everything not in the photo stays |
| The same food in two photos | The higher count, never the sum |
| New food from a photo with more than 5 items | Saved as "look first" |
| Item ticked | Adds what was bought, including the surplus of a big pack |
| Day over, or meal recorded | Takes the ingredients once. An unknown amount stays unknown; only the part the plan may rely on shrinks |
| Correction: another dish, ate elsewhere, cancelled | The food comes back, and the right dish is taken |
| Food counted after the meal | That count is the truth. The meal, a correction or an undo no longer changes it |
| Meal cancelled after shopping | Food stays in stock. The line moves to "bought, not needed now", and recipes that use the food score higher |

**have / check / missing** for the chosen days plus staples:
- **have:** seen recently, and even the low guess is enough (5% short is fine). Without an amount, that means the plan needs **at most half a pack**, or 250 g if the pack size is unknown.
- **missing:** known to be gone, even the high guess is too little, or a planned ingredient was never recorded. A staple also when nearly empty.
- **check:** everything in between. Also when meals used a lot of it, or when it was not seen for 7 days (fridge) or 60 days (freezer, cupboard).
- Food for planned days that are not on the list but come before its last day is set aside first.

**How this works without any amounts:** in the sample recipes for three people, 17 of 28 ingredients come out as "have" and 11 as "check". The 11 are the foods a meal needs in bulk: meat, eggs, pasta, bread, yogurt, beans, tomatoes, carrots, berries. Half a pack is my judgement; adjust it after some use.

**The list**
- It exists only when someone asks for it, and at most one is open. It stores the exact days, so a day can be left out. While it is open, it follows plan and stock. There is one common list; whoever ticks an item ticks it for both.
- **Every line has a store,** then an aisle. The order: the store chosen for this line, the product's usual store, the store where most things of that aisle are bought, the store with the longest list, the first store. The last three are marked `is_suggested_store`. A tick alone does not make a suggestion the usual store; ticking while "I'm at" a store, or moving the line, does.
- "Missing" becomes a normal line, "check" goes to a "look first" block. Nothing is dropped silently.
- Ticks survive every plan change. If more is needed, the line opens again with the rest.
- The usual store is the one of the last tick at a store or the last move. Pack size can differ per store: for 835 g of chicken, two 1.5 lb packs or one 6 lb family pack, with part of it to the freezer.
- The four stores are created with the household. More are one row each. There are no prices, and the app never says that a store has an item today.
- **Always keep** (`is_staple`) is set only by the household. It no longer means "hidden from the list".

## 7. Macros, sources and suggestions

**Barcodes** are stored as printed, with leading zeros. Codes a store makes itself (weighed meat, deli) are refused, because they mean something else in the next store.

**Nutrition source:** missing < generic (USDA) < branded database < label = typed in = negligible (salt, water). An equal or stronger source replaces the old one; a weaker one only when the user insists. Recipes follow at once and meals from today on are refreshed. Past, cooked and eaten meals never change.

**Protein comparison:** per 100 g, and per `portion_g` (one usual portion, only for display).

**Recipe source:** typed in, link, online search, photo, text or AI, with address and site name. The database refuses an AI recipe that has a link. The site's own nutrition is kept for comparison and never used in a calculation. The same page is recognised even with tracking parameters, "www." or another protocol.

**Suggestions and replacements** (plain scoring, no AI):

| Points | Part | Full points when |
|---|---|---|
| 30 | Protein | Protein per calorie meets what the adults need |
| 20 | Freshness | Last cooked at least 14 days ago (a setting) |
| 20 | Taste | Average lasting rating of those eating |
| 20 | At home | All fresh ingredients are there; "check" or "on the list" counts half |
| 10 | Variety | Main protein not planned yet |

- Protein counts in the score, but the reasons shown to people name only food ("4 of 5 fresh ingredients at home").
- **Left out:** anything someone eating does not want right now (a recipe, one ingredient, or a food group such as fish), already planned, or rated down by everyone.
- "Not now" has a start and end date and is separate from the lasting rating.
- Example: the stew is cancelled after chicken and onions were bought. Chicken curry moves from second place (76.0) to first (92.7).
- The weights are my judgement.

## 8. What I ran

- **Database:** 35 tests on Postgres 17.5 and on 19.0 (PGlite, in-process). All 70 pass.
- **First run:** one test starts with an empty database, loads the migrations (all but `01`, which needs the real auth server), adds a member, runs the setup, plans a meal and confirms it.
- **Two phones:** eight actions, each against a dish that was replaced, moved or cancelled on the other phone. The test compares 11 tables before and after a refused tap: nothing changes. New portion sizes are accepted.
- **Past meals:** ingredients leave once, without a tap. Corrections (ate elsewhere, skipped, ate it after all, undo, another dish, cancelled) put the stock right. Food counted after dinner stays as counted after an undo, a correction and the next day.
- **A normal meal** gives the same numbers in SQL and TypeScript for 76 calorie targets and all three meals.
- **Access:** a stranger and a member of another household read 0 rows and can change or add nothing in all 25 household tables. `anon` can read no table and call no function. infra's `04_every_table.sql` returns zero rows with all migrations loaded.
- **Do the tests notice mistakes?** `mutate.py` breaks the schema in 91 ways, such as RLS off, stock taken twice, an old screen accepted, or a line without a store. All 91 were caught.
- **Portioning:** the cases above and 60,000 random portions.

**What stack ran** (on the schema of 00:06; since then one line in `check_item` changed)
- Two sessions at the same moment, on a real Postgres 17 with supabase-js, 25 rounds each: confirm with confirm, confirm with replace, settle with settle, settle with confirm. Stock went down once. The tests fail when the locks are removed.
- Its scripts for outdated taps, undo and past meals. I ran them again on the final schema with the results it describes.

**Not tested**
- A hosted Supabase project, Realtime delivery from it, and an AI model filling in the shapes.
- Two sessions at the same moment for the functions stack did not cover, such as the shopping functions.
- Food values, yields and pack sizes in the sample data are approximate: UNVERIFIED.

## 9. Limits and open questions

1. **Cooking yield is the weakest number.** Weighing the pot once per recipe fixes it for good.
2. **Assumed meals take food from stock.** The lead had asked to only mark such food as "check". With no confirming at all, that mark would stay until the food is seen again, amounts would never go down, and most foods the meals use would soon be "check". So the food is taken, and an amount becomes a rough one (+-30%), which asks for a look when it gets close.
3. **Assumed meals are only as true as the plan.** If nobody records that dinner was pizza, both the Nutrition page and the stock are wrong. The page shows the number of assumed meals for that reason.
4. **Today's dinner still counts as "needed" until midnight,** even after it was eaten. A list made late in the evening can ask for a few things too many.
5. **A leftover meal takes nothing from stock.** If it is cancelled after the first meal was cooked, the food in the fridge is not tracked.
6. **Undo after shopping can miss food.** If a meal used up the last of something, more was bought, and only then the meal is undone, the old amount does not come back. The app then asks to buy a little too much.
7. **My own judgement, adjust after some use:**
   - half a pack, or 250 g, for food without an amount
   - 7 and 60 days for "not seen for a while", and +-30% for rough amounts
   - 10:00, 14:00 and 20:00 as the end of a past meal, used only to decide whether a kitchen scan came before or after it
8. **For the owner:** which standing guess fits Filip's school lunch? Once his school days are marked as "eats elsewhere" in the setup, a normal lunch counts until someone sets a guess. If they are not marked, those lunches stay empty.

## 10. Targets for adults

- **Protein:** 1.6 g per kg is a sensible start. [US guidelines](https://www.realfood.gov/documents/DGA.pdf): 1.2 to 1.6. [ISSN](https://pmc.ncbi.nlm.nih.gov/articles/PMC5477153/), for people who train: 1.4 to 2.0. [Morton 2018](https://pmc.ncbi.nlm.nih.gov/articles/PMC5867436/): no further muscle gain above about 1.6. [EFSA](https://www.efsa.europa.eu/sites/default/files/2017_09_DRVs_summary_report.pdf): 0.83 is the reference, and twice that is safe.
- **Energy:** typed in, or from a calculator that forgets the weight. The maximum is about 5 to 8% above the target.
- Weight, height and birth date are not stored for anyone.
