// A sample household for the planner tests: the dishes, people and targets of tests/database/sample.ts, in the shapes the app loads.
import type { FoodGroup } from "@/domain/drafts";
import type { PlannedMealInput } from "@/domain/plan";
import type { Eater } from "@/lib/household";
import {
  componentTotals,
  DAY,
  PRODUCTS,
  type ProductKey,
  product,
  RECIPES,
  type SeedRecipe,
} from "../../../../tests/database/sample";
import type { Meal } from "../meal";
import { type Dish, type Planning, toPart } from "../planner";

let last = 0;
/** 00000000-0000-4000-8000-000000000001, -2, ...: valid ids that are easy to read in a failed test. */
export const nextId = () =>
  `00000000-0000-4000-8000-${String(++last).padStart(12, "0")}`;

export const IDS = Object.fromEntries(
  Object.keys(PRODUCTS).map((key) => [key, nextId()]),
) as Record<ProductKey, string>;

export const A1 = nextId();
export const A2 = nextId();
export const TEEN = nextId();
export const eaters: Eater[] = [
  { id: A1, name: "Adult 1", targetMode: "range", userId: null },
  { id: A2, name: "Adult 2", targetMode: "range", userId: null },
  { id: TEEN, name: "Teen", targetMode: "floor", userId: null },
];
export const targets: Planning["targets"] = [
  { eaterId: A1, from: "2026-01-01", ...DAY.adult1.day },
  { eaterId: A2, from: "2026-01-01", ...DAY.adult2.day },
  { eaterId: TEEN, from: "2026-01-01", ...DAY.teen.day },
];

/** `unknown` = foods whose nutrition nobody entered. */
export function dish(recipe: SeedRecipe, unknown: ProductKey[] = []): Dish {
  const id = nextId();
  const known = (key: ProductKey) =>
    product(key).per100 !== null && !unknown.includes(key);
  const parts = recipe.components.map((part) => {
    const counted = {
      ...part,
      ingredients: part.ingredients.filter(([key]) => known(key)),
    };
    const { totals } = componentTotals(counted);
    const { cookedG } = componentTotals(part);
    return toPart(
      {
        recipeComponentId: nextId(),
        name: part.name,
        role: part.role,
        rawG: part.ingredients.reduce((sum, [, grams]) => sum + grams, 0),
        cookedG,
        cookedGMeasured: part.cookedWeightG !== undefined,
        totals: { ...totals, fiberG: 0 },
        fiberPartial: false,
        missingCount: part.ingredients.length - counted.ingredients.length,
      },
      part.ingredients.map(([key, grams, quantity, unit]) => ({
        grams,
        quantity,
        unit,
        hasNutrition: known(key),
      })),
      recipe.servings,
    );
  });
  const lines = recipe.components.flatMap((part) => part.ingredients);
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
      mainProteinId: IDS[lines[0]?.[0] ?? "egg"],
      ingredients: lines.map(([key]) => ({
        productId: IDS[key],
        foodGroup: product(key).group as FoodGroup,
        isFresh: product(key).location === "fridge",
      })),
      lastCookedOn: null,
      ratings: {},
    },
  };
}
export const DISHES = {
  chicken: dish(RECIPES.chickenRice),
  stew: dish(RECIPES.stew),
  pasta: dish(RECIPES.pasta),
  soup: dish(RECIPES.soup),
  eggs: dish(RECIPES.eggsToast),
  yogurt: dish(RECIPES.yogurtBowl),
};

const SIDES = ["yogurt", "milk", "bread"] as const;
export const planning = (over: Partial<Planning> = {}): Planning => ({
  dishes: Object.values(DISHES),
  targets,
  usual: [],
  daySlots: [],
  sides: SIDES.map((key) => ({
    productId: IDS[key],
    name: PRODUCTS[key].name,
    servingG: PRODUCTS[key].boosterG,
    per100g: PRODUCTS[key].per100,
    isSupplement: false,
  })),
  sideGroups: Object.fromEntries(
    SIDES.map((key) => [IDS[key], PRODUCTS[key].group]),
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
    kcal += (PRODUCTS[key].per100.kcal * side.grams) / 100;
    protein += (PRODUCTS[key].per100.proteinG * side.grams) / 100;
  }
  return { kcal, protein };
}
export const grams = (plan: PlannedMealInput, eaterId: string) =>
  plan.portions.filter((p) => p.eaterId === eaterId).map((p) => p.grams);
