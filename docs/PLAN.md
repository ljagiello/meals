# Meals: build plan

A private website where Lukasz and Ewa plan the next few days of meals for themselves and Filip: what's for dinner, what comes next, what to buy and what is at home.

**Nutrition works like analytics on a website.** The app collects it quietly while you plan, cook and eat, and sets each person's portion in the background. You look at it when you want to, on its own page. It never warns, scores or asks you to log anything.

This is the plan the first version is built from; it combines five reports. The code is in this repo ([README](../README.md)), and it is not online yet ([steps](setup/README.md)). The layout is one clickable page with made-up data: download the file and open it in a browser.

| What | Where |
|---|---|
| Stack, updates, CI | [`plan/reports/stack.md`](plan/reports/stack.md) |
| Login, hosting, operations | [`plan/reports/infra.md`](plan/reports/infra.md) |
| Database, portions, shopping rules | [`plan/reports/data-model.md`](plan/reports/data-model.md) |
| AI features | [`plan/reports/ai.md`](plan/reports/ai.md) |
| Clickable layout | [`plan/layout/index.html`](plan/layout/index.html) |
| Screens, wording, tap limits | [`plan/reports/ux.md`](plan/reports/ux.md) |
| Decisions where the reports disagreed | [`plan/DECISIONS.md`](plan/DECISIONS.md) |
| The code, and how to try it | [`README.md`](../README.md) |
| Putting it online | [`setup/README.md`](setup/README.md) |

Where a report and this plan differ, this plan wins, then `DECISIONS.md`.

## 1. What it does

| You want to | How it works | Taps from the home screen |
|---|---|---|
| See what's for dinner | Home shows tonight's dish and the next days | 0 |
| Cook and serve it | The recipe, then one step per screen with timers. At the end, how much goes on each plate. Those amounts already fit each person | 1 for the recipe, 2 for the plates |
| Plan the next few days | Choose 1 to 7 days from the first empty one, three meals a day | 2 |
| Replace a meal | Pick from suggestions with time and what is at home. The app only offers meals that fit everyone | 2 |
| Eat somewhere else | Cancel for everyone or for one person. The other plates stay right | 2 |
| Make a shopping list, only when needed | Choose the days. One shared list: either of you buys what is missing, and both phones update. It is grouped by shop, then by aisle, and leaves out what is at home | 2 |
| See what's in the house | Photograph food. The app lists what it found | 7 for six items in one photo |
| Add a recipe | Paste a link, search online, ask AI, photograph a page, or type it in | 5 for a link |
| Record what everyone ate | Nothing to do. A planned meal nobody changed counts as eaten. You only note who had less, more, nothing or something else | 0, or 4 for a difference |
| Look at macros and protein | The Nutrition page: per person, by week or month, with trends and single days | 1 |

Every AI result is a draft that one of you checks and saves. Assumed and estimated meals are marked on the Nutrition page, and a missing number never counts as zero.

## 2. Main decisions

| Topic | Decision | Why |
|---|---|---|
| App | Next.js 16.5.3, React 19.3.1, TypeScript 7.1.2, Tailwind 4.3.5, Node 26 | Latest versions. They pass type checks, tests and a production build together |
| Data | Supabase, with access rules in the database | A signed-in stranger still sees nothing |
| Login | Google only, limited to `jagiello.org` by Google, by two database checks and by a list of two adults | Each layer stops an outsider without the others |
| Hosting | Vercel Hobby and Supabase Pro, both in the same region, at `meals.jagiello.dev` | The app and its database sit next to each other. **The Supabase region can't be changed later** |
| AI | Vercel AI SDK 7 with Claude Sonnet 5.6, straight from Anthropic, for everything including the web search | Your choice on 24 December. See below |
| Secrets | None in the repo or in GitHub. The Google secret stays in Supabase, the Anthropic key in 1Password and, once the app is online, in Vercel's settings | Nothing to leak from a public repo |
| Updates | Dependabot for everything it supports, plus a monthly check for the rest | See section 5 |
| Filip | No login. His targets are minimums with no upper limit, and nothing about him goes to an AI model | He is growing, and this is a child's food record |

**About the AI model.** Everything goes to Claude Sonnet 5.6 with your own key, and nothing to OpenAI. The price is the same as through Vercel. What changed with that: Anthropic keeps what was sent for up to 30 days, longer only if its safety check flags something. Without your permission it isn't used to train models. The first plan had promised that nothing is kept; that worked only through Vercel's gateway. There is no second provider either: if Anthropic is down, recipes with a normal link still work, and everything else can be typed.

## 3. How each person gets the right macros

All of this happens in the background. On the screens you only see food and how much to serve.

