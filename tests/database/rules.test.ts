// Labels, units, rotation, shopping text: worked examples with assertions. Run: node extras.ts
import assert from "node:assert/strict";
import {
  type FoodGroup,
  type PrintedNutrient,
  ProductDraft,
  RecipeInput,
  StockDraft,
} from "../../src/domain/drafts.ts";
import { labelToPer100g, toGrams } from "../../src/domain/normalize.ts";
import { portionFor } from "../../src/domain/portioning.ts";
import {
  type Candidate,
  type Context,
  excluded,
  fillDays,
  rank,
} from "../../src/domain/rotation.ts";
import {
  buyText,
  groupLines,
  lineView,
  type ShopLine,
  surplusG,
} from "../../src/domain/shopping.ts";
import { BOOSTERS, DAY, planComponents, RECIPES } from "./sample.ts";

const row = (
  nutrient: PrintedNutrient["nutrient"],
  amount: number,
  unit: PrintedNutrient["unit"] = "g",
  qualifier: PrintedNutrient["qualifier"] = "exact",
): PrintedNutrient => ({
  nutrient,
  amount,
  unit,
  printed: `${qualifier === "less_than" ? "<" : ""}${amount} ${unit}`,
  qualifier,
});
const label = (name: string, o: Partial<ProductDraft>): ProductDraft =>
  ProductDraft.parse({
    name,
    brand: null,
    aisle: "other",
    labelFormat: "us",
    basis: "per_serving",
    servingSize: null,
    servingUnit: "g",
    servingText: null,
    nutritionFor: "as_sold",
    nutrients: [],
    otherColumn: { basis: "none", nutrients: [] },
    netAmount: null,
    netUnit: "none",
    drainedAmount: null,
    piecesPerPack: null,
    barcode: null,
    needsCheck: [],
    ...o,
  });
console.log("### Labels to per 100 g");
const cases: [ProductDraft, number | null][] = [
  [
    label("US peanut butter, 32 g serving", {
      servingSize: 32,
      nutrients: [
        row("energy", 190, "kcal"),
        row("fat", 16),
        row("carbs", 7),
        row("fiber", 2),
        row("protein", 7),
        row("sodium", 140, "mg"),
      ],
    }),
    null,
  ],
  [
    label("US grated parmesan, 5 g serving", {
      servingSize: 5,
      nutrients: [
        row("energy", 20, "kcal"),
        row("fat", 1.5),
        row("carbs", 0),
        row("protein", 2),
        row("sodium", 75, "mg"),
      ],
    }),
    null,
  ],
  [
    label("US broth, 240 ml, no fiber row, <1 g protein", {
      servingSize: 240,
      servingUnit: "ml",
      nutrients: [
        row("energy", 10, "kcal"),
        row("fat", 0),
        row("carbs", 1),
        row("protein", 1, "g", "less_than"),
        row("sodium", 860, "mg"),
      ],
    }),
    1,
  ],
  [
    label("EU skyr, per 100 g, salt", {
      labelFormat: "eu",
      basis: "per_100g",
      nutrients: [
        row("energy", 64, "kcal"),
        row("fat", 0.2),
        row("carbs", 4.1),
        row("protein", 11),
        row("salt", 0.1),
      ],
    }),
    null,
  ],
  [
    label("EU milk, per 100 ml", {
      labelFormat: "eu",
      basis: "per_100ml",
      nutrients: [
        row("energy", 50, "kcal"),
        row("fat", 2),
        row("carbs", 4.7),
        row("protein", 3.4),
        row("salt", 0.1),
      ],
    }),
    1.03,
  ],
  [
    label("EU cheese, kJ printed first", {
      labelFormat: "eu",
      basis: "per_100g",
      nutrients: [
        row("energy", 1046, "kJ"),
        row("energy", 252, "kcal"),
        row("fat", 16),
        row("carbs", 2),
        row("protein", 25),
        row("salt", 1.5),
      ],
    }),
    null,
  ],
];
for (const [d, density] of cases) {
  const x = labelToPer100g(d, density),
    n = x.per100g;
  assert.ok(n);
  console.log(
    `  ${d.name}: ${n.kcal} kcal ${n.proteinG}P ${n.carbsG}C ${n.fatG}F fiber ${n.fiberG} sodium ${n.sodiumMg} mg; label rounding +-${x.roundingError?.kcal} kcal +-${x.roundingError?.proteinG}P${x.warnings.length ? "; WARN " + x.warnings.join("; ") : ""}`,
  );
}
assert.equal(labelToPer100g(cases[0]![0], null).per100g?.carbsG, 15.63);
assert.equal(labelToPer100g(cases[3]![0], null).per100g?.sodiumMg, 40);
assert.equal(
  labelToPer100g(label("no grams", { servingUnit: "none" }), null).per100g,
  null,
);
assert.equal(labelToPer100g(cases[5]![0], null).per100g?.kcal, 252);
assert.ok(labelToPer100g(cases[1]![0], null).warnings.length === 1);

