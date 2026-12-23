// Illustrative seed for the prototype. Nutrition values are typical approximations, NOT a verified reference table.
import type {
  ComponentRole,
  FoodGroup,
  Location,
  Slot,
  Unit,
} from "../../src/domain/drafts.ts";
import type {
  Booster,
  DayTarget,
  Macros,
  PlanComponent,
} from "../../src/domain/portioning.ts";
import { add, macrosOf } from "../../src/domain/portioning.ts";

export type SeedProduct = {
  name: string;
  aisle: string;
  group: FoodGroup;
  per100: Macros | null;
  fiberG?: number;
  density?: number;
  cookYield?: number;
  usable?: number;
  packG?: number;
  pieceG?: number;
  boosterG?: number;
  supplement?: boolean;
  location?: Location;
};
const m = (
  kcal: number,
  proteinG: number,
  carbsG: number,
  fatG: number,
): Macros => ({ kcal, proteinG, carbsG, fatG });
/** Pack sizes are common US ones: 1 lb = 454 g, 28 oz = 794 g. */
export const PRODUCTS = {
  chicken: {
    name: "Chicken breast",
    aisle: "meat_fish",
    group: "poultry",
    per100: m(120, 22.5, 0, 2.6),
    cookYield: 0.75,
    packG: 680,
    location: "fridge",
  },
  rice: {
    name: "Basmati rice, dry",
    aisle: "dry_goods",
    group: "grain",
    per100: m(355, 8.5, 77, 0.9),
    fiberG: 1.4,
    cookYield: 2.7,
    packG: 907,
  },
  oliveOil: {
    name: "Olive oil",
    aisle: "spices_sauces",
    group: "other",
    per100: m(884, 0, 0, 100),
    density: 0.92,
    packG: 460,
  },
  tomato: {
    name: "Tomatoes",
    aisle: "produce",
    group: "vegetable",
    per100: m(18, 0.9, 2.7, 0.2),
    fiberG: 1.2,
    pieceG: 125,
  },
  cucumber: {
    name: "Cucumber",
    aisle: "produce",
    group: "vegetable",
    per100: m(13, 0.7, 2.2, 0.1),
    fiberG: 0.7,
    pieceG: 300,
    location: "fridge",
  },
  feta: {
    name: "Feta",
    aisle: "dairy_eggs",
    group: "dairy",
    per100: m(265, 15, 1.5, 22),
    packG: 170,
    location: "fridge",
  },
  beef: {
    name: "Beef stew meat",
    aisle: "meat_fish",
    group: "beef",
    per100: m(150, 21, 0, 7.3),
    cookYield: 0.65,
    packG: 680,
    location: "fridge",
  },
  potato: {
    name: "Potatoes",
    aisle: "produce",
    group: "vegetable",
    per100: m(77, 2, 15.5, 0.1),
    fiberG: 2.1,
    cookYield: 0.95,
    usable: 0.85,
    packG: 2270,
  },
  carrot: {
    name: "Carrots",
    aisle: "produce",
    group: "vegetable",
    per100: m(41, 0.9, 6.8, 0.2),
    fiberG: 2.8,
    cookYield: 0.9,
    usable: 0.9,
    packG: 454,
    location: "fridge",
  },
  onion: {
    name: "Onions",
    aisle: "produce",
    group: "vegetable",
    per100: m(40, 1.1, 7.6, 0.1),
    fiberG: 1.7,
    cookYield: 0.8,
    usable: 0.9,
    pieceG: 150,
  },
  beans: {
    name: "Kidney beans, canned",
    aisle: "canned",
    group: "legumes",
    per100: m(105, 7.5, 14, 0.6),
    fiberG: 6.5,
    usable: 0.6,
    packG: 425,
  },
  pasta: {
    name: "Pasta, dry",
    aisle: "dry_goods",
    group: "grain",
    per100: m(355, 12.5, 71, 1.5),
    fiberG: 3,
    cookYield: 2.2,
    packG: 454,
  },
  tomatoes: {
    name: "Crushed tomatoes, canned",
    aisle: "canned",
    group: "vegetable",
    per100: m(32, 1.4, 5.2, 0.2),
    fiberG: 1.4,
    packG: 794,
  },
  basil: {
    name: "Fresh basil",
    aisle: "produce",
    group: "vegetable",
    per100: null,
    location: "fridge",
  },
  yogurt: {
    name: "Greek yogurt 2%",
    aisle: "dairy_eggs",
    group: "dairy",
    per100: m(73, 9.5, 3.8, 2),
    packG: 907,
    boosterG: 200,
    location: "fridge",
  },
  cottage: {
    name: "Cottage cheese",
    aisle: "dairy_eggs",
    group: "dairy",
    per100: m(95, 12, 2.5, 4),
    packG: 454,
    boosterG: 150,
    location: "fridge",
  },
  whey: {
    name: "Whey protein",
    aisle: "snacks",
    group: "dairy",
    per100: m(390, 78, 7, 6),
    boosterG: 30,
    supplement: true,
  },
  egg: {
    name: "Eggs",
    aisle: "dairy_eggs",
    group: "eggs",
    per100: m(143, 12.6, 0.7, 9.5),
    pieceG: 50,
    boosterG: 100,
    packG: 600,
    location: "fridge",
  },
  milk: {
    name: "Whole milk",
    aisle: "dairy_eggs",
    group: "dairy",
    per100: m(62, 3.3, 4.7, 3.3),
    density: 1.03,
    packG: 1950,
    boosterG: 250,
    location: "fridge",
  },
  bread: {
    name: "Whole wheat bread",
    aisle: "bakery",
    group: "grain",
    per100: m(250, 12, 41, 3.5),
    fiberG: 6,
    packG: 680,
    boosterG: 80,
  },
  oats: {
    name: "Rolled oats",
    aisle: "dry_goods",
    group: "grain",
    per100: m(379, 13, 58, 6.5),
    fiberG: 10,
    packG: 1190,
  },
  berries: {
    name: "Blueberries",
    aisle: "produce",
    group: "fruit",
    per100: m(57, 0.7, 12, 0.3),
    fiberG: 2.4,
    packG: 340,
    location: "fridge",
  },
} satisfies Record<string, SeedProduct>;
export type ProductKey = keyof typeof PRODUCTS;
export const product = (k: ProductKey): SeedProduct => PRODUCTS[k];

