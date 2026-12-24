# Lead decisions on conflicts between reports (final unless new evidence turns up)

1. Dependency updates: Dependabot (owner's hard requirement). No Renovate anywhere.
2. Production migrations: Supabase GitHub integration. No `supabase link` or `db push` job, and no secrets of any kind in GitHub Actions.
3. Node: 26.x everywhere (stack tested it). infra.md's "Node 24" is replaced.
4. Import photo deletion: no secret key and no cron job. Fridge and ingredient photos are deleted when their review is saved; discarded imports at once;
   label and recipe import photos 30 days after saving. The clean-up runs in the signed-in user's session, at most once a day, when either adult
   opens the app or starts an import, and also removes uploads that never became an import. Always through the Storage API. Kept recipe photos are never touched.
5. Storage: infra's sql/03_storage.sql (two private buckets, JPEG only, 3 MB, <uuid>/full.jpg and thumb.jpg). data-model's storage.sql is dropped.
6. Function access: revoke from public AND anon.
7. infra's sql/04_every_table.sql runs in CI and must return zero rows.
8. Energy check: one rule only, the range rule from ai-pipeline's checks.ts.
9. Multi-table writes are Postgres functions called with rpc(), running as the signed-in user.
10. StockDraft is a separate top-level AI schema, not part of the label and recipe envelope.
11. Zero data retention is on by default, so Opus 5.6 is out unless the owner chooses otherwise.
12. Private photos are shown through the signed-in route, never the next/image optimizer.
13. Environments: start with local + production. A separate preview Supabase project is an optional later step, so the outsider test of the
    signup hook must be possible on the local stack.
14. First-run setup, in this order: (a) a migration creates exactly one household with a neutral name, its time zone default and the four seeded
    stores; (b) after both adults have signed in once, infra's snippet B adds them as members; (c) the first adult to open the app gets a short setup:
    name the eaters, set targets, choose who usually eats which meal. Snippet B must fail loudly if there is no household or fewer than two
    accounts, never succeed while adding nobody. A signed-in non-member sees "This account isn't set up yet", not an empty app.
15. Carbs on screen match the US label: total carbohydrate, fiber included, because the household shops with US labels. Storage stays as data-model
    designed it (carbs without fiber, fiber separately). Shown carbs = carbs + fiber. If fiber is unknown on an EU label, show the printed carbs and
    mark it "fiber not stated". The review screen always shows the numbers exactly as printed on the pack. Calorie checks are unaffected.
16. "Short of protein" starts at 5 g below target, in the portioning code and on every screen.
17. Shopping amounts use US store units first (lb, oz, count, pack) with grams smaller. Plates and cooked portions use grams. US spelling in the UI.
18. Ingredient scan records PRESENCE first. Research for ai-pipeline found exact counts right only 15-20% of the time on mixed real images (proxy
    evidence; no published test on real fridges). So a scanned item defaults to "have it" with no amount; a count or level read from the photo is
    only a suggestion the user can accept or change with one tap, never saved as fact. have / check / missing must work without amounts.
19. Meal photo estimates are rough: mean energy error about 23-36% and protein error 31-62% for most tested models, and large portions are
    underestimated. If offered at all, show a range, label it an estimate, let the user correct the amounts, and keep it visually separate from
    measured meals in the history. Typing or leaving it unknown is always possible. ai-pipeline recommends whether it belongs in v1.
20. Recipe search must not use Google grounding: its terms ban using the links to pick pages for scraping, which is what "pick, then import" does.
21. Photo clean-up, confirmed after infra built a cron version: v1 uses point 4 (in the signed-in user's session). infra's expiry rules and its tests are
    reused; the Edge Function, Vault token and cron job are not part of v1. They stay documented as a later option if photos ever pile up.
    So the repo has no Deno code and Dependabot needs no `deno` entry.
22. End-to-end test login: infra's design (local stack only, no login code in the app, email login off everywhere). stack.md's password login is dropped.
23. Ingredient photo guidance: one item, or a few, per photo with the front or label facing the camera. A whole-shelf photo is allowed, but its items
    start as "check" unless they match a product the household already has. Code merges duplicates by matched product; the model is not asked to
    count or de-duplicate across photos. Never ask the model yes/no "is X there?" questions, because some models say yes to absent items.
    Evidence: reports/photo-accuracy-evidence.md.
24. Zero data retention: one approved exception, online recipe search. It is a separate request that carries only the typed search words, never names,
    location, eater data or items at home. Photos, imports, Ask AI and eaten-out text keep zero retention. The search field shows no personal hints.
25. Eaten elsewhere, v1: typed description only (range from USDA Survey foods), manual macros, or unknown. No meal photos in v1.
26. Branded products: barcode lookup at Open Food Facts, never by name; USDA branded data is not used. USDA generic foods for loose food.
    The Open Food Facts contact address is an owner decision; without one the lookup stays off and the app asks for a label photo.
27. One script checks pinned versions and AI model ids (stack's check-pins.mjs, reading models.ts). It checks ids and prices (as stack built it), monthly or by hand, and is
    never a required check. ai-pipeline's separate script is dropped.
28. Approved for the schema: USDA Survey foods in reference_foods with a generic/prepared marker; protein_low and protein_high on intake items;
    barcodes stored as text exactly as printed, leading zeros kept.
29. Exception to point 23: within one batch the model may join a nutrition label to its product across photos. Everything else is merged by code.
    Whole-shelf rule to start with: more than 5 items in one photo means they start as "check". Untested, adjust after the eval.
30. Household migration: infra's sql/10_household.sql. confirm_meal: stack's confirm_meal.fix.sql, or an equivalent that passes the same cases.
31. "Usual meals": one small table, per eater x weekday x slot: eats with us (default) or away, with an optional standing estimate (low/middle/high) that is
    labelled as an estimate. New planned meals start from it, and any single day can differ. It covers a school lunch without a daily tap.
32. A shopping list stores the exact chosen dates, not one unbroken range, so a day can be skipped.
33. Small / Normal / Big for a meal eaten elsewhere: calculated in code from that person's own usual meal at that time of day (x 0.7, x 1, x 1.5), shown as a
    range of +/-25%. Protein range = 10 to 20% of those calories, the low part of the reference ranges, because restaurant and school meals usually have less
    protein than the household's own. Always labelled a guess. These factors are the lead's judgement: adjust after a few weeks of use.
34. Kitchen states: an item that may not be enough for the planned days is "Check", never "Have it" with "maybe not enough".
35. Owner's instruction: people are called by name, Lukasz, Ewa and Filip, never by family role, in the app, the layout, the reports and the plan. Committed seeds and
    tests keep neutral sample names (Adult 1, Adult 2, Teen). Names are never sent to an AI model.
36. Owner's instruction after trying the layout: nutrition is ambient, like web analytics. It is collected quietly and has one page to look at when wanted; it is
    not the core of the app. This wins over every earlier point about protein on screens.
    a. No macro numbers, targets, protein circles, "low", "short", "enough" or "on target", and no sorting by protein, on Today, planning, Replace, Eating out,
       Serve, Shopping, the Kitchen list, scan review and the recipe list. The "Fix a low day" screen goes away.
    b. The planner still works for each person in the background: it picks meals that fit, sets the portions, and adds an ordinary side when needed. The side is
       shown as food ("with a glass of milk"), without a reason in numbers.
    c. One Nutrition page holds everything: per person, week and month, trends, days, meals, targets, and what is estimated or missing. One tap from Today, never
       pushed: no badge, no warning, no notification.
    d. A recipe and a food have a closed "Nutrition" section at the bottom.
    e. Collecting needs no daily chore. A planned meal that nobody changed counts as eaten as planned once its day is over, and the Nutrition page says how many
       meals were assumed. People only record differences: replaced, eaten elsewhere, ate less or more. No "did you eat this?" question. An assumed meal is not
       written as an intake record, so a later correction always wins. This replaces "a past meal nobody confirmed stays not confirmed".
    f. A meal eaten elsewhere counts as that person's normal meal, marked as an estimate, unless someone says more. Nobody is asked. This includes school lunch.
    g. Missing nutrition never blocks saving a food or recipe. It is listed quietly on the Nutrition page.
37. "Normal meal" in points 33 and 36f = that person's daily calories (the target in effect on that date) x the meal's share (25/35/40), as in plan.ts. It does
    not use past meals, so old estimates never drift and deleting a history changes no other number. An assumed meal and an estimate need a planned meal or a
    usual-meal entry for that person and day. A day with neither stays empty, also after a deletion.
38. A typed meal whose foods are not found counts as that person's normal meal, marked as an estimate; the typed words are kept as its name. If only some foods
    are found, the larger of the two counts: what was found, or the normal meal. If every food is found, what was found counts, however small:
    an apple is an apple. The comparison is only for descriptions the app did not fully understand.
39. Owner's instruction: the shopping list is always grouped by shop, then by aisle inside a shop. An item without a usual shop gets one suggested (where similar
    items were bought, otherwise the shop with the longest list), so there is no large "Any store" group. "Edit", the item and the shop move it, and the app remembers.
40. Owner's instruction: the look of round 2 is rejected ("very basic and very AI"). The structure in point 36 stays; the visual design started over
    from a study of real apps; point 44 is the result.
41. Ask AI with "High protein" on asks for 40 g per serving, the same for everyone (ai-pipeline's judgement, adjust after use). The quiet list on the Nutrition
    page shows only foods with no nutrition at all; there is no extra field for "unsure" in the first version.
42. Owner's instruction: there is one common shopping list. Either Lukasz or Ewa buys what is missing, and it is ticked off for both. No personal lists, and no
    item is assigned to a person. "checked_by" stays in the data, but on screen it is at most a small detail.
43. The six gaps in ux.md section 11, settled. They are added in the build step that needs them; the tested schema stays frozen for the plan.
    a. Short dish name: optional column, suggested at import, editable. Step "Recipes".
    b. "Ewa is here": shop and time per adult, set by a tick under that shop, ignored after two hours. Never a location. Step "Shopping".
    c. Waiting ticks are kept on the phone until sent. Step "Shopping".
    d. Starting targets for the adults: 2,000 kcal, the reference printed on US and EU labels, and 100 g protein (20% of it, our judgment). Shown as "starting value"
       until changed. Filip gets no default in the repo: Lukasz enters his at setup; until then his meals elsewhere stay unknown.
    e. "Use soon": bought but not needed first, then fresh food by how long ago it was seen. No dates are invented.
    f. Carbs and fat are hidden for a week in which fewer than four days have them.
44. **The look (owner, 22 December).** Five loud directions were rejected: "not very clean and easy to absorb, too much colors and different size of the fonts". Closest were the milk-bar board and the quiet iPhone, "although Milk-bar board is again all over the place". So: one calm layout. From the board: one line per meal and a fixed left column. From the quiet iPhone: system type, space, one soft background. Mine, awaiting the owner's yes: the exact green, three tabs, dinner in bold instead of the words breakfast, lunch and dinner.
45. **Two answers to data-model (mine, 22 December).** Past meals nobody corrected take their ingredients from the stock, also when they were only assumed; a correction puts the food back. This replaces the "Check" rule for assumed meals in point 36, because amounts would otherwise never go down. The list of foods that gave the most protein is built in step 4 with one read function; the schema stays frozen.
46. **Cooking (owner, 22 December).** "1st step should not be bigger than other steps!" and "I like better claude style of cooking recipe". So: recipe page first, then one step per screen with a title, text, timer and progress line. Things of the same kind always have the same size.
47. **Gaps in the layout, closed (mine, 22 December).** Recipes, adding a recipe, the photo review and what each person ate now have screens. "Eating out" is one choice in the list of dishes, so canceling for everyone takes two taps. "Trade places" is dropped from the first version.
48. **The first version is built with the recommended answers (mine, 22 December).** Lukasz asked for a first version before answering the list in section 9 of `PLAN.md`. Until he says otherwise:
    a. Dependabot waits 3 days before it proposes a version. Nothing merges by itself; `setup/README.md` describes how to turn that on later.
    b. Everybody signs in with Google again after 30 days.
    c. The food history stays until somebody deletes it.
    d. AI runs only where the provider keeps nothing.
    e. Without a contact address for Open Food Facts the app doesn't look up barcodes; it reads the photo of the label.
    f. The plates page has "Weighed it?", closed. Nobody has to weigh anything.
    g. School lunch counts as a normal lunch.
    h. Each adult sees which shop the other one is in, for two hours after the last tick there.
    Supabase Pro, AI credits, the Workspace accounts and the test photos stay open, because only Lukasz can settle them.
49. **A dish stays that dish (mine, 22 December).** The planner reached the protein of the adults by bending dishes: twice the sausage and a third of the pierogi. Now the whole dish follows the calories, and the main parts of a plate may be at most 1.5 times out of the recipe's proportions. Protein that is missing comes from at most one ordinary side per plate or from the other meals, or it is missing. Nothing on the screen says so. Measured with the starting recipes and made-up targets, 300 random weeks: protein within 5 g on 97.7, 99.6 and 100 % of the days (adult 1, adult 2, teen), calories always in range. The teen's weekly averages over 31 weeks: protein 24 to 26 % of the calories, fat 30 to 33 %, both inside the official ranges for ages 4 to 18; carbohydrate 43 to 47 %, at the lower end (45 %). That comes from the recipes and stays as it is.
50. **What differs from the layout (mine, 22 December).** Meals has a block "Today" below tonight's dinner: breakfast until 10:00, lunch until 14:00. A past meal nobody planned can be filled in under "Earlier meals". No interface kit is copied into the repo; the few parts are in `src/ui`.
51. **Two phones (mine, 22 December).** A write never overwrites what the phone hasn't seen: other people at the table, weights, portions set by hand, a newer record, a newer recipe. It is refused, and the page shows the new state. Phones hear about changes on a private channel of the household; a message says only which table changed.
52. **Not in the first version (mine, 22 December).** Opening a page without a signal, timers that ring on a locked phone, rating dishes, barcodes, more than one household on the same site (photos are not separated by household), and a limit for AI per day. The monthly budget in AI Gateway is the limit.
53. **After the second look (mine, 23 December).** "Nutrition, set up later" is gone from the first use: adults start with general values, and the numbers are one tap away on the Nutrition page. Nobody makes up numbers for a person added later; until theirs are typed in, they get ordinary servings. At home rounds amounts up like Shopping, so the same food reads the same in both; the screen can say up to a quarter pound more than there is, the app calculates with the exact grams. One and many are the same food: "1 lemon" is the saved "Lemons". "Canned" is left out beside "2 cans". Left as they are: a slow second tap on "How many days?" opens the meal that is now in that place and changes nothing. In "Earlier meals" it says "Filip ate something else" and, for several different stories in one meal, "Lukasz and Filip ate differently"; only the names were just as cryptic as "Filip out".
54. **After trying it (owner, 24 December).** Lukasz tried the first version. What bothered them, and what changes. They don't know the dishes: every dish says in one small line what it is made of, "all at home" or "3 to buy" beside it, and the page of a dish marks each ingredient. "No clue about macros": the page of a dish ends with what each person gets from it, calories with protein, carbs and fat; Meals and Shopping stay free of numbers (chosen by the owner). "Teen out" is cryptic: a remark says "without Filip" or "only Ewa". The demo uses real names, from a setting that is not in the repo. Shopping says which meals an item is for, so it also says what happens without it. "Whole milk" says nothing: At home always says how much. What a dish needs is decided in one place, `src/domain/needs.ts`, and a test compares it with the list in the database (mine).
55. **How the answers work (mine, 24 December).** Food that is only known to be there counts as one usual pack; the row says so, and the plan relies on half of it. Without a known pack the row asks "How much?". Amounts say one what: "1 bunch", "1 head", "2 cans"; only what people count has a bare number. Each shop on the list ends with "Something not there?": an item, the meals it is for, and "Change" beside each. Herbs and sides are "fine without it", yet they count in "2 to buy", because they are on the list. Leftovers say "Leftovers from Thursday" and need nothing. The clickable layout (`layout/index.html`) shows the first version and is not redrawn: where it differs, this file and `reports/ux.md` win.
56. **Also on a laptop (owner, 24 December).** Lukasz wants to use the app on a bigger screen too. From 960 px on, the same rows stand in columns side by side; same colors, same three text sizes. The days are a table, and there the lines are called Breakfast, Lunch and Dinner, because a table without names for its lines is a riddle; whether the phone gets these words is still open. The phone's pages did not change by one pixel. Table: `reports/ux.md`, section 2 (mine).
57. **Claude directly, nothing from OpenAI (owner, 24 December).** Lukasz has a key of their own and wants Claude Sonnet only. The Vercel AI SDK stays; the gateway, the GPT backup and the GPT model that started the web search are gone. This replaces points 11 and 24: a normal key has no zero data retention, Anthropic deletes what was sent within 30 days (content its safety check flags: up to 2 years). What follows from it (mine): an answer that does not fit the schema is asked for once more, from the same model; if the safety check stops an answer by mistake, an older Claude answers within the same request; the web search is Anthropic's, one search per request, and only links from its result are shown. The limit for spending is set in the Claude Console, not at Vercel (point 52). On this computer the key stays in 1Password: `.env.1password`, which git ignores, only says where it is, and `pnpm demo` hands it to the app alone. Online it becomes a setting at Vercel.
58. **Breakfast and Lunch on the phone, and a switch for units (owner, 24 December).** On the phone each day is now a line of its own, and Breakfast, Lunch and Dinner stand in small letters beside the dishes, on Meals and Earlier meals. That settles what point 56 left open. Household has "Recipes in": Grams, or Pounds and ounces; grams is the start. What the switch means (mine): it is one setting for the whole household, like the time zone; the other phone follows when somebody comes back to the app there. It changes what a recipe, a step while cooking, the plates and "Weighed it?" show, never what is saved. Cups and spoons stay in both. Plates stay in ounces, never pounds, because "14.5 oz" and "17 oz" can be compared. The pot takes "37", "2 lb 5 oz" and "1050 g". Where a recipe is typed in, or compared with its photo, it stands as it was written. Shopping and At home keep the sizes of the shops (point 17), Nutrition keeps grams, as on every label.