console.log("### Units to grams");
const rice = {
    measures: [
      { unit: "cup" as const, grams: 185, source: "reference" as const },
    ],
    densityGPerMl: null,
  },
  oil = { measures: [], densityGPerMl: 0.92 },
  none = { measures: [], densityGPerMl: null };
for (const [t, g] of [
  ["1 cup rice", toGrams(1, "cup", rice)],
  ["2 tbsp rice", toGrams(2, "tbsp", rice)],
  ["1 glass (szklanka) rice", toGrams(1, "glass", rice)],
  ["2 tbsp oil", toGrams(2, "tbsp", oil)],
  ["2 onions, estimate 110 g", toGrams(2, "piece", none, 110)],
  ["1 cup of something unknown", toGrams(1, "cup", none)],
] as const)
  console.log(
    `  ${t}: ${g ? `${Math.round(g.grams)} g (${g.source})` : "ask the user"}`,
  );

console.log(
  "### 1b. Shift: Adult 2 short of protein after a light day, chicken / rice / salad",
);
const cr = planComponents(RECIPES.chickenRice),
  e = {
    id: "adult2",
    mode: DAY.adult2.mode,
    day: DAY.adult2.day,
    otherMeals: [
      { slot: "breakfast" as const, macros: { kcal: 520, proteinG: 12 } },
      { slot: "lunch" as const, macros: { kcal: 850, proteinG: 18 } },
    ],
  };
const p = portionFor(cr, e, "dinner", BOOSTERS);
console.log(
  `  target ${Math.round(p.target.kcalTarget)} kcal ${Math.round(p.target.proteinG)}P -> ${JSON.stringify(p.grams)} = ${Math.round(p.total.kcal)} kcal ${Math.round(p.total.proteinG)}P, gap ${Math.round(p.proteinGapG)} [${p.notes.join("; ")}]`,
);
for (const s of p.suggestions)
  console.log(
    `    ${s.name} ${s.grams} g, net +${Math.round(s.netProteinG)}P${s.lessOf ? `, ${s.lessG} g less ${s.lessOf}` : ""}: ${s.closesGap ? "closes" : "partly"}`,
  );

