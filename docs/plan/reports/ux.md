# UX: what every screen does

This follows the calm layout (DECISIONS 44 and 46) and DECISIONS 36 to 42, which win if they differ. **(mine)** marks my own assumption.

**Drawn in the clickable layout:** Meals, planning 1 to 7 days, changing a meal, eating out, earlier meals and what each person ate, recipes, adding a recipe, cooking, plates, shopping, food at home, the photo review and Nutrition. **Not drawn yet, only described here:** signing in and first run, Household, choosing the days of a shopping list, the label review, one food's page and "Use soon", undo, "Not for a while", months and single days in Nutrition, and everything in section 8. They use the same row, sizes and colors.

## 1. Principles

1. **The app is about four things:** what we eat tonight, what comes next, what to buy, what is at home. Someone who never opens Nutrition should not notice any counting.
2. **Calm first.** One background, one ink color, one green for what you can tap, and three text sizes. Every screen hangs on one line: on its left when or how much, on its right what. Only tonight's dinner has "Cook".
3. **Only differences are recorded.** A planned meal counts as eaten once its day is over. Nothing asks about yesterday.
4. **Changes apply at once and offer Undo.** "Are you sure?" appears only when a draft would be lost.
5. **One shared list,** by shop, then by aisle. Nothing is assigned to a person.
6. **Doubt changes the name, not the decoration.** An unsure photo result says "cheese", not "cheddar, 60%".
7. **AI and imports make drafts.** Only Save stores them.
8. **Cut words, not facts.** Don't explain buttons, justify suggestions or repeat a status per person. But never leave a question open: how much, what for, who, what is in it (owner).

**Word rule.** "Protein", "kcal", "carbs", "target", "short" and "enough" appear only on the Nutrition page, in a label review, at the end of the page of a dish and in an opened Nutrition section. The exception is "High protein", a recipe filter and an Ask AI switch, both off by default. A test should search all other screens.

## 2. Places

Three tabs: Meals, Shopping, At home. Tonight and the next days share the Meals page. Earlier meals, Recipes, Nutrition and Household open from its end (mine).

| Place | Is for | Shows | Leaves out |
|---|---|---|---|
| **Meals** | Knowing what's for dinner, then seeing and changing the next days | Tonight's dish, what it is made of, minutes, how much to buy, who is out, Cook. Then every day with Breakfast, Lunch and Dinner beside the dish names, dinner in bold. The first empty day is one short row, "Plan more days". At the end: Earlier meals, Recipes, Nutrition | Badges, verdicts, "did you eat this?", month grid |
| **Change a meal** | Swapping a meal nobody wants, or saying who is out | Today's choice and four others, each with what it is made of and what has to be bought, "Eating out" for everyone, a search field, then the three names | Reasons, full ingredient lists, questions about what they will eat |
| **Something was different** | Correcting a meal, today or earlier | Per person: ate less, ate more, ate nothing, something else | Nutrition numbers |
| **Cook** | Working in the kitchen | One step per screen: a short title, the text with its amounts, a timer | Everything else |
| **Plates** | Serving three different amounts | One small table: foods down, people across, grams or ounces in each cell, plus the side | Totals, people who are away |
| **Recipes** | Browsing what the household cooks | Planned soon first, then liked and not had lately. Dish, minutes, what it is made of, "all at home" or "3 to buy" | Placeholders for missing photos |
| **Recipe** | Deciding and cooking | Ingredients, each "at home" or "to buy", steps, source. Then what each person gets from it: calories, protein, carbs, fat. Tonight's dish has Start cooking and Serve, any other has Plan it. Last, a closed Nutrition section | "Not for a while" and "Remove from Recipes", which stand at the end of Edit |
| **Add a recipe** | Getting a recipe in | One field for a link, a dish or a wish, with the camera beside it | Five separate choices |
| **Shopping** | Buying what is missing | Section 4 | Prices, claims about a shop's stock |
| **At home** | Knowing what there is | "Use soon", then fridge, freezer, cupboard. Always how much: "½ gal", "2 cans", "12"; "low" only after somebody said "Almost none". "How much?" and "Still there?" only where true | Expiry countdowns |
| **Food** | One food | Amount if known, last seen, usual shop, "Always keep". Last, a closed Nutrition section with its source | |
| **Household** | Rare changes | Names, who is usually out, shops in order, "Recipes in" (grams, or pounds and ounces), time zone, sign out | Targets |

**On a laptop** (a window of 960 px or more) the same rows stand in columns side by side. Nothing is only there, and the phone's pages do not change because of it.

