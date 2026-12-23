// Fills an empty sample household through the same functions the app calls: people, food, recipes, a few planned days, food at home.
// Only sample people and round numbers. Also a program:  node tests/support/fill.ts sample meals cook ...
import { randomUUID } from "node:crypto";
import {
  buildMeal,
  type Diner,
  type PlanRecipe,
} from "../../src/domain/build-meal.ts";
import {
  type ComponentRole,
  type Location,
  ProductInput,
  RecipeInput,
  type Slot,
} from "../../src/domain/drafts.ts";
import type { Booster } from "../../src/domain/portioning.ts";
import {
  mealJson,
  productJson,
  recipeJson,
  setupJson,
  stockJson,
} from "../../src/domain/rpc.ts";
import { addDays, todayIn } from "../../src/lib/dates.ts";
import { DAY, PRODUCTS, type ProductKey, RECIPES } from "../database/sample.ts";
import { type Client, signIn } from "./local.ts";

const NAMES = { adult1: "Adult 1", adult2: "Adult 2", teen: "Teen" } as const;
type Who = keyof typeof NAMES;
const PEOPLE: Who[] = ["adult1", "adult2", "teen"];

async function people(client: Client) {
  const ids = {
    adult1: randomUUID(),
    adult2: randomUUID(),
    teen: randomUUID(),
  };
  const { data, error } = await client.rpc("setup_eaters", {
    p: setupJson(
      PEOPLE.map((who) => ({
        id: ids[who],
        name: NAMES[who],
        isMe: who === "adult1",
        targetMode: DAY[who].mode,
        target: {
          ...DAY[who].day,
          carbsG: null,
          fatG: null,
          fiberG: null,
          reviewOn: null,
        },
        usuallyAway: [],
      })),
    ),
  });
  if (error) throw error;
  return { ids, created: data === "created" };
}

async function food(client: Client) {
  const products = new Map<ProductKey, string>();
  for (const key of Object.keys(PRODUCTS) as ProductKey[]) {
    const id = randomUUID();
    const product = sampleProduct(id, key);
    const { error } = await client.rpc("save_product", {
      p: productJson(product),
    });
    if (error) throw error;
    products.set(key, id);
  }
  return products;
}

function sampleProduct(id: string, key: ProductKey): ProductInput {
  const p: import("../database/sample.ts").SeedProduct = PRODUCTS[key];
  return ProductInput.parse({
    id,
    name: p.name,
    brand: null,
    aisle: p.aisle,
    foodGroup: p.group,
    nutritionSource: p.per100 ? "generic" : "missing",
    nutritionRef: null,
    per100g: p.per100
      ? {
          ...p.per100,
          fiberG: p.fiberG ?? 0,
          satFatG: null,
          sugarsG: null,
          sodiumMg: null,
        }
      : null,
    densityGPerMl: p.density ?? null,
    cookYield: p.cookYield ?? null,
    usableFraction: p.usable ?? 1,
    packG: p.packG ?? null,
    portionG: null,
    pieceG: p.pieceG ?? null,
    location: p.location ?? "cupboard",
    isStaple: false,
    neverBuy: false,
    boosterG: p.boosterG ?? null,
    isSupplement: p.supplement ?? false,
    barcode: null,
    photoId: null,
    labelAsPrinted: null,
    importId: null,
    measures: [],
  });
}

async function recipes(client: Client, products: Map<ProductKey, string>) {
  const productId = (key: ProductKey) => {
    const id = products.get(key);
    if (!id) throw new Error(`No product ${key}`);
    return id;
  };
  const out: PlanRecipe[] = [];
  for (const recipe of Object.values(RECIPES)) {
    const id = randomUUID();
    const components = recipe.components.map((part) => ({
      id: randomUUID(),
      name: part.name,
      role: part.role,
      cookedWeightG: "cookedWeightG" in part ? part.cookedWeightG : null,
      ingredients: part.ingredients.map(([key, grams, quantity, unit]) => ({
        productId: productId(key),
        grams,
        quantity,
        unit,
        gramsSource: "exact",
        preparation: null,
        optional: false,
      })),
    }));
    const input = RecipeInput.parse({
      id,
      title: recipe.title,
      shortTitle: null,
      servings: recipe.servings,
      totalMinutes: 30,
      slots: recipe.slots,
      tags: [],
      components,
      steps: recipe.components.map((part, i) => ({
        title: `Make the ${part.name.toLowerCase()}`,
        text: `Cook the ${part.name.toLowerCase()} until done.`,
        minutes: i === 0 ? 12 : null,
      })),
      sourceType: "manual",
      sourceUrl: null,
      sourceSite: null,
      statedPerServing: [],
      photoId: null,
      importId: null,
    });
    const saved = await client.rpc("save_recipe", { p: recipeJson(input) });
    if (saved.error) throw saved.error;
    const { data, error } = await client
      .from("component_nutrition")
      .select()
      .eq("recipe_id", id)
      .order("position");
    if (error) throw error;
    out.push({
      id,
      title: recipe.title,
      servings: recipe.servings,
      parts: data.map((row, i) => {
        const part = recipe.components[i];
        return {
          recipeComponentId: row.recipe_component_id ?? "",
          name: row.name ?? "",
          role: (row.role ?? "mixed") as ComponentRole,
          cookedG: row.cooked_g ?? 0,
          cookedGMeasured: row.cooked_g_measured ?? false,
          totals: {
            kcal: row.kcal ?? 0,
            proteinG: row.protein_g ?? 0,
            carbsG: row.carbs_g ?? 0,
            fatG: row.fat_g ?? 0,
            fiberG: row.fiber_g ?? 0,
          },
          fiberPartial: row.fiber_partial ?? false,
          missingCount: row.missing_count ?? 0,
          pieceG: part && "pieceG" in part ? (part.pieceG ?? null) : null,
        };
      }),
    });
  }
  return out;
}