console.log("### Replacements and filling open days");
const c = (
  id: string,
  kcal: number,
  proteinG: number,
  main: string,
  ing: [string, FoodGroup][],
  last: string | null,
  ratings: Record<string, number>,
): Candidate => ({
  id,
  title: id,
  slots: ["dinner"],
  kcal,
  proteinG,
  mainProteinId: main,
  ingredients: ing.map(([productId, foodGroup]) => ({
    productId,
    foodGroup,
    isFresh: true,
  })),
  lastCookedOn: last,
  ratings,
});
const list = [
  c(
    "Chicken, rice and salad",
    610,
    54,
    "chicken",
    [
      ["chicken", "poultry"],
      ["tomato", "vegetable"],
      ["cucumber", "vegetable"],
      ["feta", "dairy"],
    ],
    "2026-12-16",
    { a: 1, b: 1, t: 1 },
  ),
  c(
    "Beef and bean stew",
    565,
    47,
    "beef",
    [
      ["beef", "beef"],
      ["potato", "vegetable"],
      ["carrot", "vegetable"],
      ["onion", "vegetable"],
    ],
    "2026-11-20",
    { a: 1, b: 0, t: 2 },
  ),
  c(
    "Tomato pasta",
    470,
    14,
    "pasta",
    [
      ["tomatoes", "vegetable"],
      ["basil", "vegetable"],
    ],
    "2026-12-01",
    { a: 0, b: 1, t: 2 },
  ),
  c(
    "Baked cod with potatoes",
    480,
    42,
    "cod",
    [
      ["cod", "fish"],
      ["potato", "vegetable"],
      ["lemon", "fruit"],
    ],
    null,
    { t: -1 },
  ),
  c(
    "Turkey chili",
    540,
    46,
    "turkey",
    [
      ["turkey", "poultry"],
      ["onion", "vegetable"],
      ["beans", "legumes"],
      ["tomatoes", "vegetable"],
    ],
    "2026-12-05",
    { a: 2, b: 1, t: 1 },
  ),
  c(
    "Chicken curry",
    590,
    45,
    "chicken",
    [
      ["chicken", "poultry"],
      ["onion", "vegetable"],
      ["tomatoes", "vegetable"],
    ],
    "2026-11-29",
    { a: 1, b: 1, t: 1 },
  ),
  c(
    "Pork tacos",
    620,
    38,
    "pork",
    [
      ["pork", "pork"],
      ["onion", "vegetable"],
      ["tomato", "vegetable"],
    ],
    "2026-12-10",
    {},
  ),
];
const until = { from: "2026-12-21", until: "2026-12-24" };
const x: Omit<Context, "date" | "slot"> = {
  cooldownDays: 14,
  eaterIds: ["a", "b", "t"],
  neededDensity: 6.5,
  plan: { recipeIds: [], mainProteinIds: [] },
  home: {},
  reactions: [
    { recipeId: "Pork tacos", eaterId: "b", reaction: "dislike", ...until },
    { foodGroup: "fish", eaterId: "t", reaction: "dislike", ...until },
    { recipeId: "Tomato pasta", eaterId: "t", reaction: "like", ...until },
  ],
};
const at = (date: string, more: Partial<typeof x> = {}): Context => ({
  ...x,
  ...more,
  date,
  slot: "dinner",
});
const print = (y: Context): void => {
  for (const s of rank(list, y)) {
    assert.ok(
      !s.reasons.some((r) => /protein|kcal|\d g/.test(r)),
      "no nutrition in the reasons",
    );
    console.log(
      `  ${s.score.toFixed(1).padStart(5)}  ${s.title}  (${s.reasons.join("; ")})`,
    );
  }
};
console.log(" nothing at home");
print(at("2026-12-22"));
for (const k of list) {
  const why = excluded(k, at("2026-12-22"));
  if (why) console.log(`   out   ${k.title}: ${why}`);
}
const bought = { chicken: "have", onion: "have", tomatoes: "check" } as const;
console.log(" stew cancelled, chicken and onions already bought");
print(at("2026-12-22", { home: bought }));
assert.equal(
  rank(list, at("2026-12-22", { home: bought }))[0]?.id,
  "Chicken curry",
);
assert.match(excluded(list[3]!, at("2026-12-22")) ?? "", /fish/);
assert.equal(
  excluded(list[3]!, at("2026-12-25")),
  null,
  "the dislike ends by itself",
);
assert.equal(
  excluded(list[3]!, at("2026-12-22", { eaterIds: ["a", "b"] })),
  null,
  "someone who is not eating has no say",
);
const filled = fillDays(
  ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"].map((date) => ({
    date,
    slot: "dinner" as const,
  })),
  list,
  x,
);
console.log(
  "  fill four days: " +
    filled
      .map(
        (o) =>
          `${o.date.slice(5)} ${o.pick?.title ?? "nothing left"} (${o.pick?.score ?? "-"})`,
      )
      .join(" | "),
);
assert.equal(new Set(filled.map((o) => o.pick?.id)).size, 4);
assert.ok(
  !filled.some(
    (o) =>
      o.pick?.id === "Pork tacos" || o.pick?.id === "Baked cod with potatoes",
  ),
);

