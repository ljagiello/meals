// The small household of tests/database/sample.ts: 21 foods and 6 dishes with round numbers, one food without nutrition.
// Only for tests that work the numbers out a second time from that file.
import { randomUUID } from "node:crypto";
import type { PlanRecipe } from "../../src/domain/build-meal.ts";
import {
  type ComponentRole,
  ProductInput,
  RecipeInput,
} from "../../src/domain/drafts.ts";
import { productJson, recipeJson } from "../../src/domain/rpc.ts";
import { PRODUCTS, type ProductKey, RECIPES } from "../database/sample.ts";
import type { Food } from "./fill.ts";
import type { Client } from "./local.ts";

export async function smallSample(client: Client): Promise<Food> {
  const products = await food(client);
  const dishes = await recipes(client, products);
  const idOf = (key: ProductKey) => products.get(key) ?? "";
  return {
    dishes: Object.values(RECIPES).flatMap((recipe, i) => {
      const dish = dishes[i];
      return dish ? [{ slots: recipe.slots, recipe: dish }] : [];
    }),
    sides: (["yogurt", "milk", "bread"] as const).map((key) => ({
      productId: idOf(key),
      name: PRODUCTS[key].name,
      servingG: PRODUCTS[key].boosterG,
      per100g: PRODUCTS[key].per100,
      isSupplement: false,
    })),
    atHome: [
      [idOf("egg"), "fridge", 600],
      [idOf("milk"), "fridge", null],
      [idOf("carrot"), "fridge", null],
      [idOf("feta"), "fridge", 100],
      [idOf("rice"), "cupboard", 2000],
      [idOf("oliveOil"), "cupboard", null],
      [idOf("oats"), "cupboard", null],
      [idOf("beans"), "cupboard", 850],
    ],
  };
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
