// A made-up household for the planner tests, in the shapes the app loads. Nothing here comes from the sample households:
// those change, and the grams expected in the tests must not change with them.
import type { ComponentRole, FoodGroup, Slot } from "@/domain/drafts";
import type { PlannedMealInput } from "@/domain/plan";
import type { Eater } from "@/lib/household";
import type { Meal } from "../meal";
import { type Dish, type PartLine, type Planning, toPart } from "../planner";

type Food = {
  group: FoodGroup;
  /** kcal, protein, carbs without fiber, fat in 100 g. null = nobody entered them. */
  per100: [number, number, number, number] | null;
  /** Cooked grams of one raw gram. */
  cooked?: number;
  isFresh?: boolean;
  /** Grams of one serving as a side. */
  side?: number;
};
export const FOODS = {
  poultry: {
    group: "poultry",
    per100: [120, 22.5, 0, 2.6],
    cooked: 0.75,
    isFresh: true,
  },
  grain: { group: "grain", per100: [355, 8.5, 77, 0.9], cooked: 2.7 },
  oil: { group: "other", per100: [884, 0, 0, 100] },
  juicy: { group: "vegetable", per100: [18, 0.9, 2.7, 0.2] },
  green: { group: "vegetable", per100: [13, 0.7, 2.2, 0.1], isFresh: true },
  cheese: { group: "dairy", per100: [265, 15, 1.5, 22], isFresh: true },
  meat: {
    group: "beef",
    per100: [150, 21, 0, 7.3],
    cooked: 0.65,
    isFresh: true,
  },
  root: { group: "vegetable", per100: [77, 2, 15.5, 0.1], cooked: 0.95 },
  pulses: { group: "legumes", per100: [105, 7.5, 14, 0.6] },
  noodles: { group: "grain", per100: [355, 12.5, 71, 1.5], cooked: 2.2 },
  puree: { group: "vegetable", per100: [32, 1.4, 5.2, 0.2] },
  leaves: { group: "vegetable", per100: null, isFresh: true },
  eggs: { group: "eggs", per100: [143, 12.6, 0.7, 9.5], isFresh: true },
  cream: {
    group: "dairy",
    per100: [73, 9.5, 3.8, 2],
    isFresh: true,
    side: 200,
  },
  milk: {
    group: "dairy",
    per100: [62, 3.3, 4.7, 3.3],
    isFresh: true,
    side: 250,
  },
  bread: { group: "grain", per100: [250, 12, 41, 3.5], side: 80 },
  flakes: { group: "grain", per100: [379, 13, 58, 6.5] },
  fruit: { group: "fruit", per100: [57, 0.7, 12, 0.3], isFresh: true },
} satisfies Record<string, Food>;
export type FoodKey = keyof typeof FOODS;
export const ALL_FOODS = Object.keys(FOODS) as FoodKey[];
const food = (key: FoodKey): Food => FOODS[key];