1. A recipe has parts, such as chicken, rice and salad.
2. Each plate is the same dish, larger or smaller to fit that person's calories. The proportions of the recipe stay: pierogi stay pierogi.
3. If a plate is short of protein, the app adds one ordinary side, such as yogurt or cottage cheese, or picks richer meals for the rest of the day. You see it as food, not as a warning.
4. What is still missing then stays missing. The Nutrition page shows it to whoever looks.
5. What you ate earlier today counts. A meal eaten elsewhere, like Filip's school lunch, counts as that person's normal meal and is marked as an estimate, unless you say more.

The daily protein target is a minimum. How often it is reached with the starting recipes is in section 7.

The weakest number is how much food weighs after cooking. Weighing the pot once per recipe fixes it for good.

## 4. What AI does and doesn't do

- **AI reads and writes text.** It reads labels, recipes and fridge photos, sorts ingredient lines and drafts recipes. Code does every calculation, match and save.
- **Fridge photos show what is there, not how much.** Published tests found exact counts right only 15 to 20% of the time, so a count is a suggestion you accept with a tap.
- **Macros come from, in this order:** foods you already have, a label photo, the barcode at Open Food Facts, then USDA data for loose food. In a sample, 72 of 75 store-brand barcodes were found. Weighed meat, deli and cheese have no usable barcode.
- **Recipe links:** all 15 US and UK recipe pages tested could be read. NYT Cooking and Food Network block it, so those need pasted text or a screenshot.
- **Meals eaten elsewhere:** they count as a normal meal, marked as an estimate. If you want it closer, type "burger and fries" and get a range, or enter the numbers. There are no meal photos in the first version, because published tests missed protein by 31 to 62%.
- **Online search** sends only the words you type.

## 5. Dependabot on all dependencies

`dependabot.yml` goes into the first commit and covers all npm packages and all GitHub Actions, weekly, with nothing ignored. Version updates wait until a release is 3 days old. Security updates don't wait.

**Dependabot can't cover everything.** These are the gaps and what fills them:

| Not covered by Dependabot | What covers it |
|---|---|
| Version updates of packages that other packages bring in (security updates are covered) | A monthly refresh of the lockfile |
| Security alerts for Actions pinned to an exact commit | The weekly version update |
| pnpm, Node and AI model ids | `check-pins.mjs`, which runs monthly and reports what is behind |
| The Postgres version | An upgrade in the Supabase dashboard; look twice a year |

**Automatic merging** of small updates is recommended, but only after the browser tests are a required check. Every merge goes live.

## 6. Build order

Each step depends on the one before it. A step is done when its gate passes. **You can use the app every day after step 4.**

### Step 1: Project and automatic checks
- Exact versions, Node 26, `dependabot.yml` and the CI `check` job in the first commit.
- `vercel.json`: region `sfo1`, previews off. `next.config.ts`: `allowedDevOrigins: ['127.0.0.1']`.
- Repo settings: push protection on, approval for outside contributors, `main` protected with 0 approvals.

**Gate:** `check` passes on GitHub, and the first Dependabot run succeeds. A known bug with pnpm 12 could stop it; the fallback is in `stack.md` section 7.

### Step 2: Database, login and first use
- Migrations in this order: login gate, schema, photo storage, photo clean-up, export and deletion, and last the household, which also adds the four stores.
- Login, callback and the "This account isn't set up yet" page.
- Deleting a person: call `settle_past_meals()` first, or food that only they ate stays in the kitchen numbers for good. Deleting history before a date also ends usual meals before that date, so the deleted days stay empty (`infra.md`).
- Account setup by Lukasz: the 17 steps in [`setup/README.md`](setup/README.md).
- The layout's colors, three text sizes and one shared row, so every later screen uses them (`ux.md` section 1).
- First-use screens: names and who usually eats which meal. Targets start at 2,000 kcal and 100 g protein for Lukasz and Ewa and can wait. Filip has no default; Lukasz enters his.
- CI jobs `database` and `e2e`. They have never run, because they need Docker.

**Gate:**
- You and Ewa can sign in, and a personal Gmail can't.
- The database refuses strangers in the layer tests.
- The first Dependabot pull request is **not** deployed by Vercel. A typo in that setting gives no error.

### Step 3: Photos, foods and recipes
- **Test on both iPhones first:** several photos at once, HEIC, rotation, and that location data is gone. Everything with photos depends on this.
- Photo clean-up in the signed-in layout. Without it, old photos are silently never deleted, so it needs its own test.
- Foods and recipes typed in, then from a label photo, a recipe photo and a link, all through one review screen.
- Add an optional short name to recipes, suggested at import, for screens that show few words.
- Load USDA data. Replace the approximate sample values, cooking yields and pack sizes with checked ones.
- Still to write (`ai.md` section 17): look-ups in the food database, a list of everyday foods, a check of every number against the text printed on the label, and a program that compares what Claude reads on your own photos with what is really printed there.