/** Ten past days, today and three more, three meals a day. The dishes simply take turns. */
async function plan(
  client: Client,
  ids: Record<Who, string>,
  dishes: PlanRecipe[],
  products: Map<ProductKey, string>,
) {
  const today = todayIn("America/Los_Angeles");
  const boosters: Booster[] = (["yogurt", "milk", "bread"] as const).map(
    (key) => ({
      productId: products.get(key) ?? "",
      name: PRODUCTS[key].name,
      servingG: PRODUCTS[key].boosterG,
      per100g: PRODUCTS[key].per100,
      isSupplement: false,
    }),
  );
  const suits = (slot: Slot) =>
    Object.values(RECIPES).flatMap((recipe, i) => {
      const dish = dishes[i];
      return dish && (recipe.slots as Slot[]).includes(slot) ? [dish] : [];
    });
  const meals = [];
  for (let day = -10; day <= 3; day++)
    for (const [turn, slot] of (
      ["breakfast", "lunch", "dinner"] as const
    ).entries()) {
      const choices = suits(slot);
      const recipe = choices[(day + 10 + turn * 2) % choices.length];
      if (!recipe) continue;
      const diners = PEOPLE.map(
        (who): Diner => ({
          eaterId: ids[who],
          away: who === "teen" && slot === "lunch" && day % 7 !== 0,
          estimate: null,
          sizing: { mode: DAY[who].mode, day: DAY[who].day, otherMeals: [] },
        }),
      );
      meals.push(
        mealJson(
          buildMeal({
            id: randomUUID(),
            date: addDays(today, day),
            slot,
            recipe,
            diners,
            boosters,
            expected: null,
          }),
        ),
      );
    }
  const { data, error } = await client.rpc("save_plan", { p_meals: meals });
  if (error) throw error;
  if (data !== "saved") throw new Error(`The plan was not saved: ${data}`);
}

async function kitchen(client: Client, products: Map<ProductKey, string>) {
  const at = (key: ProductKey, location: Location, amount: number | null) =>
    stockJson({
      productId: products.get(key) ?? "",
      location,
      amount: {
        amount,
        unit: amount === null ? null : "g",
        level: null,
        packG: null,
        isRough: false,
      },
      needsCheck: false,
      isStaple: null,
    });
  const { error } = await client.rpc("set_stock", {
    p: [
      at("egg", "fridge", 600),
      at("milk", "fridge", null),
      at("carrot", "fridge", null),
      at("feta", "fridge", 100),
      at("rice", "cupboard", 2000),
      at("oliveOil", "cupboard", null),
      at("oats", "cupboard", null),
      at("beans", "cupboard", 850),
    ],
  });
  if (error) throw error;
}

/** Does nothing if the household already has people. Returns the signed-in first adult. */
export async function fill(
  household: string,
  what: { food?: boolean } = {},
): Promise<Client> {
  const { client, userId } = await signIn(household);
  const { ids, created } = await people(client);
  // The second adult answered "Which one are you?" long ago. Also for households that were filled before.
  const { data: others } = await client
    .from("household_members")
    .select("user_id")
    .neq("user_id", userId)
    .throwOnError();
  const other = others[0]?.user_id;
  if (other)
    await client
      .from("eaters")
      .update({ user_id: other })
      .eq("name", NAMES.adult2)
      .is("user_id", null)
      .throwOnError();
  if (!created || what.food === false) return client;
  const products = await food(client);
  const dishes = await recipes(client, products);
  await plan(client, ids, dishes, products);
  await kitchen(client, products);
  return client;
}

if (import.meta.main)
  for (const household of process.argv.slice(2)) {
    await fill(household, { food: household !== "empty" });
    console.log(`${household}: ready`);
  }