export type SeedRecipe = {
  title: string;
  slots: Slot[];
  servings: number;
  components: {
    name: string;
    role: ComponentRole;
    cookedWeightG?: number;
    pieceG?: number;
    ingredients: [ProductKey, number, number, Unit][];
  }[];
};
export const RECIPES = {
  chickenRice: {
    title: "Chicken, rice and salad",
    slots: ["lunch", "dinner"],
    servings: 3,
    components: [
      {
        name: "Chicken",
        role: "protein",
        ingredients: [
          ["chicken", 600, 600, "g"],
          ["oliveOil", 10, 2, "tsp"],
        ],
      },
      { name: "Rice", role: "carb", ingredients: [["rice", 220, 220, "g"]] },
      {
        name: "Salad",
        role: "veg",
        ingredients: [
          ["tomato", 250, 2, "piece"],
          ["cucumber", 200, 1, "piece"],
          ["feta", 60, 60, "g"],
          ["oliveOil", 15, 1, "tbsp"],
        ],
      },
    ],
  },
  stew: {
    title: "Beef and bean stew",
    slots: ["lunch", "dinner"],
    servings: 4,
    components: [
      {
        name: "Stew",
        role: "mixed",
        cookedWeightG: 2150,
        ingredients: [
          ["beef", 700, 700, "g"],
          ["potato", 700, 700, "g"],
          ["carrot", 250, 250, "g"],
          ["onion", 200, 2, "piece"],
          ["beans", 240, 1, "can"],
          ["tomatoes", 350, 350, "g"],
          ["oliveOil", 15, 1, "tbsp"],
        ],
      },
    ],
  },
  pasta: {
    title: "Tomato pasta",
    slots: ["lunch", "dinner"],
    servings: 3,
    components: [
      {
        name: "Pasta with tomato sauce",
        role: "mixed",
        ingredients: [
          ["pasta", 300, 300, "g"],
          ["tomatoes", 500, 500, "g"],
          ["oliveOil", 20, 4, "tsp"],
          ["basil", 10, 1, "handful"],
        ],
      },
    ],
  },
  soup: {
    title: "Vegetable soup",
    slots: ["lunch", "dinner"],
    servings: 3,
    components: [
      {
        name: "Soup",
        role: "mixed",
        cookedWeightG: 1200,
        ingredients: [
          ["carrot", 300, 300, "g"],
          ["potato", 250, 250, "g"],
          ["onion", 100, 1, "piece"],
          ["oliveOil", 10, 2, "tsp"],
        ],
      },
    ],
  },
  eggsToast: {
    title: "Eggs on toast",
    slots: ["breakfast"],
    servings: 3,
    components: [
      {
        name: "Eggs",
        role: "protein",
        pieceG: 50,
        ingredients: [["egg", 400, 8, "piece"]],
      },
      {
        name: "Toast",
        role: "carb",
        ingredients: [["bread", 270, 6, "slice"]],
      },
      {
        name: "Tomatoes",
        role: "veg",
        ingredients: [["tomato", 250, 2, "piece"]],
      },
    ],
  },
  yogurtBowl: {
    title: "Yogurt, oats and berries",
    slots: ["breakfast"],
    servings: 3,
    components: [
      {
        name: "Yogurt",
        role: "protein",
        ingredients: [["yogurt", 750, 750, "g"]],
      },
      { name: "Oats", role: "carb", ingredients: [["oats", 150, 150, "g"]] },
      {
        name: "Berries",
        role: "veg",
        ingredients: [["berries", 300, 300, "g"]],
      },
    ],
  },
} satisfies Record<string, SeedRecipe>;