**Gate:** in the model test, no wrong main label value gets through without a warning, and at least 98% of the main values are right.

### Step 4: Plan, eat, track
- Meals, plan more days, replace, eating out, what each person ate, serving and cooking. No nutrition numbers on these screens.
- Cooking: the recipe page first, then one step per screen with a timer. The screen stays on, and timers keep running when you change steps.
- Call `settle_past_meals()` when the app opens and when the date changes on an open page. It takes past meals out of the kitchen stock.
- The Nutrition page: per person, by week or month, single days, targets, and what was assumed or estimated. "Where the protein came from" needs one more read function in the database; it isn't written yet.
- Changes appear on the other phone. If a meal was changed there, the app says so instead of recording a dish you never saw.
- Check the plan's data with a schema (zod) before `save_plan` stores it, and call every database function once through `supabase-js` in a test. The two-phone test does this only for the few functions it uses; the rest were called with plain SQL.
- Every tap sends the meal as the phone showed it, so the database can refuse a tap on a meal that has changed.
- Undo puts back the whole meal and any leftovers linked to it, through `save_plan`. Calling `replace_meal` a second time would lose the leftovers (`stack.md` section 5).
- Add `two-phones.spec.ts` to CI. It makes two sessions act at the same moment, 25 times each.

**Gate:** two real phones, with one tap on each at the same time, never count food twice or record the wrong dish.

### Step 5: Kitchen
- Photograph food, check what was found, then see what is at home, what to check and what is missing.
- Still to write: the scan job that joins reading, matching and look-ups (`ai.md` section 17).

**Gate:** on your 8 test batches, at most 15% of items are missed, at most 3% are invented, and no wrong product is preselected. If it fails, limit the feature to a few items per photo.

### Step 6: Shopping
- One shared list for the days you choose, by shop and then aisle, with "Maybe at home" at the end.
- Move an item to another shop with "Edit", in three taps, through `move_item`, so the app remembers the shop.
- "Ewa is here" beside a shop's name: a tick saves the shop and the time. Ignore it after two hours. Never save a location.
- Keep ticks made without signal on the phone until they are sent.
- Checking off an item must use the database function `check_item`, with the id of the shop whose heading it stands under. A plain update would skip the stock.

**Gate:** two phones can check off items at the same time, also after a lost connection.

### Step 7: Search, Ask AI and typed meals
- Online recipe search, recipes written by AI with a protein check in code, and ranges for meals eaten elsewhere.

**Gate:** in the model test, no recipe uses a disliked ingredient, and at least 80% land within 5% of the protein you asked for.

### Step 8: Finish
- Turn on automatic merging of small updates once `e2e` is required.
- Restore a backup once into a throwaway local database, then delete both copies.
- Check the screens with VoiceOver and larger text on a real iPhone.

## 7. What has been tested

This is the state after Lukasz had tried the first version ([`DECISIONS.md`](plan/DECISIONS.md), point 54), on one Mac with a local Supabase and sample people. Everything here runs again with the commands in the [README](../README.md).

| What | Result |
|---|---|
| Built from nothing: a copy of the committed files, no database, then `pnpm install` and `pnpm demo` | Works, with food in all four shops |
| Lint, types, production build | Clean. No secret key in the files that go to the browser |
| Logic and components | 1,611 tests pass |
| Database functions and access rules, on Postgres 17 and 19 | 242 tests pass. For the changes of a meal, every rule was broken on purpose once, and the tests noticed each |
| Screens on a phone-sized Chrome and at laptop size, two phones at once, who gets in; against the production build | All 302 tests pass in one run, on a copy of the committed files. At laptop size: every page in the top line, a dish and cooking at five widths from 960 to 1,920 px, and the main steps with mouse and keyboard. The laptop version was seen only by the lead who built it, and only in Chrome |
| The phone after the laptop version was built | 16 pages of the old and the new version, compared as pictures at 390 and at 940 px: not one pixel differs. The markup below did change: words only a laptop shows are in the page too, hidden. Nine tests that read hidden words were corrected. Since then the phone has got the words Breakfast, Lunch and Dinner on purpose ([`DECISIONS.md`](plan/DECISIONS.md), point 58) |
| Attacks on access, live updates and changes of a meal, in three rounds | Nobody gets in without an invited account, and another household can read or change nothing. The mistakes found are fixed, except for the limits in the README. Four later changes of the database (Undo of "Freeze", one name for one or many, which meal takes which food, an amount for every food) passed the access tests, but nobody has attacked them |
| What a dish needs: the page of a dish, the list of recipes and the shopping list | The app and the database agree on every planned food in seven sample households, and a test compares them in twelve cases |
| One whole day through all areas, calculated again from the raw recipes: buy, cook, serve, look at the numbers | After shopping, no food of the four days is short. Two past days each took exactly their 26 foods out of the kitchen, and the calories and protein on the page match to the rounding |
| Portions, with the starter recipes and made-up targets, 300 random weeks | Calories in range on every day. Protein within 5 g on 97.7, 99.6 and 100 % of the days (adult 1, adult 2, teen) |
| Look and wording, by a reviewer who had not built it | Three rounds with 15, 14 and 1 findings. All fixed except two small things left on purpose. The screens changed after that were looked at only by the people who built them and by the lead ([`DECISIONS.md`](plan/DECISIONS.md), point 53) |

