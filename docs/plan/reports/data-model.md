# Data model and domain logic

What is stored, the rules behind it, and what every button calls. If this page and the SQL files ever differ, the SQL files are right. "DECISIONS" is [`docs/plan/DECISIONS.md`](../DECISIONS.md).

| File | Content |
|---|---|
| `supabase/migrations/*.sql` | 29 tables, 4 views, 48 functions for the app, access rules, live updates. They run in the order of their names |
| `src/domain/drafts.ts` | Shapes for products, recipes and stock: `*Draft` (what the AI fills in, as printed) and `*Input` (reviewed and saved) |
| `src/domain/plan.ts` | Shapes for planning, eating and first-run setup; the Small, Normal and Big guess |
| `src/domain/rpc.ts` | Turns those shapes into the JSON the database functions read. The only place that knows both spellings |
| `src/domain/portioning.ts`, `build-meal.ts` | Who gets how much; a recipe and the people who eat it become a planned meal |
| `src/domain/rotation.ts`, `shopping.ts`, `size-text.ts`, `normalize.ts`, `step-text.ts` | Suggestions; the list as the phone shows it; grams as a US shop says them, for Shopping and At home; labels and kitchen units; amounts inside the steps of a recipe |
| `tests/database` | Tests of all this in a small Postgres (section 8). `shim.sql` and `sample.ts` are test data only |

## 1. Decisions