export type ComponentTotals = {
  name: string;
  role: ComponentRole;
  cookedG: number;
  totals: Macros;
  missing: number;
};
/** Same formula as the SQL view component_nutrition; the recipe editor needs it before anything is saved. */
export function componentTotals(
  c: SeedRecipe["components"][number],
): ComponentTotals {
  let totals = m(0, 0, 0, 0),
    cookedG = 0,
    missing = 0;
  for (const [key, g] of c.ingredients) {
    const p = product(key);
    if (p.per100) totals = add(totals, macrosOf(p.per100, g));
    else missing++;
    cookedG += g * (p.cookYield ?? 1);
  }
  return {
    name: c.name,
    role: c.role,
    cookedG: c.cookedWeightG ?? cookedG,
    totals,
    missing,
  };
}
export function planComponents(r: SeedRecipe): PlanComponent[] {
  return r.components.map((c) => {
    const t = componentTotals(c);
    return {
      id: c.name,
      name: c.name,
      role: c.role,
      per100g: macrosOf(t.totals, 1e4 / t.cookedG),
      servingG: t.cookedG / r.servings,
      pieceG: c.pieceG ?? null,
    };
  });
}
export const BOOSTERS: Booster[] = (
  Object.keys(PRODUCTS) as ProductKey[]
).flatMap((k) => {
  const p = product(k);
  return p.boosterG && p.per100
    ? [
        {
          productId: k,
          name: p.name,
          servingG: p.boosterG,
          per100g: p.per100,
          isSupplement: p.supplement ?? false,
        },
      ]
    : [];
});
/** Generic sample targets. Real ones are typed in the app and never committed. */
export const DAY: Record<
  "adult1" | "adult2" | "teen",
  { name: string; mode: "range" | "floor"; day: DayTarget }
> = {
  adult1: {
    name: "Adult 1",
    mode: "range",
    day: { kcalMin: 2250, kcalTarget: 2400, kcalMax: 2550, proteinG: 150 },
  },
  adult2: {
    name: "Adult 2",
    mode: "range",
    day: { kcalMin: 1750, kcalTarget: 1900, kcalMax: 2050, proteinG: 115 },
  },
  teen: {
    name: "Teen",
    mode: "floor",
    day: { kcalMin: 2200, kcalTarget: 2500, kcalMax: null, proteinG: 55 },
  },
};