type Recipe = {
  title: string;
  slots: Slot[];
  servings: number;
  parts: {
    name: string;
    role: ComponentRole;
    /** Weighed once after cooking. */
    weighedG?: number;
    /** Food, grams, and how many pieces that is. */
    lines: [FoodKey, number, number?][];
  }[];
};
const MAIN: Slot[] = ["lunch", "dinner"];
export const RECIPES = {
  /** Three parts on the plate. */
  threeParts: {
    title: "Alpha beta plate",
    slots: MAIN,
    servings: 3,
    parts: [
      {
        name: "Main",
        role: "protein",
        lines: [
          ["poultry", 600],
          ["oil", 10],
        ],
      },
      { name: "Filling", role: "carb", lines: [["grain", 220]] },
      {
        name: "Side",
        role: "veg",
        lines: [
          ["juicy", 250, 2],
          ["green", 200, 1],
          ["cheese", 60],
          ["oil", 15],
        ],
      },
    ],
  },
  /** One pot, weighed: 2150 g for 4. */
  onePot: {
    title: "Gamma delta pot",
    slots: MAIN,
    servings: 4,
    parts: [
      {
        name: "Pot",
        role: "mixed",
        weighedG: 2150,
        lines: [
          ["meat", 700],
          ["root", 1150],
          ["pulses", 240],
          ["puree", 350],
          ["oil", 15],
        ],
      },
    ],
  },
  /** One food of it, a few grams, has no nutrition. */
  almostKnown: {
    title: "Epsilon bowl",
    slots: MAIN,
    servings: 3,
    parts: [
      {
        name: "Bowl",
        role: "mixed",
        lines: [
          ["noodles", 300],
          ["puree", 500],
          ["oil", 20],
          ["leaves", 10],
        ],
      },
    ],
  },
  /** Far too little for a main meal. */
  light: {
    title: "Zeta soup",
    slots: MAIN,
    servings: 3,
    parts: [
      {
        name: "Soup",
        role: "mixed",
        weighedG: 1200,
        lines: [
          ["green", 300],
          ["root", 350],
          ["oil", 10],
        ],
      },
    ],
  },
  /** One part is served in whole pieces of 50 g. */
  pieces: {
    title: "Eta breakfast",
    slots: ["breakfast"],
    servings: 3,
    parts: [
      { name: "Pieces", role: "protein", lines: [["eggs", 400, 8]] },
      { name: "Bread", role: "carb", lines: [["bread", 270]] },
      { name: "Juicy", role: "veg", lines: [["juicy", 250, 2]] },
    ],
  },
  cold: {
    title: "Theta breakfast",
    slots: ["breakfast"],
    servings: 3,
    parts: [
      { name: "Cream", role: "protein", lines: [["cream", 750]] },
      { name: "Flakes", role: "carb", lines: [["flakes", 150]] },
      { name: "Fruit", role: "veg", lines: [["fruit", 300]] },
    ],
  },
} satisfies Record<string, Recipe>;

let last = 0;
/** 00000000-0000-4000-8000-000000000001, -2, ...: valid ids that are easy to read in a failed test. */
export const nextId = () =>
  `00000000-0000-4000-8000-${String(++last).padStart(12, "0")}`;

export const IDS = Object.fromEntries(
  ALL_FOODS.map((key) => [key, nextId()]),
) as Record<FoodKey, string>;

export const A1 = nextId();
export const A2 = nextId();
export const TEEN = nextId();
export const eaters: Eater[] = [
  { id: A1, name: "Adult 1", targetMode: "range", userId: null },
  { id: A2, name: "Adult 2", targetMode: "range", userId: null },
  { id: TEEN, name: "Teen", targetMode: "floor", userId: null },
];
const from = "2026-01-01";
export const targets: Planning["targets"] = [
  {
    eaterId: A1,
    from,
    kcalMin: 2250,
    kcalTarget: 2400,
    kcalMax: 2550,
    proteinG: 150,
  },
  {
    eaterId: A2,
    from,
    kcalMin: 1750,
    kcalTarget: 1900,
    kcalMax: 2050,
    proteinG: 115,
  },
  {
    eaterId: TEEN,
    from,
    kcalMin: 2200,
    kcalTarget: 2500,
    kcalMax: null,
    proteinG: 55,
  },
];