| Place | On a laptop |
|---|---|
| All that only show something | One line at the top: Meals, Shopping, At home, Recipes, Nutrition, Earlier meals, Household. Not while cooking, and not where something may still be unsaved: those pages have their own way out |
| **Meals** | Tonight on top. Below it a table: days are columns, Breakfast, Lunch and Dinner are lines. Each dish says what it is made of, how much to buy and who is out. Today has all three meals; what is over opens "what each of you ate" |
| **Recipe** | What goes in on the left, the steps and what each person gets on the right. The main button stands below the title |
| **Cook** | The amounts stay beside the step |
| **Shopping, At home, Earlier meals, Household** | One group is one column: a shop, a place, a day. Beside a bought item, "Ewa" or "not sent" stands below the check |
| **At home**, a long cupboard | Takes two columns when only the fridge and the freezer stand beside it. There a row can change its column when food is added or used up; nothing is ticked there |
| **Recipes** | Two or three columns, read from left to right |
| **Photograph food** | "Choose photos", all at once, instead of the camera |
| Sheets | A panel from the right, so that the plan or the list stays in sight. A message with Undo stands at the bottom left, beside it |
| Forms | One narrow column on the left, without the line at the top. From a dish to "Edit" the title stays in its place |

## 3. Meals

**Tonight**
- Below the dish one small line with its main foods, then "45 minutes, 9 to buy". Who is out has a line of its own: "without Filip". The days below say nothing about food (mine).
- Dinner stays on top until midnight, because nothing tells the app it was eaten (mine).
- If everyone eats out, the title says only that (mine).
- If nothing is planned: "Nothing planned", "Choose a dish", "Plan more days". With no day planned at all it is "Plan some days".

**Plan more days**
- A list from "1 day" to "7 days", each with its last date. One tap fills them with three meals a day that fit everyone. Any meal can then be changed.

**Replace**
- Per option: minutes on the left, a short dish name, "all at home" or "3 to buy" on the right, and below the name one small line with its main foods: "Ground beef, corn tortillas, avocados". "See the recipe" below the title of the sheet leads to the recipe of the chosen dish. For a meal that is over the sheet says nothing about buying.
- A tap swaps the dish in place, and no row moves. The message offers "Undo". The row of the old dish now says "Not for a while" where its circle was: that hides the dish for 30 days (mine). A tap on its name takes it back.
- Portions, sides and an open shopping list follow by themselves.
- **Rows stay where they are while a sheet is open**, so that a second tap in the same place changes nothing else. "Plan it" offers the next day when it is opened again, "all at home" and "3 to buy" are what was true when the sheet opened, and before the first dish the room of "Who eats at home?" stays empty.

**Trade places.** Not in the first version; choosing the two dishes again does the same (mine).

**Eating out**
- **One person:** the dish stays and says "without Lukasz". The other plates don't change; less is cooked.
- **Everyone:** the row stays and says "Eating out" and never looks forgotten. Choosing a dish brings the meal back.
- **A remark about a meal reads as part of the dish:** "Beef tacos, without Filip"; if only one person is at home, "only Ewa". "Filip out" was cryptic (owner). For the whole meal, in messages and about the past it is a sentence: "Eating out", "Filip eats out on Thursday", "Ate out". If nobody is out though somebody usually is: "Filip at home", or "everyone at home".
- Somebody ate less: "Filip ate less". Somebody ate another dish: "Filip ate something else"; the sheet says what it was. Different stories in one meal, being out included: "Lukasz and Filip ate differently".
- Breakfast and lunch of today move from Meals to Earlier meals at 10:00 and 14:00, or are there as soon as they are eaten. Today is called "Today" on both.
- The name of a dish on Meals and Earlier meals is never cut. Beside a long remark it goes on in a second line.
- An absence that repeats, such as school lunch, is set once in Household under "Usually out", with a usual size (small, normal, big). Days show only exceptions (mine).

**Something was different**
- Opens from the plates, from Earlier meals, or from a day in Nutrition. Any past day can be changed.
- "See the recipe", then three names, each "as planned" until someone says less, more, nothing or something else.
- "Something else" takes a dish from Recipes, a small, normal or big meal, or typed words. "Done" saves what is typed, like the return key. Escape or a tap beside the sheet does not.
- Typed words become foods with count and size, to change or remove before Save. Unknown words stay as typed.
- If everyone ate another dish, that is Replace, also for past days.