1. **The plan is just the planned meals of the coming days.** There is no plan or week table to create first. "Three more days" means saving three more days of meals.
2. **Planned and eaten are separate records.** Neither changes the other.
3. **Unknown is never zero.** A past day with no plan and no record stays empty. A past planned meal nobody touched counts as eaten as planned, and `day_totals` says how many meals were assumed. Nothing is written down for it, so a later correction always wins.
4. **Recipes have 1 to 5 parts** (chicken, rice, salad). Without parts, three people can only eat different amounts of the same mix.
5. **Portion rule:** a dish stays that dish. The whole dish gets larger or smaller to fit each person's calories; nothing is swapped for protein. If a plate is short of protein, the planner adds one ordinary side by itself (`withSide`), never a supplement, or the day's other meals make up for it. What is still missing stays missing. The screen shows the side as food, without numbers.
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
  products |o--o{ imports : "new label for it"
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
  stores |o--o{ shopping_items : "chosen or suggested"
  stores ||--o{ shopping_visits : "last tick of each adult"
```

`reference_foods` (USDA, per 100 g, fiber already taken out of the carbs) stands alone and is filled by `20261222001200_reference_foods.sql`:
- `kind = prepared`: dishes and drinks with their sizes, read when somebody types in a meal eaten elsewhere.
- `kind = generic`: the USDA entries behind the everyday foods of `src/content/foods.ts`. A product with such values has `nutrition_source = generic` and notes the entry in `nutrition_ref`.

**What the names do not tell**
- `eaters.user_id` is the account of that person. The first setup sets it for the adult who does it, "Which one are you?" for the other one. It is empty for somebody without a login.
- `planned_meals.last_change` and `intake_meals.last_change` are the id of the change that wrote the meal or the record last (section 3).
- `planned_meals.cooked_at` is when somebody first said that they ate the meal. Food counted after that stays as counted. It stays when that record goes and another one is left; `change_meal` empties it when nobody says any more that they ate it.
- `recipes.version` changes with every save of the recipe (section 3).
- `recipe_ingredients.amount_open` means nobody has said how much yet, so the recipe goes on asking "How many?". Without it, a main ingredient without grams would look like salt.
- `usual_meals.size` keeps Small, Normal or Big. The numbers next to it follow that person's calorie target.
- `shopping_items`: `suggested_store_id` pins the store the line came with. `before_g`, `frozen_g` and `stock_before` are what an untick needs.
- `shopping_lists.answers` remembers each "Buy", "I already have this" and "Freeze" by the id of the tap, so that it can be sent twice and undone.
- `households.recipe_units` (`metric` or `us`) only says how recipes and plates are shown. Amounts are saved as somebody wrote them, with their grams.
- `households.photos_checked_on` is the last day somebody's app cleaned up import photos.

**From an empty database to the first plan**
1. **All migrations run.** `20261222000600_household.sql` creates the one household; a trigger adds its four stores, and the time zone is a column default.
2. Both adults sign in once. Snippet B of [`infra.md`](infra.md) makes them members. It stops with an error if the household is missing.
3. The first adult to open the app names the people, sets targets, marks who usually eats elsewhere, and chooses whether to start with the foods and recipes of `src/content`. The names are saved last: `setup_eaters(...)`. It works once. The second adult gets `already_set_up`, and a signed-in stranger gets `not_a_member`. A target can be left out and added later.
4. The other adult says who they are: `link_me(...)`.
5. The first meal can be planned.

**Units**

| Question | Rule |
|---|---|
| Storage | Per 100 g of the product as sold. Carbs and fiber are stored separately. Sodium is stored; salt = sodium x 2.5 ([EU annex I](https://www.legislation.gov.uk/eur/2011/1169/annex/I)). |
| Raw or cooked | Ingredients are weighed as bought. Portions are cooked grams. `cook_yield` links the two until someone weighs the pot. |
| Weighing the pot | Everyone keeps their share and macros; only the grams change. 594 g planned, 540 g measured: 200 g becomes 182 g, still 263 kcal. Plates and macros keep their decimals and only the screens round, so after a slip the right weight gives the old plates again. |
| US labels | Value / serving grams x 100. Rounding on the label ([21 CFR 101.9(c)](https://www.govinfo.gov/content/pkg/CFR-2024-title21-vol2/pdf/CFR-2024-title21-vol2-sec101-9.pdf)) means +-1.6 g protein per 100 g for a 32 g serving and +-10 g for a 5 g serving. The app warns above 3 g. |
| Carbs on screen | As on a US label: carbs plus fiber, called `total_carbs_g` in every total. If a label states no fiber, `fiber_partial` is true. The review screen shows the printed numbers. |
| Reading a US label | Printed carbs minus fiber. If the fiber row is missing, it is below 1 g (same section) and counts as 0. |
| Cups, spoons, pieces | The product's own measure, then density, then an estimate shown as such, else ask. |
| Drained, peel | `usable_fraction`, for example 0.6 for canned beans. The list divides by it. |

## 3. What each button calls

All are Postgres functions called with `rpc()`. They run as the signed-in user, so the access rules apply inside them too. Nobody who is not signed in can call any of them.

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

**Meals**

| Action | Function | Answer, and what a second tap does |
|---|---|---|
| Every tap on a meal, and its Undo | `change_meal(id, mine, seen, steps)` | `saved`, and `saved` again for the same `id`. All steps are saved or none; see below |
| New portions for planned meals, after a changed recipe or new targets | `resize_meals(meals)` | `saved` again. All or nothing. Refused if a meal is gone, was weighed, has a portion set by hand, or eats other leftovers than the phone thought; the app then reads the plan again and repeats, three tries in all |
| Pot weighed | `weigh_component(id, grams, remember, seen_g)` | No answer; the same weight again is fine. Refused if the pot has another weight by now than `seen_g`, the one on the screen; without `seen_g` nothing is compared. With `remember` (the default) the recipe keeps the cooked weight for next time |
| Undo of that | `undo_weight(id, was)` | No answer; twice is fine. `was` is `{cooked_g, is_weighed, remembered_g, set_g}`: how it was before, and in `set_g` the weight that is taken back. Refused if the pot has another one by now. The recipe goes back to `remembered_g` only if it still has the weight of this pot |
| App opens | `settle_past_meals()` | Number of past meals whose ingredients left the stock; then 0 |

The steps of `change_meal`. Most of them run a function that also works on its own, but no screen calls those directly:

| `do` | Runs | For |
|---|---|---|
| `save` | `save_plan(meals)` | "Plan more days", a dish on an empty day, somebody who eats at home after all, and putting meals back. Two meals can trade places |
| `replace` | `replace_meal(seen, meal, reaction)` | Another dish. The screens send no `reaction`; "Not for a while" is its own step |
| `cancel` | `cancel_meal(id, seen)` | Everybody eats out |
| `leave` | `cancel_for_eater(id, seen, person, guess)` | One person eats out. Less is cooked, but never less than what is on the other plates. If the meal eats leftovers, the meal they come from gets smaller too, as long as that one is still ahead and not weighed. The last person leaving cancels the meal |
| `remove` | `remove_meals(meals)` | Undo of new meals. Refused if a meal was weighed, has a portion set by hand, or another meal is waiting for its leftovers. The open list follows: what nobody bought goes, what was bought stays bought |
| `record` | `record_intake(id, seen, entries, date, slot)` | What somebody ate. Replaces that person's record. A part can be named by its `position` in the dish. With `of` next to its `grams`, the plate the phone saw (above 0), the amount follows the plate as it is now. `at`, in the entry, is when a record that comes back was made: food counted after that stays as counted |
| `forget` | | No record any more: the meal counts as it was planned, and the stock follows |
| `aside` | | Records that stay as they are while later steps write the meal, which is refused otherwise once somebody ate from it. Then the same records count again, except one that a later step wrote anew. Refused if somebody who ate the dish is no longer at the table, or if the meal has moved to another day or time |
| `dislike`, `undislike` | | "Not for a while", and its Undo |

**No screen uses** `confirm_meal(id, seen)`, "We ate this", and `unconfirm_meal(id)`, its Undo. They are optional: a planned meal counts as eaten once its day is over. `record_intake` without a meal (`id` null, with date and slot) is not used either.

**Shopping**

| Action | Function | Answer, and what a second tap does |
|---|---|---|
| Make a list, or change its days | `create_shopping_list(days)` | Id of the open list, the same one again. Without days: a new list has staples and hand-written items only, an open one keeps its days |
| Finish the list | `close_shopping_list(id)` | Same |
| Undo of "Finish" | `reopen_shopping_list(id)` | Same. Refused if there is a newer list |
| Tick or untick | `check_item(id, checked, bought, store, to_freezer, pack, at)` | Same. `bought` is the total bought on this list, as a target; see below |
| "Freeze the rest?" after a tick | `freeze_item(id, grams, tap)` | Same. `grams` is how much of what this line brought is in the freezer. Moves only what is still there. `tap` is an id from the phone, for Undo: sent again with it, nothing changes, not even after the Undo |
| Move a line to another store | `move_item(id, store)` | Same. The app remembers it for the product |
| "Buy", or "I already have this" on an open line | `answer_check(id, enough, tap)` | The stock before and after the answer, for Undo; null if nothing changed, because the line is gone, ticked or not a known food. `tap` is an id from the phone: sent again with it, nothing changes and the first answer comes back (null once it was undone) |
| Undo of an answer or of "Freeze" | `undo_answer(null, tap)`; for an answer also `undo_answer(answer)` | Same. The stock is exactly as before the tap. Refused if it changed in any way since, and after an answer also if the food was bought |
| "+ Add something" | `add_shopping_item(id, text, amount, aisle, store)` | Id of the line, the same one again. It is another id if the thing was waiting on the list already; if that line stood under "Maybe at home", it is now to be bought. A text that is exactly the name of a saved food belongs to that food |
| "Remove from the list", and Undo of "+ Add something" | `remove_shopping_item(id)` | Same. Only a hand-written line that is not ticked; any other line stays, without an error |

**At home**

| Action | Function | Answer, and what a second tap does |
|---|---|---|
| Open "At home" | `home_check(days)` | What the days and the staples need and what is there, one row per food. Writes too: it settles past meals first |
| Stock scan or correction | `set_stock(items)` | Same |
| Undo of a correction | `restore_stock(food, place, set, was)` | `true`. `false` and nothing written if the amount or level is no longer the one the tap had set (`set`), so usually also on a second tap. `was` is the row as it was; null = there was none |
| Name, place, usual shop, "Always keep" of a food | `set_food(food, changes)` | Same. What is not mentioned stays. The old name still finds the food. What is at home moves along to the new place, unless that place has some already. Refused if another food has the new name already |

**Recipes, foods and imports**

| Action | Function | Answer, and what a second tap does |
|---|---|---|
| New food | `save_product(food)` | Its id. Sent again, it changes nothing |
| Save a recipe | `save_recipe(recipe, id)` | Its id, the same one again. Parts keep their ids, so planned meals stay linked. Foods typed in with the recipe come along as `new_foods` and are saved with it or not at all. From the editor it is refused if somebody else saved the recipe meanwhile; see below |
| After that | `refresh_planned_nutrition(recipes)` | Ids of the planned meals from today on whose numbers were copied again. Portions stay as they are; `resize_meals` changes those |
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
- `store` is the shop whose heading the line stood under. It is remembered for the product. A tick also saves shop and time (`at`) in `shopping_visits`, for the name beside the shop.
- `to_freezer` and `pack` exist, but the Shopping page does not send them; it uses `freeze_item`.

**Two people change one recipe.** Every save gives the recipe a new `version`.
- The editor sends `seen_version`, the version its changes started from, and `version`, made on the phone once for all changes until they are saved. So the same save can be sent twice.
- If the recipe has another version by then, nothing is written. The editor shows the other version and keeps yours one tap away.
- Without `seen_version` nothing is compared: imports and the starting recipes.
- The weight of a pot stays while its part is made of the same food, also if it was weighed during the editing. Weighing, removing a recipe and new macros do not change the version.

**One tap is one change, and never over something the phone has not seen.** Every change of a meal has an id from the phone. The meal keeps the latest one as `last_change`.
- **What counts as a change:** dish, time, status, people, plates, sides, a weighed pot, new macros, and what somebody recorded. The end of the day and food leaving the stock do not count.
- **`seen`** lists the meals the tap may write or disturb, with those linked to them as leftovers: `{id, status, change}`, where `change` is their `last_change` as the phone loaded it. If one of them has another by now, nothing is written. The same goes for a step that names a meal which is neither in `seen` nor last written by this phone, so new meals that arrive twice do not go over what the other phone did in between.
- **`mine`** are the last 50 changes of this phone. What it wrote itself, it has seen, also before it has fetched again.
- **What one person ate** needs no `seen`. The step carries `change`, and `was`, the change that wrote that person's record (null = there was none). Only that record has to be the same, so two people can say at the same moment what they ate. Only `record` and `forget` can do this, and an empty `change` counts as not seen. If the meal has changed since, grams of a part count only with `of`; without it the step is refused.
- **Undo is a change of its own,** so it is refused, too, if somebody changed the meal meanwhile. It puts back the old plan of the meal, and of the meals linked to it as leftovers that nobody has eaten yet. It uses `save`, because `replace` would lose the leftover link. Records that are still there step aside; those that went are written again, with `at`. If one of them no longer fits the dish, the whole Undo is refused.

**`expected`, inside a step and in `resize_meals`,** is the meal as the screen showed it: `{recipe_id, title, date, slot, status}`, built with `seenJson()`. The recipe alone is not enough: when two dinners trade places, each keeps its id and its recipe. Whoever writes or removes a whole meal also sends `eating`, the ids of the people at the table. Without it, they are not compared.

| Function | Done | Nothing was written |
|---|---|---|
| `change_meal` | `saved` | `changed_by_someone_else`, `cancelled`, `already_eaten`, `person_is_away`, `not_found` |
| `save_plan`, `resize_meals` | `saved` | `changed_by_someone_else`, `cancelled`, `already_eaten` |
| `remove_meals` | `removed` (also if the meals are gone already) | `changed_by_someone_else`, `cancelled`, `already_eaten` |
| `replace_meal` | `replaced`, `already` | `changed_by_someone_else`, `cancelled`, `already_eaten`, `not_found` |
| `cancel_meal`, `cancel_for_eater` | `cancelled` | `changed_by_someone_else`, `already_eaten`, `not_found` |
| `confirm_meal` | `confirmed`, `already` | `changed_by_someone_else`, `cancelled`, `not_found` |
| `record_intake` | `recorded` | `changed_by_someone_else`, `cancelled`, `person_is_away`, `not_found` |
| `unconfirm_meal` | `planned`, `cancelled` (the meal was a canceled one), `still_eaten` (a typed record stays) | `not_found` |
| `setup_eaters` | `created` | `already_set_up`, `not_a_member` |
| `link_me` | `saved`, `already` | `taken`, `not_found` |

- **`changed_by_someone_else`:** in `change_meal`, a meal or record with another `last_change`, or a meal the phone has not seen. In the other functions: another dish, another day, other people at the table (if `eating` was sent), or a part of the meal is gone. New portion sizes of the same dish are fine there.
- **`already_eaten`:** somebody recorded eating it; undo that first. A past meal nobody recorded can still be replaced or canceled.
- **`person_is_away`:** that person was marked as eating elsewhere.
- **`not_found`:** gone, or not this household's.
- When nothing was written, the screen shows a message and fetches again.

**The other functions refuse with an error.** Nothing is written then, and sending the same again does not help. An error in a step comes out of `change_meal` as it is.

| Code | Meaning | From |
|---|---|---|
| `P0001` | Bought meanwhile | `undo_answer` |
| `P0001` | There is a newer list | `reopen_shopping_list` |
| `P0010` | The stock has changed since | `undo_answer` |
| `P0010` | Somebody else has changed the recipe since | `save_recipe` |
| `P0010` | The pot has another weight by now than the phone showed. The Cook screen shows it as `changed_by_someone_else` | `weigh_component`, `undo_weight` |
| `P0002` | The line, list, shop, food, recipe, import, part or person is gone, or not this household's | `check_item`, `freeze_item`, `move_item`, `undo_answer`, `add_shopping_item` (no open list), `reopen_shopping_list`, `set_food`, `set_usual_meals`, `set_targets`, `save_recipe`, `save_import`, `weigh_component`, `undo_weight`, `record_intake` (a food in an entry) |
| `22023` | Targets for a past day; "eaten as planned" without a planned meal; an unknown step, or `of` not above 0 | `set_targets`; `record_intake`; `change_meal` |
| `22004` | No date given | `delete_eater_history` |
| `23505`, message `name taken` | Another food has that name; the detail says which | `set_food` |
| `23505` | One person would eat two planned meals at the same time: the other phone planned that day a moment earlier. The Meals screens show it as `changed_by_someone_else` | `save_plan`, `replace_meal` |

- **Views to read:** `shopping_lines`, `recipe_nutrition`, `component_nutrition`, `stock_amounts`.
- **`home_check(days)` reads and writes,** so it cannot run as a GET or in a read-only transaction.
- **Ids come from the client** for people, meals, products, recipes, recipe parts, changes of a meal, reactions, hand-written lines, and the taps "Buy" and "I already have this". Parts of a planned meal keep their id when it is saved again.
- **Undo keeps what someone typed in.** If a hand-made record of the meal remains, it was cooked and stock stays reduced.
- **Live updates:** a trigger on `planned_meals`, `planned_meal_eaters`, `intake_meals`, `shopping_lists`, `shopping_items`, `shopping_visits` and `stock_items` sends the name of the table, and nothing else, to the private Realtime topic `household:<id>`. Once per change and table, after the commit. Only members of that household can listen, and no phone can send. No table is published any more: that way strangers could hear empty events. A message only means "fetch again", and the app also fetches after every reconnect. Weighing a pot and better macros touch `planned_meals`, so the other phone notices.
- **One lock per household.** Functions that change plan, stock, list or people take it first, so two phones wait for each other for a moment instead of mixing their changes. `close_shopping_list` needs none, it changes one row. `save_product` and `save_recipe` do not take it when they are called on their own; of two saves of one recipe, the second waits for the first.

## 4. Portioning

**What a meal should give:** (day target - the day's other meals) x this meal's share of what is still open.
- Shares are breakfast 25%, lunch 35%, dinner 40%. They cover the whole day. This is my judgment, not a nutrition rule.
- The result stays within 50 to 140% of a normal meal, so a skipped lunch does not double dinner. In "floor" mode it never goes below 100%.
- Other meals count as recorded, else as planned or estimated. One that nobody knows anything about counts as a normal meal. So does one with food without nutrition that adds up to less than half a normal meal.

**The plate**
- Salad and sauce stay at one serving. The main parts share one factor, chosen for the calories. If the plate is short of protein, the whole dish may grow within the calorie range.
- Every part has limits. Where they stop one part, the others may go on, up to 1.5 times out of the recipe's proportions.
- Amounts are whole pieces or 5 g, finer for small things such as a dressing. Food in pieces may be one piece off the proportions.

**Sides**
- **For protein:** a plate that is still more than 5 g short gets one side, one ordinary serving at most. The dish makes room as a whole. If less than 90% of it would be left, the side is half a serving, or there is none.
- **For a calorie floor:** the dish grows first. Then sides are added, one serving of each food in turn, until the floor is reached. Such a plate gets no other side for protein.
- **The rest of the day:** when the planner fills open meals, a lean dish makes it look for more protein in the day's other open meals (section 7).

**No numbers to size by:** a person without a target, or a dish with too much food without nutrition, gets ordinary servings. Missing numbers never block a plan.

**A changed recipe or new targets:** `resizePlannedMeals()` works out new portions for the meals still ahead. The recipe editor and the Targets page call it after saving. Dishes, sides and people stay. A meal that was weighed or has a portion set by hand keeps its amounts.

**Options compared** (600 random three-part plates for adults, before extras):

| Option | Protein shortfall | Calorie miss | Plates with far too much rice |
|---|---|---|---|
| A. Scale the whole plate | 9.1% | 2.2% | 0% |
| **B. Scale the main parts together (chosen)** | **6.7%** | 8.8% | 1.2% |
| C. Try every combination | 2.8% | 5.7% | 0% |

B is not the closest to the targets, but it keeps the dish (decision 49 in `DECISIONS.md`). C is better on all three numbers because it changes the dish: on about one plate in four it gave more than 1.5 times as much chicken for the rice as the recipe (measured once, on 22 December 2026). A also makes the salad larger. The 1.2% are all plates with food in whole pieces, which A and C ignore.

**Cases** (sample targets: Adult 1 2,400 kcal and 150 g protein; Adult 2 1,900 and 115; Teen floor 2,200, aim 2,500, no maximum, 55 g):

| Case | Result |
|---|---|
| Chicken, rice, salad on a normal day | Adult 1: 245 + 315 + 175 g, 966 kcal, 86 g protein. Adult 2: 190 + 245 + 175 g, 777 kcal, 68 g. Teen: 255 + 330 + 175 g, 1,003 kcal |
| One-pot stew | 850, 730 and 850 g. One number per person: calories decide |
| **Adult 2 cancels** | Chicken to cook drops from 690 to 500 g. The other plates do not change |
| **Lunch unknown** (recorded so, or no target yet) | Adult 1's dinner stays normal (966 kcal). The day shows 1,566 kcal "at least" and is never called short |
| Lunch elsewhere, about 1,100 kcal | Adult 1's dinner becomes 845 kcal with 74 g protein. The teen's dinner is not reduced |
| Lunch skipped | Dinner grows to 1,249 kcal, not to the full missing amount |
| Protein out of reach (light day, tomato pasta) | Adult 1 gets 32 of 84 g. The best ordinary side, 200 g of Greek yogurt, leaves 33 g open; for Adult 2 it leaves 19 g. Nothing appears on the everyday screens; such a meal scores lower in the suggestions |
| Teen, vegetable soup | Bread, milk, yogurt and eggs are added to reach the floor: 958 kcal |

**Can three meals reach the day?** Every sample breakfast, lunch and dinner combined (32 days per person), with one side per meal and without protein powder:

| | Protein reached | Without sides | Calories inside the range |
|---|---|---|---|
| Adult 1 | 20 of 32 | 16 | 22 |
| Adult 2 | 24 of 32 | 20 | 24 |
| Teen | 32 of 32 | 32 | 32 (floor) |

Every day outside the calorie range had the vegetable soup (37 kcal per 100 g) as a whole meal. **Sides are part of the plan, not an exception.**

These are all combinations of six sample recipes, also the lean ones together. The planner chooses better: in 60 random weeks with the starting recipes, everybody reached protein on at least 95 of 100 days and the calories on all of them (`src/domain/many-weeks.test.ts`, part of `pnpm test`).

**The floor:** in 60,000 random portions it was reached every time a side food was available. A single meal cannot repair a day of tiny meals.

`pnpm test:db` works out the numbers in these tables again and prints them (`tests/database/portions.test.ts`).

## 5. What was eaten

`day_slots` returns one row per person, day and meal, also where nothing is planned.

| State | Meaning | Counts as |
|---|---|---|
| `as_planned`, `changed` | Recorded: ate the meal; "changed" has corrected grams, extras or a guess | Its numbers |
| `skipped` | Recorded: ate nothing | A real zero |
| `elsewhere` | Recorded, with typed numbers, a guess, or nothing | The numbers or the guess; otherwise a normal meal |
| `unknown` | Recorded: nobody knows | Unknown |
| `assumed` | Planned, the day is over, nobody said otherwise | The plan |
| `away` | Not recorded, and marked as eating elsewhere: for this meal, or as usual if nothing is planned | Once the day is over: the guess of that meal or of the usual one; without a guess, a normal meal |
| `planned` | Today or later | Nothing yet |
| `none` | Nothing planned, nothing recorded | Nothing; a past day stays empty |

- **A normal meal** is the calorie target in effect that day x the meal's share (25/35/40%), +-25%, with 10 to 20% of the calories from protein. For the sample teen, a normal lunch is 660 to 1,090 kcal and 16 to 55 g protein. It does not look at past meals. A person without a target has no normal meal, so it stays unknown.
- **Small, Normal, Big** (`guessMeal`) multiply it by 0.7, 1 or 1.5.
- **A typed meal** (`guessFromDescription`): every food found, what was found counts; some found, the larger of that and a normal meal; none found, a normal meal. The typed words stay as its name.
- **Usual meals** (school lunch, for example): one row per person, weekday and meal, with a size or a guess. New planned meals start from it, and any single day can differ. A change counts from that day on; past days keep the guess they had. Small and Big are worked out again when that person gets a new target.
- **`day_totals`** adds up a day: numbers, range, and how many meals are known, assumed, estimated, unknown and still open. The label is complete, estimate, at least, unknown, so far or planned. Meals still to come are kept apart from what was eaten.
- **`protein_sources`** says which foods the protein came from. Meals nobody recorded are split into foods through the recipe.
- **`missing_food`** says how much food without nutrition was eaten. The Nutrition page calls a day "at least" from 15 g of it a day; `day_totals` does so from the first gram.
- Carbs and fat are left out of a day with a guess in it. Guesses carry only calories and protein.
- **Later edits do not reach past days.** Numbers are copied into the plan and into each record.
- A dish without any nutrition counts as 0 and "at least", not as a normal meal. A planned meal without a recipe ("Pizza night") counts as a normal meal.
- Dates are plain local dates. Changing the household's time zone moves nothing.
- **Export and deletion for one person** are in `20261222000500_person_data.sql`. Deleted days stay empty: neither an assumed meal nor the usual guess fills them again. Before a whole person is deleted from `eaters`, call `settle_past_meals()`; otherwise the food of their last meals stays in stock.

## 6. Stock and shopping

**What is stored:** one row per product and place (fridge, freezer, cupboard). It says how much: grams, pieces, packs, or a level (full, half, nearly empty). "It is there", said without an amount, is one usual pack: a guess. Then `is_rough` is true, and `at_least_g` beside the amount holds what the plan may rely on, half a pack at first. Only a food whose pack size nobody knows has no amount; the app asks for it.

| Event | Effect on stock |
|---|---|
| Photo scan, typed in, "Still there?" | The food is there. A count from the photo is a suggestion until someone taps it. Without one, an amount known from before stays, else it is one usual pack, a guess. Everything not in the photo stays |
| The same food in two photos | The higher count, never the sum |
| New food seen only in photos with more than 5 items | Saved as "needs a look" |
| Line ticked | Adds what was bought, including the surplus of a big pack. If nobody knows how much: one usual pack more, a guess |
| Line unticked | Back to the total before that tick. After a guess, the stock is as it was before |
| "Freeze the rest?" | That much moves to the freezer. Undo puts every place back exactly as it was |
| "I already have this" | It is there, at least as much as needed: a guess in whole packs, unless a known amount is enough. That one stays |
| "Buy" | There is none left |
| Day over, or meal recorded | Takes the ingredients once. A known amount becomes a rough one (+-30%). Of a guess, the amount and the part the plan may rely on shrink; neither goes below zero, and a little of the amount stays, because a meal that needed more says nothing about what is left. Then the app asks "Still there?" |
| Correction: another dish, ate elsewhere, canceled | The food comes back, and the right dish is taken |
| Food counted after the meal | That count is the truth. The meal, a correction or an undo no longer changes it |
| Meal canceled after shopping | Food stays in stock. The line moves to "Bought, not needed now", and recipes that use the food score higher |

**have / check / missing** (`home_check`) for the chosen days plus staples:
- **have:** seen recently, and even the low guess is enough (5% short is fine). If nobody counted it, that means the plan needs **at most half a pack**, or 250 g if the pack size is unknown.
- **missing:** known to be gone, or even the high guess is too little. A staple also when nearly empty. A food that was never recorded is missing if the plan needs it and it is not a staple. A pinch "to taste" is only a "check".
- **check:** everything in between. Also a staple that was never recorded, or a pinch of something, food that meals used a lot of, and food not seen for 7 days (fridge) or 60 days (freezer, cupboard).
- Food for planned days that are not on the list but come before its last day is set aside first.

If nobody counts anything, "check" is left for the foods a meal needs in bulk, such as meat, eggs, pasta and bread. Half a pack is my judgment; adjust it after some use.

**The list**
- **One common list.** It exists only when someone asks for it, and at most one is open. It stores the exact days, so a day can be left out. Whoever ticks an item ticks it for both.
- **It follows plan and stock while it is open.** "Missing" becomes a line to buy, "check" goes under **"Maybe at home"** with "Buy" and "I already have this". Food that no planned meal uses any more leaves the list, unless some of it was bought: then it stands under "Bought, not needed now".
- **Every line has a store,** then an aisle. The first of these that exists:
  1. the store chosen for this line, by a move or a tick
  2. the product's usual store: the one of its last tick, its last move, or its page under At home. For a hand-written thing, the last store chosen for the same words
  3. the suggestion this line came with (`suggested_store_id`), so that a line does not wander while others are ticked
  4. the store that most products of that aisle are known for
  5. the store with the longest list, then the first store

  The last three are marked `is_suggested_store`. A tick counts for the store whose heading the line stands under, so it makes a suggestion the usual store.
- **Amounts are whole packs or pieces,** and 5% short is fine: 700 g is one pack of 680 g. A head of garlic or a bunch of parsley is a pack of one piece (`pack_g` = `piece_g`). The pack size can differ per store: 835 g of chicken is two 1.5 lb packs or one 6 lb family pack, and then the app asks "Freeze the rest?".
- **Nobody knows how much** ("How many?" in the recipe, `amount_open`): no amount is made up.
  - Never recorded at home: something to buy, without an amount. The tick means "it is there".
  - Some of it is at home: `home_check` says "have", but the list asks under "Maybe at home", until somebody answers. The next list asks again.
  - Another dish needs a known amount of it: the row shows that amount and "or more".
- **Ticks survive every plan change.** If more is needed, the line opens again with the rest. An untick then goes back to what was bought before.
- **Hand-written lines** that nobody ticked move to the next list.
- **What an item is for** is worked out on the phone, by `mealsFor()` in `src/domain/needs.ts`: the meals on the days of the list that would miss the food without what this list has brought (stock minus `bought_g`, as one plain amount). So a tick changes nothing. Under "Maybe at home" the doubt itself counts, as on the page of a dish. Item and stock are read in one statement, and the phone keeps the answer with the list.
- **The name beside a shop** comes from `shopping_visits`: the store and time of each adult's last tick. The page ignores it after two hours, and for an account that is not linked to a person.
- **Without a signal** ticks and other changes wait on the phone, also through a reload, and any signed-in page sends them in order. That is why each of them can be sent twice (section 3).
- The four stores are created with the household. More are one row each. There are no prices, and the app never says that a store has an item today.
- **Always keep** (`is_staple`) is set only by the household. It does not hide anything from the list.

## 7. Macros, sources and suggestions

**Barcodes** are stored as printed, with leading zeros. Codes a store makes itself (weighed meat, deli) are refused, because they mean something else in the next store.

**Nutrition source:** missing < generic (USDA) < branded database < label = typed in = negligible (salt, water). An equal or stronger source replaces the old one; a weaker one only when the user insists. Recipes follow at once, and meals from today on are refreshed. Past and recorded meals never change.

**Recipe source:** typed in, link, online search, photo, text or AI, with address and site name. The database refuses an AI recipe that has a link. The site's own nutrition is kept for comparison and never used in a calculation. The same page is recognized even with tracking parameters, "www." or another protocol.

**Suggestions and replacements** (plain scoring, no AI):

| Points | Part | Full points when |
|---|---|---|
| 30 | Protein | Protein per calorie meets what the adults need |
| 20 | Freshness | Last cooked at least 14 days ago (a setting) |
| 20 | Taste | Average lasting rating of those eating |
| 20 | At home | All fresh ingredients are there; "check" or "on the list" counts half |
| 10 | Variety | Main protein not planned yet |

- **The meals of one day make up for each other.** Dinner is chosen first, then lunch, then breakfast. After a lean dish the open meals of that day need more protein per calorie, after a rich one less.
- Protein counts in the score, but the reasons shown to people name only food ("4 of 5 fresh ingredients at home").
- **Left out:** anything someone eating does not want right now (a recipe, one ingredient, or a food group such as fish), and dishes rated down by everyone eating.
- **"Not for a while"** on a dish keeps it away from everybody, also when the person who tapped it eats out. It has a start and an end date, at most 60 days apart, and is separate from the lasting rating.
- **A dish that is already planned** comes after all others, the one farthest away first, and never twice on the same day. With few recipes that beats an empty day.
- Example: the stew is canceled after chicken and onions were bought. Chicken curry moves from second place (76.0) to first (92.7).
- The weights are my judgment.

## 8. How it is tested

| Command | What it runs on | What it covers |
|---|---|---|
| `pnpm test` | Node | The pure rules in `src/domain` and in each area |
| `pnpm test:db` | Every migration except the login hooks, in a small Postgres inside Node (PGlite), as a signed-in member, a stranger and without login. The main file runs on Postgres 17 and on 19 | Tables, functions, portions, labels, units and suggestions. |
| `pnpm test:e2e` | The real local Supabase and the app in a phone-sized browser | Every screen, live updates between two phones and who can hear them, lost signal, and every function called through the API |

CI runs all three on every pull request. It also replays the migrations on an empty database, runs the check of every table there, and compares the generated types with the committed ones.

- **First run:** one test starts with an empty database, loads the migrations, adds a member, runs the setup, plans a meal and confirms it.
- **Access:** strangers and members of another household read 0 rows and can change or add nothing in all 26 tables with household data. Without login, no table can be read and no function called.
- **An outdated screen:** a tap on a meal that the other phone replaced, moved, canceled, weighed or recorded meanwhile writes nothing. Neither does a new meal that arrives a second time after the other phone changed it. The tests compare the tables before and after.
- **Food without a known amount** never gets one on the list or in the stock.
- **One recipe, two people:** the later save is refused, and the same save sent twice is fine. A refused recipe leaves no new foods behind.
- **A weighed pot:** a slip leaves nothing behind, whether it is taken back or typed again. Undo never takes back a newer weight, neither in the pot nor in the recipe.
- **Past meals:** ingredients leave once, without a tap. Corrections and undo put the stock right. Food counted after dinner stays as counted, also when a record of the dinner changes, goes or comes back.
- **SQL and TypeScript agree** on normal meals, Small and Big, macros, carbs with fiber, whole packs and a weighed pot.
- **Two phones at the same moment,** on the real local database, 25 rounds each:
  - meals: confirm with confirm, confirm with replace
  - shopping: the same item, different items, tick with untick, tick while the days change, an item of unknown size, and both writing down the same thing
- **A lost connection:** every kind of change to the list is sent again after a lost answer and happens once. Two screens, one of them without a signal, tick the same list: 4 rounds by default, 25 with `LOST_ROUNDS=25`, all passed.
- **Do the shopping tests notice mistakes?** Without the household lock, the race tests fail. Every bug found while building the list has a test that failed on the function as it was.

**Not tested**
- A hosted Supabase project and live updates from it.
- A real phone. CI uses Safari's engine, a laptop uses Chrome.
- Both phones without a signal at once.
- Food values, yields and pack sizes in the sample data are approximate: UNVERIFIED.

## 9. Limits

1. **Cooking yield is the weakest number.** Weighing the pot once per recipe fixes it for good.
2. **Assumed meals are only as true as the plan.** If nobody records that dinner was pizza, both the Nutrition page and the stock are wrong. The page counts them as "as planned", together with the ones somebody recorded so; only `day_totals` keeps the two apart. Assumed meals still take their food from the stock (DECISIONS 45), because amounts would otherwise never go down.
3. **Today's dinner counts as "needed" until midnight,** unless somebody recorded it. A list made late in the evening can ask for a few things too many.
4. **A leftover meal takes nothing from stock.** If it is canceled after the first meal was cooked, the food in the fridge is not tracked.
5. **A cooked meal used what its recipe says now.** If the recipe is changed after the dinner was cooked, the next record of that dinner, or the end of its day, corrects the food at home to the changed recipe.
6. **Undo after shopping can miss food.** If a meal used up the last of something, more was bought, and only then the meal is undone, the old amount does not come back. The app then asks to buy a little too much.
7. **Two foods can still have the same name.** Only a rename is refused. A new food is matched with the saved ones by the screens, not by the database.
8. **My own judgment, adjust after some use:**
   - half a pack, or 250 g, for food without an amount
   - 7 and 60 days for "not seen for a while", and +-30% for rough amounts
   - 10:00, 14:00 and 20:00 as the end of a past meal, used only to decide whether a kitchen scan came before or after it

## 10. Targets for adults

- **Protein:** 1.6 g per kg is a sensible start. [US guidelines](https://www.realfood.gov/documents/DGA.pdf): 1.2 to 1.6. [ISSN](https://pmc.ncbi.nlm.nih.gov/articles/PMC5477153/), for people who train: 1.4 to 2.0. [Morton 2018](https://pmc.ncbi.nlm.nih.gov/articles/PMC5867436/): no further muscle gain above about 1.6. [EFSA](https://www.efsa.europa.eu/sites/default/files/2017_09_DRVs_summary_report.pdf): 0.83 is the reference, and twice that is safe.
- **Energy:** typed in. The app starts every adult at 2,000 kcal and 100 g protein, shown as a starting value (DECISIONS 43d). The range is 150 kcal to each side.
- Weight, height and birth date are not stored for anyone.
