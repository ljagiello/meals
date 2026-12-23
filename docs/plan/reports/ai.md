# AI features: design report

Date 2026-12-21. Covers the first brief and updates 1 to 8. Sketches: `ai/sketches/` (TypeScript 7.1.2 strict, no errors; 38 offline tests pass, using the SDK's mock model and the real gateway client with a fake `fetch`).

**No paid model call was made.** Accuracy, speed and thinking tokens of every model are unmeasured. "Tested" means the offline tests. "Measured" means live public data on this date.

Settled by the lead in `DECISIONS.md`; points 4, 8, 10, 11, 18 to 21, 23 to 29, 33, 35 to 38 and 41 concern this report, and it follows them.

**Nutrition stays in the background (point 36).** Everything below still calculates it, but no AI screen shows calories, protein or a warning about them. The numbers are on the Nutrition page and in the closed Nutrition section of a recipe or food. The one exception is the review of a nutrition label, where the printed numbers are the thing being checked.

## 1. Decisions

| # | Decision | Why |
|---|---|---|
| D1 | **AI names and copies. Code matches, calculates and saves.** No AI step can write to the database. Only the user's Save does. | Brief rule; also the defence against hostile pages (section 9). |
| D2 | **Vercel AI Gateway with OIDC**, no provider keys. | No secret to store, provider list price, budget, fallback to another vendor. |
| D3 | Start with **`anthropic/claude-sonnet-5.6`**, `reasoning: 'medium'`; fallback **`openai/gpt-6.2-sol`**. The eval confirms or replaces both. | Same price (2/10), different vendors, both available with zero data retention (ZDR). |
| D4 | **ZDR on every photo and text call**, one switch in `models.ts`. The only exception is online search. | With ZDR, `claude-opus-5.6` cannot be used; `claude-opus-5.5` (same price) takes its place in the eval. |
| D5 | **Labels and recipes:** one call classifies, groups and extracts. **Fridge scan:** its own request, one call per batch, at most 10 photos. | Joining a label with its product only works if the model sees both. |
| D6 | **Macros of a scanned item:** known product, label in the batch, barcode at Open Food Facts, USDA generic food, else left empty and listed on the Nutrition page. | Section 4. Open Food Facts had 72 of 75 store-brand barcodes. **USDA's branded data is not used:** outdated for Trader Joe's, thin for Kirkland, some corrupt rows. |
| D7 | **Link import:** code copies title, servings, time and steps from the page's recipe data. AI only sorts the ingredient lines. | All 15 US and UK pages tested have that data. Code alone read only 36 of 50 lines fully right. |
| D8 | **Search online:** `perplexitySearch` through the Gateway, started by a very cheap model. Links come from the tool result, never from model text, and each page is opened before it is shown. | Links cannot be invented. About half a cent per search. |
| D9 | **Ask AI** writes a normal family dish. **"High protein" is an option, off by default.** Only with it on does code check protein, raise the main protein foods by up to 40%, and ask once more if that is not enough. | Nutrition is not the core of the app (DECISIONS 36). A model's own protein claim is never used. |
| D10 | **Eaten out: a typed description is enough, no meal photos in v1.** AI names foods and sizes; the numbers and the range come from USDA and go to the Nutrition page. | Photo estimates miss protein by 31 to 62% in published tests, and photos may show people. |
| D11 | The `imports` row is the source of truth: answer 202, work in `after()`, page polls every 2 s. | A locked iPhone drops the connection. |
| D12 | Model ids live in one file, checked by stack's `check-pins.mjs`. | Dependabot does not see them. |

## 2. Labels and recipe photos

**Flow.** Resize on the phone to 2,000 px JPEG, upload to the private bucket, one model call, code checks, review next to the photo, save. infra's upload contract fits as written (`<uuid>/full.jpg`, JPEG only, 3 MB, bytes passed to the model, no signed URLs).
- `accept="image/jpeg,image/png,image/webp"`, never `image/heic`: Safari converts to the first listed type (https://bugs.webkit.org/show_bug.cgi?id=292350); listing HEIC caused unwanted conversions (https://bugs.webkit.org/show_bug.cgi?id=303803).

**What the model returns.** Printed values only, unreadable = null, plus the printed text of each cell. No confidence percentage: a self-reported number cannot be checked, printed text can.

**Checks in code** (`checks.ts`). Factors 4/4/9 and fibre 2 (https://www.legislation.gov.uk/eur/2011/1169/annex/XIV); salt = sodium x 2.5 (https://www.legislation.gov.uk/eur/2011/1169/annex/I).

| Check | Rule |
|---|---|
| Energy against macros | Range from label rounding, then 5% + 5 kcal. US carbs include fibre, EU carbs do not |
| kJ against kcal | Ratio 4.05 to 4.30 plus rounding |
| Mass, upper limit, parts | Sum fits the weight; at most 9 kcal/g; sugars <= carbs, saturated <= fat |
| Printed text; two columns | Fields now exist in `drafts.ts`. The parser is tested; the two comparisons are **not written yet** |

- Measured: 5 of 100 popular Polish products were flagged; two look like real data errors. In a simulation of 3,750 one-digit misreads this rule caught 79%. So about one in five passes, and the photo stays next to the form.
- Checks warn and never block.

**Other hard cases.** "As prepared" values are never mixed with as-sold values. Polish terms come from Annex XV (https://eur-lex.europa.eu/legal-content/PL/TXT/HTML/?uri=CELEX:32011R1169).

## 3. Fridge and ingredient scan

**Flow.** The user picks "What's at home", adds up to 10 photos, and the model returns `StockDraft`. Code merges duplicates, matches products, finds macros, and only then sets the row to `ready`. Look-ups run side by side with a 3 s limit each, so they add a few seconds at most, before the review opens.

**Expected accuracy.** I found no published test on real fridges. The nearest evidence:

| Finding | Source |
|---|---|
| Product naming about 98% on good photos, 75% on poor ones | https://arxiv.org/abs/2511.08917 |
| Cluttered scenes: people 88% F1, best model 51%, GPT-6 Astra 31% | https://arxiv.org/abs/2612.12120 |
| Counting unique objects across photos that only partly overlap: 4.5 to 50% right | https://arxiv.org/abs/2610.38926 |
| "Is X visible?" for absent items: GPT-6 Astra correctly said no 24% of the time, Gemini 4 Carbon 87% (read by a subagent, not re-checked by me) | https://arxiv.org/abs/2612.12120 |
| Exact counts right 15 to 20% (read by a subagent, not re-checked by me) | https://openaccess.thecvf.com/content/CVPR2026/papers/Rong_UNICBench_UNIfied_Counting_Benchmark_for_MLLM_CVPR_2026_paper.pdf |

More sources, with a confidence for each number: `photo-accuracy-evidence.md`.

So names are usable, **amounts and duplicates are not**.
- **Presence first:** a scanned item is saved as "have it" without an amount. A count or level from the photo is a suggestion to accept with one tap.
- **Whole shelf:** a new product seen only in photos with more than 5 items starts as "check" (`startsAsCheck`, tested; the limit of 5 is a starting value).
- **Highlighted in the review:** only doubt about what an item is, never about its nutrition.
- **No yes/no questions** to the model about whether an item is there.
- **Capture hint in the app:** "A few items per photo, fronts visible." A label photo in the batch is read too, but nobody is asked for one. A whole shelf is allowed.
- **Duplicates** (`merge-items.ts`, tested): the model lists each photo on its own; code merges. Same matched product, same valid barcode, or same brand + name + size becomes one row. Two different barcodes never merge. Fridge and freezer stay separate. Counts are **never added up silently**: the suggestion is the higher count, with "Same pack, or more than one?"
- **Joining a label with its product** is the one thing the model does across photos, from the text on the packs. If it cannot tell, the label becomes its own item marked `identity`.
- **Amounts:** count, pack, or full/half/low. Never grams the model made up.
- **Matching own products is code** (alias, barcode, exact brand + name; similar names only as suggestions). The product list is not sent to the model.
- **Staples** are marked by the household, never guessed from a scan. Items not seen are left alone: a photo cannot prove that something is missing.
- **Time:** a scan may take up to 240 s, inside the route's 300 s. There is no automatic second try; the user taps "Try again".
- One call per batch costs about $0.15 for 10 photos, one call per photo about $0.28. The eval compares both on quality.

## 4. Where macros come from

| Step | Source | Result |
|---|---|---|
| 1 | Known product: alias, barcode, exact brand + name | Used |
| 2 | Label in the same batch, if the checks pass | Used |
| 3 | Barcode at Open Food Facts (OFF), 3 s limit | Used if the name agrees with the photo and no brand contradicts it |
| 4 | USDA generic food | Used only for foods on our short list of everyday foods, loose or in a pack without a readable brand. **Never for a branded pack** |
| 5 | Nothing reliable | Left empty and listed quietly on the Nutrition page. There is no "unsure" mark in v1 (DECISIONS 41), so a doubtful match is left empty rather than used silently. A label photo can be added at any time. Saving is never blocked |

Have / check / missing on the shopping list is worked out by data-model's code from saved stock. No AI step sets it.

**Store brands, measured**

| Store | Open Food Facts | USDA branded data |
|---|---|---|
| **Trader Joe's** | 22 of 24 current products found by barcode; both misses were raw chicken. 3 of 3 checked against official values matched | 73 rows, all from 2019-2020. Black beans outdated (77 against 88 kcal) |
| **365 (Whole Foods)** | Found, but can be old: kidney beans 77 kcal against 85 official | About 2,500 hits, mostly 2021 |
| **Safeway** (Signature Select, Lucerne, O Organics) | Found; no independent check | Mostly 2021-2023. **Two corrupt rows** (yogurt with 21,300 kcal per 100 g) |
| **Costco (Kirkland)** | 17 of 17 barcodes found, all with the four macros. The barcodes came from USDA's list, so everyday items missing there (yogurt) were not tested | **139 items, no yogurt** (https://fdc.nal.usda.gov/food-search?type=Branded&query=kirkland) |

- Across 34 barcodes taken from USDA's own list (Trader Joe's, 365, Safeway), OFF had 33. 25 agreed with USDA. That is not independent proof, because OFF imports USDA data.
- **Plainly:** by barcode, all four stores are well covered. The weak points are old values, and weighed meat, deli and cheese, which never have a usable barcode. Only the Trader Joe's sample was drawn independently of USDA.
- **Trap:** Kirkland cooking spray is listed with 0 kcal per 100 g, because US labels round tiny servings to zero. A label photo has the same problem.
- **Store-made codes** are saved as null (`barcodeToSave`, tested); the database refuses them.
- **By name: not used.** I could not measure it (OFF search answered 503, USDA's test quota ran out). There is also a real trap: OFF lists European Aldi products under "Trader Joe's".
- **A barcode can mislead** (`barcodes.ts`, `off-lookup.ts`). 7 of 11 Trader Joe's codes are also valid in a second format (UPC-E). So the result must match what the photo shows. On 33 real pairs the check said "sure" 30 times and wrongly refused 1; on 1,056 wrong pairs it said "sure" 10 times (0.9%). USDA names stood in for photo text, so real photos may do worse.
- **Reading digits:** the model copies them and code verifies the check digit. How often digits are legible in fridge photos is UNVERIFIED. If the eval shows it matters, add a decoder in the browser (zxing-wasm, MIT). Safari has no usable built-in one (https://developer.mozilla.org/en-US/docs/Web/API/BarcodeDetector).
- **OFF rules:** 15 product reads per minute per IP address, and a User-Agent with a contact address (https://openfoodfacts.github.io/openfoodfacts-server/api/). So at most 10 look-ups per scan; Vercel's shared addresses may hit the limit earlier (UNVERIFIED). The item then simply has no nutrition yet; it is not an error. The licence requires attribution (https://world.openfoodfacts.org/data): show "Data from Open Food Facts" with a link in the food's Nutrition section. Do not commit OFF data to the public repo. The address comes from `OPEN_FOOD_FACTS_CONTACT`; without it the look-up is off (tested).
- **USDA generic data** is public domain (https://fdc.nal.usda.gov/api-guide). Load Foundation and SR Legacy as a local table (https://fdc.nal.usda.gov/download-datasets), plus Survey foods for eating out (section 8).

## 5. Recipe from a link

1. Server fetch with `guarded-fetch`: https only, 8 s, 3 redirects, 3 MB, IP checked at connect time (https://ai-sdk.dev/docs/advanced/secure-url-fetching). Tested: loopback, metadata IP, `localhost`, `http:` and `file:` are refused.
2. **schema.org Recipe found:** code copies title, servings, time and steps (`page-recipe.ts`; worked on all 15 pages that have the data). AI turns ingredient lines into rows. Every line has a number; code highlights lines that were lost and rows that match no line.
3. **Not found:** page text goes to the recipe call.
4. **Blocked:** "This site does not let us read the page. Paste the text or add a screenshot." The link is kept.
5. **AI unavailable:** a code parser fills in what it can and highlights the rest.

Measured on 18 real recipe pages: all 15 US and UK pages have complete recipe data; the 3 pages from two Polish sites (aniagotuje.pl, kwestiasmaku.com) do not, so they take step 3. Separately, three sites refused the server with 403: cooking.nytimes.com, foodnetwork.com and traderjoes.com/home/recipes.

The code parser on 50 lines, graded by hand: 36 fully right, 6 lost a weight in brackets, 6 not read, 2 wrong. One of the two wrong cases ("14-ounce can" read as 14 pieces) is fixed since. That is good enough as a fallback, not as the main path.

"8 fritters" is read as 8 servings, so servings are always shown for review. The site's own nutrition is shown for comparison only. Source link and site name are always kept.

## 6. Search online

**Flow** (`search-recipes.ts`). Saved recipes come first (code, no cost). Then one search with 10 results. Code takes title and link from the tool result, drops video and social sites and sites known to block us, opens up to 8 pages, and lists up to 5 that work, those with recipe data first. A tap runs section 5.

| Option | Price | Problem |
|---|---|---|
| **Gateway `perplexitySearch`** (recommended) | $5 per 1,000 (https://vercel.com/docs/ai-gateway/web-search) | Goes through a model call. May keep and use the search words (https://www.perplexity.ai/hub/legal/perplexity-api-terms-of-service-search) |
| Gateway `parallelSearch` | $5 per 1,000; fast mode free until 2027-01-31 (same page) | Good second choice, one-line change |
| Gateway `exaSearch` | $7 per 1,000 (same page) | Dearer; broad ban on copying results (https://exa.ai/assets/Exa_Labs_Terms_of_Service.pdf) |
| Claude's own web search | $10 per 1,000 plus result tokens (https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool) | Ties search to one vendor |
| Google grounding | $14 per 1,000 (https://ai.google.dev/gemini-api/docs/google-search) | **Ruled out:** its terms forbid using the links to pick pages to fetch, which is what we do (https://ai.google.dev/gemini-api/terms) |
| Brave API | Not compared | No storing of results on the standard terms (https://api-dashboard.search.brave.com/terms-of-service) |
| Spoonacular | Free tier, then $29/month (https://spoonacular.com/food-api/pricing) | Cache at most 1 hour, delete everything when you leave (https://spoonacular.com/food-api/terms). **Cannot be saved as our recipe** |
| Edamam | From $9/month (https://developer.edamam.com/edamam-recipe-api) | No cooking steps for web recipes; no permanent copies (https://www.edamam.com/terms/api/) |

- Prices and terms of Google, Exa and the Perplexity search addendum were read by a subagent. Which vendor terms apply through the Gateway is UNVERIFIED.
- We store no search results, only the link the user picked and a draft made from the publisher's page.
- The search model is `openai/gpt-6-luna` (0.10/0.50) with `toolChoice: 'required'`. Claude 5.6 rejects forced tool use, so it cannot take this role as written. A live search through the SDK is UNVERIFIED.
- **ZDR:** a Gateway search tool without a ZDR commitment makes a ZDR request fail (https://vercel.com/docs/ai-gateway/security-and-compliance/zdr). So search is its own request without the ZDR flag, and carries only the typed search words. No location, not even the country.
- Result quality was not compared: that needs paid calls. Add 10 searches to the eval.

## 7. Ask AI for a recipe

- **Sent:** the wish, servings, minutes, disliked ingredients, names of items at home. With "High protein" on, also one number per serving. **Not sent:** who dislikes what, names, ages, weights, targets per person.
- The prompt asks for ingredients that stores such as Whole Foods, Safeway, Trader Joe's and Costco normally sell, and forbids claims about stock or price. No location is sent.
- Output is the same `RecipeDraft`. It is labelled "Written by AI", has no source, and the schema refuses one.
- **Default** (`generate-recipe.ts`, tested): one call, nothing about protein in the request, no check. The household's needs are met by portions and sides in the background.
- **"High protein" on** (tested): code matches ingredients and computes. Within 5% of the number = fine. Short = raise the main protein foods by up to 40%. Still short = one more try, telling the model the computed value.
- The number is **40 g per serving, the same for everyone**, so nobody's target leaves the app (DECISIONS 41). It is my judgement, not from a source; adjust it after use.
- **The review shows ingredients and steps.** A raised amount is written into the draft and shown like any other amount ("620 g chicken breast"). Protein, and what was raised, appear only in the recipe's closed Nutrition section.
- **Missing nutrition** never blocks saving and is no question in the review. "Protein not calculated yet" appears only in the Nutrition section, and the ingredient is listed on the Nutrition page. How often that happens depends on the short list of everyday foods. UNVERIFIED.
- Steps do not repeat amounts, because code may change them.

## 8. Eaten out

**Recommendation: typed description in v1, meal photo later or never.**

| Evidence | Source |
|---|---|
| 52 weighed plates: weight error 36-37% and energy error 36% for the better models; larger portions are underestimated more | https://pmc.ncbi.nlm.nih.gov/articles/PMC12513282/ |
| Same test, protein error 61-62%. Other test: energy 23-34%, protein 31-40% (both read by a subagent) | same; https://arxiv.org/abs/2507.07048 |
| Large portions: 798 g real, 530 g estimated | https://pmc.ncbi.nlm.nih.gov/articles/PMC11858203/ |
| Typed amounts cut the energy error from 31% to 14% (UNVERIFIED) | https://pmc.ncbi.nlm.nih.gov/articles/PMC12655113/ |

These are mostly older models. Protein is the least certain number in all of them.

**Flow** (`parse-meal.ts`, `estimate-meal.ts`, tested with a made-up food table). "Burger and fries" becomes foods, count and size if stated. **The user sees that list first** and can change a food, count or size, or remove a line. No numbers on this screen. Then Save. Code looks the foods up in USDA Survey foods, which have prepared dishes with sizes: fast-food cheeseburgers come small, medium and large (https://fdc.nal.usda.gov/food-search?type=Survey%20(FNDDS)&query=cheeseburger%20fast%20food). Size not stated = the range runs from small to large.
- **On the Nutrition page:** "About 880 kcal (530-1,190), 32 g protein (18-43). Estimate." (test numbers).
- **What counts** (data-model's `guessFromDescription()` in `plan.ts`, tested with my output; DECISIONS 38). All foods found: what was found, also when it is a small meal. Some found: the larger of the two by middle calories, what was found or the person's normal meal. None found: the normal meal; without a target for that person the meal stays unknown. Always marked as an estimate, with the typed words as its name. Never zero.
- If the table has no sizes, the range is +/-35%. That is a placeholder, not a measured value.
- **Typing is optional.** Without any input, code counts that person's normal meal, marked as an estimate. Small / Normal / Big is the quick middle way (DECISIONS 33, 36f, 37).
- **Depends on** the USDA Survey foods. The table has a place for them (`kind = 'prepared'`, sizes in `measures`), but the import is not written. Sizes were checked for one food only. How often a typed food finds the right table entry is UNVERIFIED.
- This differs from the update's "items and grams": sizes from a table are easier to check than grams from a model.

## 9. What each step may do

| Step | Reads | Tools | Can write? |
|---|---|---|---|
| Label, recipe photo, pasted text, fridge scan | Photos, text | none | no |
| Search | The user's search words | web search only | no |
| Fetch a page | The chosen link | plain code, no model | no |
| Sort ingredient lines | Page text | none | no |
| Ask AI | The wish and item names | none | no |
| Eaten out | The typed text | none | no |
| Save | The reviewed form | plain code | **yes, after a tap** |

A hostile page can at worst spoil one draft. No model that reads a page has a tool, a secret, eater data or a way to write. Page text is sent as JSON data (https://platform.claude.com/docs/en/test-and-evaluate/strengthen-guardrails/mitigate-jailbreaks) and shown as plain text, never as HTML. Tested: a planted instruction in a search result changes nothing in the list.

## 10. AI SDK 7 and Gateway facts

**Current way:** `generateText` / `streamText` with `output: Output.object({ schema })` (https://ai-sdk.dev/docs/ai-sdk-core/generating-structured-data).

```ts
const result = await generateText({
  model: MODELS.extract,
  instructions: task.instructions,
  messages: [{ role: 'user', content }],           // text part "Photo 1:", then { type: 'file', mediaType: 'image/jpeg', data: bytes }
  output: Output.object({ schema: task.schema }),
  reasoning: 'medium', maxOutputTokens: task.maxOutputTokens, maxRetries: 1, timeout: { totalMs: 120_000 },
  providerOptions: { gateway: { ...PRIVACY, models: [MODELS.fallback] } satisfies GatewayProviderOptions },
});
```

- **v6** (https://ai-sdk.dev/docs/migration-guides/migration-guide-6-0): `generateObject` and `streamObject` are deprecated. OpenAI strict schemas are on, so use `.nullable()`, never `.optional()`.
- **v7** (https://ai-sdk.dev/docs/migration-guides/migration-guide-7-0): needs Node 22+. `system` is now `instructions`; `image` parts are now `file`; one `reasoning` setting; metadata moved to `finalStep`. `useObject` replaces `experimental_useObject`.
- **Telemetry:** do not register it. The `imports` row stores model, tokens and error code.
- **Schema limits:** Anthropic 5.5 and earlier allow 16 nullable fields (https://platform.claude.com/docs/en/build-with-claude/structured-outputs/schema-rules). Ours: label/recipe **16, exactly at the limit**; fridge scan 8; recipe 7; ingredient lines 3; eaten out 0. OpenAI needs an object at the root and every key required (https://developers.openai.com/api/docs/guides/structured-outputs.md). Real acceptance by each vendor is UNVERIFIED until the eval.
- **Claude 5.6 can stop with `schema_enforcement_failed`**, billed and unusable, and may send only pings for 30 s (https://platform.claude.com/docs/en/build-with-claude/structured-outputs/later-models). So: one retry with the fallback model, and a total time limit only. The retry is written for labels and recipe photos (`route.ts`); the other calls (`ai-task.ts`) still need it.
- **Errors vanish in a text stream:** the browser gets HTTP 200 with an empty body (tested). A live preview is therefore optional and never the source of truth.
- **Errors** (`errors.ts`; HTTP rows tested through the real gateway client). Map by `statusCode`, not by class:

| SDK error | Row code | SDK retries? |
|---|---|---|
| 402 (budget) | `budget_reached` | no |
| 429, arrives inside `RetryError` | `rate_limited` | once |
| 500, 503 | `provider_down` | once |
| 408, 504, or our own time limit | `timeout` | once; no for our own limit |
| 400, 401, 403, 404 | `config` | no |
| `NoObjectGeneratedError`, `NoOutputGeneratedError` | `bad_output`; `too_long` if the finish reason is `length`; `refused` if `content-filter` | no |

- **Sign-in during `after()`:** the token is refreshed before the 202 with infra's `tokenForJob()`, because `after()` cannot write cookies. `route.ts` does this.
- `after()` is best effort (https://nextjs.org/docs/app/api-reference/functions/after). A row `running` for more than 6 minutes counts as failed and can be claimed again.
- **Gateway:** OIDC (https://vercel.com/docs/ai-gateway/authentication-and-byok/oidc); no price markup (https://vercel.com/docs/ai-gateway/pricing); budget with alerts, then HTTP 402 (https://vercel.com/docs/ai-gateway/observability-and-spend/budgets); ZDR needs Pro or purchased credits (https://vercel.com/docs/ai-gateway/security-and-compliance/zdr).
- **ZDR per model** (https://ai-gateway.vercel.sh/v1/models/endpoints?has_zdr=true): Opus 5.6 none; Sonnet 5.6, Opus 5.5 and both GPT candidates yes; both Gemini candidates through Vertex only.
- **Model ids:** `models.ts` holds all ids. Stack's `scripts/check-pins.mjs` compares ids and prices with the public catalogue, monthly or by hand, and is never a required check. All three ids and prices were right today. A new model goes in only after an eval run. Also outside Dependabot: the USDA tables and the prompt version.

## 11. Cost

Assumptions, not measurements: 2 photos per label or recipe; 3,888 tokens per photo for Claude (https://platform.claude.com/docs/en/build-with-claude/vision), 3,554 for OpenAI (https://developers.openai.com/api/docs/guides/images-vision.md; multiplier for these models UNVERIFIED), 1,120 for Gemini (https://ai.google.dev/gemini-api/docs/media-resolution); 600 to 4,000 thinking tokens per call.

| Action (Sonnet 5.6) | Cost | Assumed per month |
|---|---|---|
| Label | $0.045 | 25 |
| Recipe photo | $0.065 | 8 |
| Fridge scan, 4 photos / 10 photos | $0.07 / $0.15 | 4 / 4 |
| Online search | $0.005 | 20 |
| Link with recipe data / without | $0.036 / $0.066 | 10 / 2 |
| Ask AI (double if "High protein" needs a second try) | $0.054 | 8 |
| Eaten out, typed | $0.007 | 20 |

| Model for everything except search | Month | One eval run |
|---|---|---|
| **claude-sonnet-5.6** | **$3.72** | $3.59 |
| **gpt-6.2-sol** | **$3.64** | $3.51 |
| claude-opus-5.5 | $7.34 | $7.18 |
| gpt-6.3-astra | $14.24 | $14.03 |
| gemini-4-neon | $4.52 | $4.35 |
| gemini-4-hydrogen | $2.31 | $2.18 |

All six models in one eval: **about $35**. Suggested Gateway budget: $20 a month.

## 12. Eval, US first

| Set | Cases |
|---|---|
| US labels, at least 3 each from 365, Safeway brands, Trader Joe's, Kirkland | 16 |
| Front + back pairs, US | 4 |
| EU/Polish labels | 6 |
| Recipes: two-page, handwritten, screenshot | 12 |
| Fridge batches: 4 laid out, 4 shelves as they are; some with labels, one with two shots of the same item | 8 |
| Recipe links; Ask AI wishes; typed meals; searches | 6; 10; 10; 10 |

**Ground truth:** one folder per case with the resized photos and an `expected.json` in the same shape as the draft. One model drafts it, the owner corrects it against the pack. Unreadable values must be null. For a fridge batch, the owner writes the item list while standing at the fridge.

Include a curved can, glare, blur, a cut-off label, "as prepared", and one planted instruction.

| Metric | Pass |
|---|---|
| **Silent wrong** main value on a label (not flagged by model or code) | 0 |
| Six main label fields right | >= 98% |
| Recipe lines found / amount and unit right | >= 98% / >= 95% |
| Fridge: items missed / invented / matched to the wrong product | <= 15% / <= 3% / 0 preselected |
| **Fridge: items with correct macros and no edits** | Report; first goal 60%, higher once products are known |
| Ask AI: disliked ingredient used / with "High protein" on, protein within 5% after code | 0 / >= 80% |
| Typed meal: foods right, nothing added | >= 95% |
| Median / 95th percentile time | <= 20 s / <= 60 s; fridge <= 45 s / <= 120 s |

The fridge limits are my starting proposals, not from a source. 26 label cases x 6 fields = 156 values: zero errors still allows a true rate of about 1.9%, so review stays mandatory. **Pick the cheapest model that passes.** The repo is public, so keep eval photos in private storage, stripped of EXIF, with no people, mail or addresses in view.

## 13. Failure and privacy

| Code | What the user sees | Button |
|---|---|---|
| Photo not readable | "This photo is too blurry to read." | Take another photo / Type it in |
| `timeout`, `provider_down` | "Reading took too long. Your photos are saved." | Try again |
| `rate_limited` | "Too many requests. Try again in a minute." | Try again |
| `budget_reached` | "The monthly AI budget is used up." | Type it in |
| `bad_output`, `refused`, `too_long` | "This could not be read automatically." | Try again / Type it in |
| `config`, `unknown` | "Something is wrong on our side." | Type it in |
| Search finds nothing | "No recipe page could be opened." | Change words / Paste a link |

- **Search and eaten out** need no `imports` row: the page waits for the answer and keeps it until Save. Their tokens appear only in the Gateway's own log.
- **Never added by the app:** eater names, ages, weights, targets, who ate what, reactions, plans, user id, email, location, photo metadata, the household's product list. One exception: Ask AI sends the names of foods at home. The wish, search words and typed meal are free text, so the user could still type a name. The field hint says "Food only".
- **Filip:** nothing about Filip is sent, not even the name. A typed meal is sent as food words without saying whose meal it was.
- **If meal photos are ever added:** food only, crop step before upload, ZDR required, deleted as soon as the estimate is saved. Fridge photos get the same hint: "No people, letters or medicine in the picture."
- **Deletion:** no server job. The app deletes as the signed-in adult, with infra's `removeDuePhotos()` after a discard or a saved fridge review, and `dailyPhotoCleanup()` at most once a day. Label and recipe photos go 30 days after saving, at the next clean-up, so later if nobody opens the app.

## 14. Later, not v1

- **Draft the next few days:** the model picks recipe ids from a list sent without eater data; code computes portions and protein. Not a full week.
- **Protein-raising swaps** as a feature: dropped. The planner handles protein in the background (DECISIONS 36).
- **Meal photos,** only if typed descriptions prove too much work.

## 15. Alignment

- **data-model adopted** all earlier requests, plus `nutrition_source = 'database'` and `nutrition_ref`. The sketches use the current `drafts.ts`.
- **Saving a review:** build a `SaveImportInput`, check it with Zod, then `rpc('save_import', { p_import_id, p: importJson(input) })`. It is one transaction, and a second tap saves nothing. Always use `importJson()`: Postgres silently ignores a misspelled key.
- **From AI drafts to saved shapes:** ids are made on the phone; `portionG` comes from the label's serving in grams; better macros for an existing product go into `nutrition`, where a weaker source is ignored.
- **Before a link import,** `find_recipe_by_url(url)` says whether the recipe is already saved, so no AI call is paid twice.
- **Now in the schema:** generic/prepared foods, the protein range on eaten items, barcodes as printed, and the reworded scan descriptions. All my requests are done.
- **ux-layout:** two entry points confirmed ("Scan the kitchen", "Label or recipe"). Needs: "same pack?" question, search list, "Written by AI", and OFF attribution in the food's Nutrition section.
- **infra:** new outbound calls to Open Food Facts and recipe sites; `OPEN_FOOD_FACTS_CONTACT`, optional.

## 16. Where this differs from the briefs

1. Branded items are looked up **by barcode only**, not by name (section 4).
2. Eaten out: **text only**, and sizes instead of grams (section 8).
3. AI does more than fill gaps on recipe pages: it sorts all ingredient lines (section 5).
4. "Sold in these stores" is used for Ask AI, not for search, where it adds nothing. Search sends no location.
5. Node 22+ is needed, not 20.9. Opus 5.6 cannot run with ZDR.

## 17. Designed, not written yet

- The scan job that joins the parts: merge, look-ups side by side, `StockReviewItem` rows, limit of 10 barcode look-ups.
- The import of USDA foods into `reference_foods`: Foundation, SR Legacy and Survey foods with small / medium / large. Fiber must be subtracted from USDA carbohydrate.
- The database look-ups `known`, `similar` and `generic`, and the short list of everyday foods.
- The printed-text and two-column label checks.
- Copying the recipe site's own nutrition for the comparison.
- The second try with the fallback model for calls other than labels and recipe photos.
- The "High protein" switch on the Ask AI screen, and what was raised in the Nutrition section.
- The eval runner.

## 18. Open questions and risks

- **Owner:** Buy Gateway credits and set a $20 budget? Approve about $35 for one eval run? Which contact address may go into the Open Food Facts User-Agent? Can they photograph about 16 US and 6 Polish labels and 8 fridge batches?
- Biggest unknown: how well any model reads a real, full fridge. If the eval is poor, limit the feature to a few items per photo.
- Not run anywhere: `route.ts`, `route-stream.ts` and `review-preview.tsx` are only type-checked.
- `pg_trgm` for similar names on Supabase: docs page not confirmed.