**With the real Claude, a first look on 24 December:** each kind of request once or a few times, with pictures drawn for it: a cookbook page, a Polish recipe in a handwriting font with an amount under a stain, a Polish label, a shelf. The amounts and foods were right, and the amount under the stain was asked about each time. Two small things showed up: a pinch of salt got a needless question, which is fixed, and a carton printed "12 eggs" came back as one carton without the 12, because a pack size can only be a weight or a volume. Searching, opening a result and writing a recipe worked too, in 4 to 12 seconds. The tests themselves go on using fixed sample answers. How well Claude reads your labels, your fridge and real handwriting, nobody knows yet.

**Never tested:** a hosted Supabase project, real Google accounts, Vercel, Safari, a real iPhone with its camera and its photo format, VoiceOver, and the checks on GitHub: the work is there as a branch, and the checks run only with a pull request or on `main`. The steps in [`setup/README.md`](setup/README.md) say where each of these is looked at first.

## 8. Cost

| Item | Per month |
|---|---|
| Supabase Pro (daily backups, never pauses) | $25 |
| AI, estimated | about $4, with a suggested limit of $20 |
| Vercel Hobby, Cloudflare DNS, GitHub, Google sign-in | $0 extra |
| **Total** | **about $29** |

- **AI is billed by Anthropic**, to the account the key belongs to. A monthly limit is set there, in the Claude Console; the app has none of its own. Measured: a photo of a recipe or a label about 3 cents, a fridge shelf, a found recipe or a written one 2 to 3 cents, a typed meal less than half a cent. A web search costs one cent plus the text that is read. Big photos cost a little more.
- **Cheaper:** Supabase Free costs $0 but has no backups and pauses after a quiet week. Your food history can't be recreated, so I recommend Pro.

## 9. Decisions for Lukasz

The first version uses the recommended answers ([`DECISIONS.md`](plan/DECISIONS.md), points 48 to 52). Every one of them can still be changed.

**Now**

1. Is there anything left to change in the calm layout? You called it better on 22 December. The screens of step 2 are the first ones that need it.

**Before step 1**

2. Dependabot waits 3 days before it proposes a new version. OK? *Recommended: yes.*

**Before step 2**

3. Supabase Pro for $25 a month? *Recommended: yes.*
4. Is `jagiello.org` the main domain of your Google Workspace, and does it have other accounts?
5. Sign in with Google again every 30 days? *Recommended: yes.*
6. Keep the food history until you delete it? *Recommended: yes.*

**Settled by your feedback:** nutrition stays in the background; a planned meal nobody changed counts as eaten; a meal eaten elsewhere, including school lunch, counts as a normal meal, marked as an estimate; one shared shopping list, grouped by shop.

**Before step 3**

7. Is it fine that Anthropic keeps photos and text for up to 30 days? With a normal key it does. Keeping nothing needs an agreement with Anthropic.
8. A monthly limit of $20 in the Claude Console? *Recommended: yes.*
9. Can you photograph about 16 US labels, 6 Polish labels, 4 front-and-back pairs, 12 recipes and 8 batches of fridge items?
10. An email alias for Open Food Facts? They ask for a contact address. Without one, the app asks for a label photo instead of looking up barcodes.

**Before step 4**

11. When serving, do you go food by food or fill one plate at a time?
12. Will you sometimes weigh the cooked pot? If not, "Weighed it?" goes.
13. School lunch counts as a normal lunch. Is small or big closer to the truth?

**Before step 6**

14. Is it welcome that each of you sees which shop the other is in? *Recommended: yes,* because it stops you from buying the same thing twice.

**Before step 8**

15. Merge small updates automatically once the tests are in place? *Recommended: yes.*

## 10. Rules for a public repo

- Never commit secrets, the town, an address, or photos with location data. Test photos stay in private storage.
- Real targets are typed into the app and never committed. Seeds and tests use sample people and round numbers.
- CI has no secrets and a read-only token, so a pull request from a stranger can't reach anything.
- In the app and the documents, people are called by name: Lukasz, Ewa and Filip.