**Cook and Plates**
- It works like Claude's own recipe view (owner). "Cook" opens the recipe: ingredients, then all steps in one text size. "Start cooking" then shows one step per screen with a thin progress line, Back and Next.
- Every step looks the same; none is bigger than another (owner). Several timers can run. Timers of other steps stay visible above the buttons, each with its name; a tap opens that step.
- The screen stays on while cooking (mine). The first timer says once: "Rings only while the app is on the screen".
- Plates is the last step, and "Serve" on the recipe page goes there directly. Amounts are rounded to 5 g or whole pieces.
- "Weighed it?" is optional. The cooked weight of one part changes everyone's share in proportion. It starts at the left edge, like the table above it. Large weights have a comma: "1,910 g". With "Pounds and ounces" it shows ounces; "37", "2 lb 5 oz" and "1050 g" are all understood.
- "40 g left over" shows only after someone changed a portion by hand or canceled after cooking.

## 4. Shopping

**Making the list**
- A list exists only when someone asks. All planned days are preselected.
- Food that may still be at home stands last, under "Maybe at home". "Buy" moves it onto the list.

**One page, all shops**
- Each shop's name is a heading, with its items below in the order of the aisles. There is no page per shop.
- The amount comes before the name, in store units ("1.25 lb ground beef"). Cans are not called canned again: "2 cans crushed tomatoes". What is sold as one thing says what: "1 bunch cilantro", "1 head garlic", "2 bunches of cilantro". Readable at arm's length.
- Every item has a shop, suggested if need be. A suggestion looks like any other item.

**Adding an item.** No message, and the page stands still while more is typed. When the field is left, the last item comes into view, once. "Edit" takes it away again.

**What it is for (owner).** Below each item one small line with the meals that miss it if nobody buys it: "Beef tacos tonight, Chili Sat", from three on "Beef tacos tonight, Chili Sat and 2 more". If all of them can do without it: "Beef tacos tonight, fine without it". What is always kept says "Nearly used up", under "Maybe at home" "Always kept". A handwritten item has no such line. It is there from the start, also without a signal, and does not change with a tick.

**Something is not there (owner).** Every shop ends with "Something not there?" (mine). It lists what is still to buy in that shop. A tap on an item opens its sheet: "What it is for" with a row per meal, "Tonight", "Beef tacos", "Change", and "fine without it" where that is true; then the shops; then "I already have this". "Change" opens the same sheet as on Meals. With another dish the item leaves the list, unless another meal needs it.

**Moving an item.** "Edit" turns the checks into "Move". Tap an item, then the shop, in the same sheet. The app remembers it.

**Ticking**
- Tapping anywhere else on the row ticks it. A ticked row keeps its place and size, because two phones tick at once.
- One food is one entry. A tick clears it on both phones.
- A tick under a shop's heading means it was bought there, and the app remembers that shop for next time (`check_item` gets the shop's id). "Move" corrects it (mine).

**Two people, two shops.** The first tick under a shop's heading means "I'm here". The other phone shows "Ewa" beside that heading, always on the same line (mine).

**No signal**
- A tick shows at once, marked as not sent. One line at the top says "No signal. 2 ticks waiting." It moves no row, and no message covers it.
- Ticks are sent when the signal returns. Until then the other phone still says "buy".
- A refused tick reopens the row and says so.

**Other cases**

| Case | What happens |
|---|---|
| The plan now needs more | A ticked row reopens: "1 lb more" |
| The meal was canceled after buying | The food moves to "Bought, not needed now". "Use it" shows recipes with it |
| A pack is much bigger than needed | After the tick: "Bread: freeze the rest?" Then "Bread: in the freezer", with Undo |
| It is at home after all | "I already have this", on every open row |
| A handwritten item was not bought | It moves to the next list |

## 5. Adding things

**Food at home, by photo**
1. Up to 10 photos in a row. Hint: "A few items per photo, fronts visible. No people, letters or medicine in the picture."
2. Photos upload as they are taken. Reading starts only with "Read 6 photos". It may take up to 4 minutes; people can leave the page.
3. The review keeps their own photo in view. Order: unsure, new, already known.

- A food is saved as "there": one usual pack, a guess. "10 left?" and "2 cans left?" count only when tapped.
- **Unsure** means doubt about what it is. Choices: a similar food the household already has, or "Change the name". Unanswered, it is not saved (mine).
- **Seen twice:** "Same pack, or more than one?" No answer is needed.
- A new food seen only on a crowded shelf (more than 5 items in one photo) starts as "Still there?".
- Food that is not in the photos stays as it was. Missing nutrition is not mentioned.