/** `unknown` = foods whose nutrition nobody entered. */
export function dish(recipe: Recipe, unknown: FoodKey[] = []): Dish {
  const id = nextId();
  const numbersOf = (key: FoodKey) =>
    unknown.includes(key) ? null : food(key).per100;
  const parts = recipe.parts.map((part) => {
    const total = (nutrient: 0 | 1 | 2 | 3) =>
      part.lines.reduce(
        (sum, [key, grams]) =>
          sum + ((numbersOf(key)?.[nutrient] ?? 0) * grams) / 100,
        0,
      );
    return toPart(
      {
        recipeComponentId: nextId(),
        name: part.name,
        role: part.role,
        rawG: part.lines.reduce((sum, [, grams]) => sum + grams, 0),
        cookedG:
          part.weighedG ??
          part.lines.reduce(
            (sum, [key, grams]) => sum + grams * (food(key).cooked ?? 1),
            0,
          ),
        cookedGMeasured: part.weighedG !== undefined,
        totals: {
          kcal: total(0),
          proteinG: total(1),
          carbsG: total(2),
          fatG: total(3),
          fiberG: 0,
        },
        fiberPartial: false,
        missingCount: part.lines.filter(([key]) => !numbersOf(key)).length,
      },
      part.lines.map(
        ([key, grams, pieces]): PartLine => ({
          grams,
          quantity: pieces ?? grams,
          unit: pieces ? "piece" : "g",
          hasNutrition: numbersOf(key) !== null,
        }),
      ),
      recipe.servings,
    );
  });
  const lines = recipe.parts.flatMap((part) => part.lines);
  const sum = (key: "kcal" | "proteinG") =>
    parts.reduce((n, part) => n + part.totals[key], 0) / recipe.servings;
  return {
    recipe: { id, title: recipe.title, servings: recipe.servings, parts },
    shortTitle: null,
    minutes: 30,
    isArchived: false,
    candidate: {
      id,
      title: recipe.title,
      slots: recipe.slots,
      kcal: sum("kcal"),
      proteinG: sum("proteinG"),
      mainProteinId: IDS[lines[0]?.[0] ?? "eggs"],
      ingredients: lines.map(([key]) => ({
        productId: IDS[key],
        foodGroup: food(key).group,
        isFresh: food(key).isFresh ?? false,
      })),
      lastCookedOn: null,
      ratings: {},
    },
  };
}
export const DISHES = {
  threeParts: dish(RECIPES.threeParts),
  onePot: dish(RECIPES.onePot),
  almostKnown: dish(RECIPES.almostKnown),
  light: dish(RECIPES.light),
  pieces: dish(RECIPES.pieces),
  cold: dish(RECIPES.cold),
};

const SIDES = ["cream", "milk", "bread"] as const;
export const planning = (over: Partial<Planning> = {}): Planning => ({
  dishes: Object.values(DISHES),
  targets,
  usual: [],
  daySlots: [],
  sides: SIDES.map((key) => {
    const [kcal = 0, proteinG = 0, carbsG = 0, fatG = 0] = FOODS[key].per100;
    return {
      productId: IDS[key],
      name: key,
      servingG: FOODS[key].side,
      per100g: { kcal, proteinG, carbsG, fatG },
      isSupplement: false,
    };
  }),
  sideGroups: Object.fromEntries(
    SIDES.map((key) => [IDS[key], FOODS[key].group]),
  ),
  reactions: [],
  home: {},
  ...over,
});

/** The meal as it comes back from the database after it was saved. */
export const stored = (
  plan: PlannedMealInput,
  over: Partial<Meal> = {},
): Meal => ({
  plan: { ...plan, expected: null },
  status: "planned",
  shortTitle: null,
  minutes: 30,
  partIds: Object.fromEntries(
    plan.components.map((part) => [part.position, nextId()]),
  ),
  records: [],
  ...over,
});

/** What one person gets, in kcal and grams of protein, sides included. */
export function plate(plan: PlannedMealInput, eaterId: string) {
  let kcal = 0;
  let protein = 0;
  for (const portion of plan.portions) {
    const part = plan.components.find((c) => c.position === portion.position);
    if (portion.eaterId !== eaterId || !part) continue;
    kcal += (part.kcal * portion.grams) / 100;
    protein += (part.proteinG * portion.grams) / 100;
  }
  for (const side of plan.boosters) {
    const key = SIDES.find((k) => IDS[k] === side.productId);
    if (side.eaterId !== eaterId || !key) continue;
    kcal += (FOODS[key].per100[0] * side.grams) / 100;
    protein += (FOODS[key].per100[1] * side.grams) / 100;
  }
  return { kcal, protein };
}
export const grams = (plan: PlannedMealInput, eaterId: string) =>
  plan.portions.filter((p) => p.eaterId === eaterId).map((p) => p.grams);
