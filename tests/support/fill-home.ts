// What is different in the household of `pnpm demo`: a kitchen as full as a real one, lunch at school, one dinner with somebody out,
// and names from a file that git ignores. The numbers are round and made up.
import { existsSync } from "node:fs";
import type { FoodKey } from "../../src/content/foods.ts";
import { foodOf } from "../../src/content/starter.ts";
import type { Location, Slot } from "../../src/domain/drafts.ts";
import type { SetupEater } from "../../src/domain/plan.ts";
import type { IsoDate } from "../../src/lib/dates.ts";
import type { Food, Who } from "./fill.ts";
import type { Client } from "./local.ts";

const SCHOOL_DAYS = [1, 2, 3, 4, 5]; // 1 = Monday
export const LUNCH_AT_SCHOOL: SetupEater["usuallyAway"] = SCHOOL_DAYS.map(
  (weekday) => ({ weekday, slot: "lunch", estimate: null }),
);

/** School lunch is no news on Meals. Dinner in two days is: one adult is out. */
export function isOutAtHome(
  who: Who,
  day: number,
  date: IsoDate,
  slot: Slot,
): boolean {
  if (who === "teen")
    return (
      slot === "lunch" &&
      SCHOOL_DAYS.includes(new Date(`${date}T00:00:00Z`).getUTCDay())
    );
  return who === "adult2" && slot === "dinner" && day === 2;
}

/**
 * Grams. Part of what the next days need is here, the rest has to be bought. Butter, soy sauce and peanut butter are nearly used up.
 * The jars at the end are there so that the first shopping list is not full of spices.
 */
const KITCHEN: [food: FoodKey, grams: number, location?: Location][] = [
  ["eggs", 500],
  ["milk", 1000],
  ["greekYogurt", 450],
  ["cheddar", 200],
  ["ham", 225],
  ["butter", 60],
  ["carrots", 900],
  ["lemon", 290],
  ["apples", 800],
  ["mayonnaise", 200],
  ["chickenThighs", 700, "freezer"],
  ["frozenPeas", 450],
  ["frozenCorn", 300],
  ["wholeWheatBread", 340],
  ["potatoes", 1250],
  ["onions", 490],
  ["garlic", 50],
  ["rice", 900],
  ["pasta", 450],
  ["oats", 800],
  ["flour", 1200],
  ["blackBeans", 850],
  ["dicedTomatoes", 822],
  ["oliveOil", 300],
  ["soySauce", 40],
  ["peanutButter", 50],
  ["canolaOil", 700],
  ["mustard", 170],
  ["sugar", 900],
  ["honey", 250],
  ["bakingPowder", 120],
  ["salt", 400],
  ["blackPepper", 40],
  ["paprika", 30],
  ["cumin", 25],
  ["chiliPowder", 50],
  ["cinnamon", 30],
  ["thyme", 10],
];
export const homeKitchen = (idOf: (name: string) => string): Food["atHome"] =>
  KITCHEN.map(([food, grams, location = foodOf(food).location]) => [
    idOf(`food:${food}`),
    location,
    grams,
  ]);

/** Where such a household buys what, so that the first list has more than one shop. */
const SHOP_OF: Record<string, string> = {
  produce: "Whole Foods",
  meat_fish: "Costco",
  dairy_eggs: "Trader Joe's",
  bakery: "Trader Joe's",
  frozen: "Trader Joe's",
  dry_goods: "Safeway",
  canned: "Safeway",
  spices_sauces: "Safeway",
};
export async function usualShops(client: Client) {
  const [stores, foods] = await Promise.all([
    client.from("stores").select("id, name").throwOnError(),
    client.from("products").select("id, aisle").throwOnError(),
  ]);
  const idOf = new Map(stores.data.map(({ id, name }) => [name, id]));
  await client
    .from("product_stores")
    .insert(
      foods.data.flatMap(({ id, aisle }) => {
        const store_id = idOf.get(SHOP_OF[aisle] ?? "");
        return store_id ? [{ product_id: id, store_id }] : [];
      }),
    )
    .throwOnError();
}

/** DEMO_NAMES="Ann, Ben, Cleo" in .env.demo, or nothing. */
export function demoNames(): string[] {
  if (existsSync(".env.demo")) process.loadEnvFile(".env.demo");
  return (process.env.DEMO_NAMES ?? "").split(",").map((name) => name.trim());
}

/** Also for a household that was filled before the names were written down. Whoever has another name by now keeps it. */
export async function nameThem(client: Client, neutral: string[]) {
  for (const [i, name] of demoNames().entries()) {
    const before = neutral[i];
    if (!name || !before) continue;
    await client
      .from("eaters")
      .update({ name: name.slice(0, 40) })
      .eq("name", before)
      .throwOnError();
  }
}

/** Setup is as old as the first planned day: school lunches of the past days are no news either, and Nutrition needs a target to guess them. */
export async function setUpSince(client: Client, from: IsoDate) {
  for (const table of ["usual_meals", "eater_targets"] as const)
    await client
      .from(table)
      .update({ effective_from: from })
      .gt("effective_from", from)
      .throwOnError();
}