**How much there is (owner)**
- "Whole milk" says nothing, so every row says how much, in the words of Shopping: "½ gal", "1.5 lb", "2 cans" beside "Black beans", "1 loaf". Only things that are counted one by one have a bare number: "12" and "Eggs", "3" and "Lemons". Of the others it says one what: "1 bunch" and "Cilantro", "1 head" and "Garlic". "2 bunches" is too long for the column and reads as in a recipe, "2" and "bunches of cilantro".
- Whoever says "it is there" without an amount means one usual pack. That is a guess: planning and shopping rely on half of it. If nobody knows a pack either, the row asks "How much?" on the right.
- Meals take from it. What is left never goes below zero, and if they needed more than there can be, the row says "low" and, from the day after somebody last saw it, asks "Still there?".
- A tap on a row asks with real amounts, at most five, made from the pack or the piece: milk "1 gal, ½ gal, ¼ gal, Almost none, Gone", eggs "24, 12, 6, 2, Gone", meat in pounds. Today's amount is among them and checked. "Another amount" takes "1.5 lb", "500 g" or "2 cans". One tap answers, with Undo, and no row moves while the sheet is open.

**Recipes**
- **Search** shows saved recipes first, then up to five web pages with site name. All can be imported; the time may be missing.
- **The page of a dish** says what is needed for it. Under the title: "45 minutes, for 3 on Saturday", then "7 to buy, 5 at home, 2 maybe" or "All at home". Beside each food "at home", "to buy" or, as in Shopping, "maybe at home"; what can be left out says "optional", and salt that nobody wrote down says nothing. What stands beside a plate comes last, "1 glass, Milk, for Filip", because it has to be there too. Opened from a meal, it is about that meal; else about tonight's or the next one with this dish; if none is planned, for everybody at home. If something is missing for a planned meal, the line leads to the shopping list. "to buy" is in ink and the others are soft, so that it is found without reading; "3 to buy" beside a dish in a list stays soft. The foods don't wait for these words, and no row moves when they come. A dinner that is eaten needs nothing, so the page says none of this. Leftovers say "Leftovers from Thursday" instead, and nothing beside their foods.
- **Ask AI** gives a recipe labeled "Written by AI". Changed amounts look like any other.
- **Review** shows the finished recipe, not a form: title, where it is from, minutes and servings, ingredients, steps, Save. Unclear ingredients come first, each with one question; only these can be tapped. "Edit" at the top right opens the editor with everything filled in, "Done" goes back.
- **An open amount:** "How many?" offers 1, 2, 3 and 4, and one tap answers it; for any other number there is a field, in pieces. "How much?" has the cursor in that field, in grams or in ounces, as the household likes.
- **Typing one in, or Edit:** "Add an ingredient", "Add a side" and "Add a step". Without minutes the line under the title says "For 3, dinner". "Save" stays gray until there are a title and an ingredient. Save and Done take in what is still typed, and so does closing an ingredient's sheet in any way; "200 g" alone stays in its field and asks "Which food?". A side is called "Side" until it has a name, and what stands above it has no heading.
- **Already saved:** "You have this recipe", "Open it".

**Labels.** The review shows the numbers exactly as printed. Save counts the marked fields ("Check 2 first"). A European label without fiber says "Fiber not stated".

## 6. Nutrition

One plain link opens it. No badge, count or notification.

1. **One person at a time,** by week or month.
2. **One sentence about that person,** then its evidence. A small line says what the bars are: "On average. Each bar is one day's protein in grams."
3. **Lukasz and Ewa:** each day against that person's own usual range, with their own goal as a small detail. Then calories, carbs, fat, and where the protein came from.
4. **Filip:** plain numbers. No goal, range, comparison or verdict.
5. **A day opens into its meals,** with their short names, and a meal opens "Something was different". The left of a meal stays empty; its small line begins with "44 g protein", so that nobody reads grams of food.
6. **One line of coverage:** "63 meals: 52 as planned, 6 changed, 5 estimated", or "21 meals, all as planned".
7. **At the end:** foods without nutrition, each with "Photo of the label", and "What the planner uses". The second holds all targets; until somebody has numbers of their own, it stands near the top instead. Without a past day the page says "No past days yet", with "Plan some days", or "Plan more days" once a day is planned. Filip's are lowest amounts, with a date to look at them again and no reminder.

**At the end of a dish: "What each of you gets."** Open, for one meal, and it says which: "Dinner tonight", "Saturday dinner", or "If planned for tonight". One row per person at the table: calories on the left, the name, and below it "59 g protein, 88 g carbs, 34 g fat, with Greek yogurt". Whoever is out has no row. The same numbers as on the Nutrition page, no comparison. The closed Nutrition section below it is about the recipe: "Per serving: the whole recipe divided by 4."

