import type { SupabaseClient } from "@supabase/supabase-js";
import { productJson, recipeJson } from "../domain/rpc.ts";
import type { Database } from "../lib/supabase/database.types.ts";
import {
  FOOD_KEYS,
  RECIPE_KEYS,
  recipeOf,
  starterProduct,
  starterRecipe,
} from "./starter.ts";

/** Requests at the same time. More would only wait for a database connection. */
const AT_ONCE = 8;

/**
 * Gives a household the everyday foods and the first recipes. Nothing is in stock and nothing is "always keep".
 * Safe to run twice, also from two phones: every id follows from the household, and what is there already stays as it is, so a recipe
 * that somebody has changed is never put back. Works in the browser and in Node.
 */
export async function addStarterContent(client: SupabaseClient<Database>) {
  const { data: household } = await client
    .from("households")
    .select("id")
    .single()
    .throwOnError();
  const idOf = await starterIds(household.id);

  const foods = FOOD_KEYS.map((key) => idOf(`food:${key}`));
  const { data: products } = await client
    .from("products")
    .select("id")
    .in("id", foods)
    .throwOnError();
  const hasFood = new Set(products.map(({ id }) => id));
  await inTurns(
    FOOD_KEYS.filter((key) => !hasFood.has(idOf(`food:${key}`))),
    (key) =>
      client
        .rpc("save_product", {
          p: productJson(starterProduct(key, idOf(`food:${key}`))),
        })
        .throwOnError(),
  );

  const { data: recipes } = await client
    .from("recipes")
    .select("id")
    .in(
      "id",
      RECIPE_KEYS.map((key) => idOf(`recipe:${key}`)),
    )
    .throwOnError();
  const hasRecipe = new Set(recipes.map(({ id }) => id));
  await inTurns(
    RECIPE_KEYS.filter((key) => !hasRecipe.has(idOf(`recipe:${key}`))),
    (key) =>
      client
        .rpc("save_recipe", { p: recipeJson(starterRecipe(key, idOf)) })
        .throwOnError(),
  );
  return { idOf };
}

async function inTurns<Item>(
  items: Item[],
  run: (item: Item) => PromiseLike<unknown>,
) {
  const waiting = [...items];
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let item = waiting.shift(); item; item = waiting.shift())
        await run(item);
    }),
  );
}

/** The ids of everything in the starting content, by name: "food:milk", "recipe:pierogi", "recipe:pierogi:0" for its first part. */
export async function starterIds(household: string) {
  const names = [
    ...FOOD_KEYS.map((key) => `food:${key}`),
    ...RECIPE_KEYS.flatMap((key) => [
      `recipe:${key}`,
      ...recipeOf(key).parts.map((_, i) => `recipe:${key}:${i}`),
    ]),
  ];
  const ids = new Map(
    await Promise.all(
      names.map(
        async (name) => [name, await starterId(household, name)] as const,
      ),
    ),
  );
  return (name: string) => {
    const id = ids.get(name);
    if (!id) throw new Error(`No id for ${name}`);
    return id;
  };
}

export type StarterIds = Awaited<ReturnType<typeof starterIds>>;

/** The same household and name always give the same id. Version 8 of RFC 9562: "made by the application". */
export async function starterId(household: string, name: string) {
  const text = new TextEncoder().encode(`${household}/${name}`);
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", text));
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x80;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes.subarray(0, 16), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}