console.log("### Shopping list");
const line = (o: Partial<ShopLine>): ShopLine => ({
  id: o.label ?? "",
  label: "x",
  aisle: "other",
  storeName: "Safeway",
  storePosition: 2,
  isSuggestedStore: true,
  source: "plan",
  state: "buy",
  needG: 0,
  boughtG: 0,
  packG: null,
  pieceG: null,
  densityGPerMl: null,
  checkedAt: null,
  note: null,
  isNeeded: true,
  ...o,
});
const lines = [
  line({
    label: "Chicken, Safeway",
    aisle: "meat_fish",
    storeName: "Safeway",
    storePosition: 2,
    needG: 835,
    packG: 680,
  }),
  line({
    label: "Chicken, Costco family pack",
    aisle: "meat_fish",
    storeName: "Costco",
    storePosition: 4,
    needG: 835,
    packG: 2720,
  }),
  line({
    label: "Rice, 5 % short is fine",
    aisle: "dry_goods",
    storeName: "Safeway",
    storePosition: 2,
    needG: 930,
    packG: 907,
  }),
  line({
    label: "Eggs",
    aisle: "dairy_eggs",
    storeName: "Safeway",
    storePosition: 2,
    needG: 400,
    packG: 600,
    pieceG: 50,
  }),
  line({ label: "Tomatoes", aisle: "produce", needG: 500, pieceG: 125 }),
  line({ label: "Potatoes", aisle: "produce", needG: 1415 }),
  line({ label: "Paper towels", source: "manual", note: "2 rolls" }),
  line({ label: "Olive oil", state: "check", packG: 460, densityGPerMl: 0.92 }),
  line({
    label: "Milk, needs more",
    aisle: "dairy_eggs",
    storeName: "Costco",
    storePosition: 4,
    needG: 3000,
    boughtG: 1950,
    packG: 1950,
    densityGPerMl: 1.03,
    checkedAt: "x",
  }),
];
for (const l of lines)
  console.log(
    `  ${l.label}: need ${l.needG - l.boughtG} g, buy ${buyText(l)}${l.packG ? `, ${surplusG(l)} g left for stock` : ""} [${lineView(l)}]`,
  );
const g = groupLines(lines);
console.log(
  "  " +
    [
      `look first: ${g.lookFirst.map((l) => l.label).join(", ")}`,
      ...g.stores.map(
        (s) =>
          `${s.store ?? "any store"}: ${s.aisles.map((a) => `${a.aisle} (${a.lines.map((l) => l.label).join(", ")})`).join(", ")}`,
      ),
    ].join("\n  "),
);
assert.deepEqual(
  g.stores.map((s) => s.store),
  ["Safeway", "Costco"],
);
assert.equal(lineView(lines[8]!), "open_more");
assert.equal(buyText(lines[2]!), "1 x 2 lb");

console.log("### Shapes");
const rec = {
  id: "00000000-0000-4000-8000-000000000002",
  title: "Soup",
  shortTitle: null,
  servings: 2,
  totalMinutes: null,
  slots: ["dinner"],
  tags: [],
  components: [
    {
      id: "00000000-0000-4000-8000-000000000003",
      name: "Soup",
      role: "mixed",
      cookedWeightG: null,
      pieceG: null,
      ingredients: [
        {
          productId: "00000000-0000-4000-8000-000000000001",
          originalText: "1 onion",
          quantity: 1,
          unit: "piece",
          grams: 150,
          gramsSource: "measure",
          preparation: null,
          optional: false,
        },
      ],
    },
  ],
  steps: [{ title: null, text: "Cook.", minutes: null }],
  sourceType: "ai",
  sourceUrl: null,
  sourceSite: null,
  statedPerServing: [],
  photoId: null,
  importId: null,
};
const ok = RecipeInput.safeParse(rec);
assert.ok(ok.success, JSON.stringify(ok.error?.issues));
assert.ok(
  !RecipeInput.safeParse({ ...rec, sourceUrl: "https://example.com/soup" })
    .success,
  "an AI recipe cannot claim a source",
);
assert.ok(!RecipeInput.safeParse({ ...rec, sourceType: "link" }).success);
const jar = StockDraft.parse({
  unusablePhotos: [],
  items: [
    {
      photoNumbers: [1, 2],
      name: "Greek yogurt",
      brand: null,
      packaged: true,
      aisle: "dairy_eggs",
      location: "fridge",
      count: 1,
      countOf: "pack",
      level: "half",
      packSize: 32,
      packUnit: "oz",
      barcode: null,
      doubt: "none",
      label: [
        {
          labelFormat: "us",
          basis: "per_serving",
          servingSize: 170,
          servingUnit: "g",
          servingText: "3/4 cup (170g)",
          nutritionFor: "as_sold",
          nutrients: [
            row("energy", 120, "kcal"),
            row("fat", 3),
            row("carbs", 6),
            row("protein", 17),
          ],
          otherColumn: { basis: "none", nutrients: [] },
        },
      ],
    },
  ],
});
console.log(
  `  a label photo inside a fridge scan: ${labelToPer100g(jar.items[0]!.label[0]!, null).per100g?.proteinG} g protein per 100 g`,
);