**Rules**
- Today is left out of averages until it is over.
- A past day without plan or record is empty, never zero.
- An estimated meal looks different and carries the word "Estimate". When opened, it shows its low and high number.
- A day that includes food without nutrition says "at least".
- With fewer than 14 past days there is no usual range; the page says how many it has (mine).
- "Data from Open Food Facts", with its link, sits in the Nutrition section of each food that uses it (license).

## 7. First run and access

- **Sign in:** one Google button. A wrong account is named, and another can be chosen.
- **Not set up yet:** "This account isn't set up yet", "Check again".
- **First run:** names, which one you are, who is still growing, who is usually out, dishes to start with. One person is asked only when they are usually out. Nothing about nutrition: adults get the starting values, and all numbers are under Nutrition, "What the planner uses". Setup ends at "Plan more days".

## 8. Messages

| Situation | Text | Then |
|---|---|---|
| The other phone changed the meal | "This meal was just changed." | Show the new meal, let them choose again |
| The other phone canceled it | "This meal was canceled on the other phone." | Show it as canceled |
| Someone already recorded it | "Someone already recorded this meal." | Open that record |
| The person is marked as away | "Ewa is marked as eating out." | "Ewa ate here" |
| The meal is gone | "This meal is no longer planned." | Reload |
| Undo, but a typed record remains | "Undone. Ewa's own entry stays." | |
| Saving failed for good | "Not saved. Try again." | The screen returns to the real state |

Messages for photos, search and AI are in ai.md section 13.

**Loading:** keep the last content on screen. **Empty places:** one line and one button.

## 9. Tap limits

Counted from the Meals tab. Checked in the clickable layout for the meals, recipes and list; not on a real iPhone. Photos include Safari's own camera taps.

| Job | Taps |
|---|---|
| Dinner eaten as planned | 0 |
| See how much goes on each plate | 2 |
| Open the recipe / start cooking | 1 / 2 |
| Open Nutrition | 1 |
| Plan 1 to 7 days | 2 |
| Replace a meal | 2 |
| One person or everyone eats out | 2 |
| One person ate less, at an earlier meal | 4 |
| Make a shopping list | 2 |
| Tick an item / move it to another shop, on the list | 1 / 3 |
| Import from a link | 5, plus 1 per question |
| Photograph food at home | 4, plus 3 per photo |

## 10. Safari on the iPhone

- **Camera:** with `capture`, Safari returns one photo at a time ([WebKit source](https://raw.githubusercontent.com/WebKit/WebKit/main/Source/WebKit/UIProcess/ios/forms/WKFileUploadPanel.mm)), and the page cannot reopen the camera without a tap ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/HTMLInputElement/showPicker)). So "Next photo" stays in one place; "Choose from your photos" is quicker for many.
- **Keyboard:** `interactive-widget=resizes-content` works from Safari 27.3 ([notes](https://developer.apple.com/documentation/safari-release-notes/safari-27_3-release-notes)). On older versions, Save must still be reachable by scrolling.
- **Screen awake:** Wake Lock works from iOS 16.4 in Safari ([data](https://github.com/mdn/browser-compat-data/blob/main/api/WakeLock.json)).
- **Always:** room for Safari's bars, full-size tap areas, no zoom in fields, nothing that needs hover, a tap for every drag, respect for reduced motion.

## 11. Small additions, settled

These are not in the schema yet. Each is added in the build step that needs it.

1. **Short dish names.** An optional short name next to the title, suggested at import and editable. Meals and every list show it, tonight's dinner too; the full title stands on the recipe page.
2. **Who is in which shop.** A tick saves the shop and the time for that adult. It is ignored after two hours. It is never a location.
3. **Waiting ticks** are kept on the phone until they are sent.
4. **Starting targets** for Lukasz and Ewa: 2,000 kcal, the reference printed on US and EU labels, and 100 g protein (20% of it, a judgment). They read "starting value" until changed. Filip has no default; Lukasz enters his under Nutrition, "What the planner uses". Until then, he gets one ordinary serving of each dish, and his meals out stay unknown.
5. **"Use soon"** lists food that was bought but not needed, then fresh food by how long ago it was seen. No dates are invented.
6. **Carbs and fat** are hidden for a week in which fewer than four days have them.

## 12. Questions for the owner

1. Will you weigh cooked food often enough to keep "Weighed it?"
2. Is it welcome that each of you sees which shop the other is in?
3. School lunch counts as a normal lunch. Is small or big closer to the truth?
