import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { signIn as signInAs } from "../tests/support/local";

// Needs the real local stack: an in-process test database has only one connection.
const ROUNDS = 25; // one lucky pass proves little

/** Two adults of the household "phones", each on their own phone. */
const signIn = async (adult: 1 | 2) =>
  (await signInAs("phones", adult)).client as unknown as SupabaseClient;
type Phone = Awaited<ReturnType<typeof signIn>>;

const call = async (phone: Phone, name: string, args: object) =>
  (await phone.rpc(name, args).throwOnError()).data;

/** A dish that takes 100 g of one product per meal. */
async function addDish(phone: Phone, title: string, product: string) {
  const recipe = randomUUID();
  const ingredient = { product_id: product, grams: 100, unit: "g" };
  const main = { name: "Main", role: "protein", cooked_weight_g: 100 };
  await call(phone, "save_recipe", {
    p: {
      id: recipe,
      title,
      servings: 1,
      slots: ["dinner"],
      tags: [],
      steps: [{ title: null, text: "Cook.", minutes: null }],
      components: [{ ...main, ingredients: [ingredient] }],
    },
  });
  const { data } = await phone
    .from("component_nutrition")
    .select("recipe_component_id")
    .eq("recipe_id", recipe)
    .single()
    .throwOnError();
  return { recipe, title, component: data.recipe_component_id };
}
type Dish = Awaited<ReturnType<typeof addDish>>;

function mealOf(dish: Dish, id: string, date: string, eater: string) {
  return {
    id,
    date,
    slot: "dinner",
    status: "planned",
    recipe_id: dish.recipe,
    title: dish.title,
    eaters: [{ eater_id: eater }],
    components: [
      {
        recipe_component_id: dish.component,
        position: 0,
        name: "Main",
        role: "protein",
        batch_factor: 1,
        cooked_g: 100,
        kcal: 100,
        protein_g: 10,
        carbs_g: 10,
        fat_g: 2,
      },
    ],
    portions: [{ position: 0, eater_id: eater, grams: 100 }],
  };
}

let a: Phone;
let b: Phone;
let eater: string;
let chili: Dish;
let stew: Dish;
const product = randomUUID();

test.beforeAll(async () => {
  a = await signIn(1);
  b = await signIn(2);
  const { data } = await a
    .from("eaters")
    .insert({ name: "Two phones" })
    .select("id")
    .single()
    .throwOnError();
  eater = data.id;
  await call(a, "save_product", {
    p: {
      id: product,
      name: `Two phones ${product}`,
      aisle: "other",
      food_group: "other",
      location: "fridge",
      nutrition_source: "missing",
      usable_fraction: 1,
      measures: [],
    },
  });
  chili = await addDish(a, "Two phones: chili", product);
  stew = await addDish(a, "Two phones: stew", product);
});

test.afterAll(async () => {
  const recipes = [chili.recipe, stew.recipe];
  await a.from("eaters").delete().eq("id", eater).throwOnError();
  await a
    .from("planned_meals")
    .delete()
    .in("recipe_id", recipes)
    .throwOnError();
  await a.from("recipes").delete().in("id", recipes).throwOnError();
  await a.from("products").delete().eq("id", product).throwOnError();
});

/** Plans chili with 1000 g in stock, lets both phones act at once, and reads what is left. */
async function round(
  day: number,
  act: (id: string, date: string) => Promise<unknown>[],
) {
  const id = randomUUID();
  // Far in the future: a meal takes nothing from food that was counted after it.
  const date = new Date(Date.UTC(2101, 0, day)).toISOString().slice(0, 10);
  const stock = { product_id: product, location: "fridge", is_rough: false };
  await call(a, "set_stock", { p: [{ ...stock, amount: 1000, unit: "g" }] });
  await call(a, "save_plan", { p_meals: [mealOf(chili, id, date, eater)] });
  const results = await Promise.all(act(id, date));
  const left = await a
    .from("stock_items")
    .select("amount")
    .eq("product_id", product)
    .single()
    .throwOnError();
  const eaten = await a
    .from("intake_meals")
    .select("title")
    .eq("eater_id", eater)
    .eq("date", date)
    .throwOnError();
  return {
    results,
    left: Number(left.data.amount),
    eaten: eaten.data.map((meal) => meal.title),
  };
}

test("both confirm the same meal at once: stock goes down once", async () => {
  for (let day = 1; day <= ROUNDS; day++) {
    const { results, left, eaten } = await round(day, (id, date) =>
      [a, b].map((phone) =>
        call(phone, "confirm_meal", {
          p_meal_id: id,
          p_expected: mealOf(chili, id, date, eater),
        }),
      ),
    );
    expect(results.sort()).toEqual(["already", "confirmed"]);
    expect(left).toBe(900);
    expect(eaten).toEqual([chili.title]);
  }
});

test("one confirms while the other replaces: only one of them wins", async () => {
  for (let day = 101; day <= 100 + ROUNDS; day++) {
    const { results, left, eaten } = await round(day, (id, date) => {
      const p_expected = mealOf(chili, id, date, eater);
      const p_meal = mealOf(stew, id, date, eater);
      const confirm = () =>
        call(a, "confirm_meal", { p_meal_id: id, p_expected });
      const replace = () => call(b, "replace_meal", { p_expected, p_meal });
      // Take turns going first, so that both orders happen.
      if (day % 2) return [confirm(), replace()];
      const replaced = replace();
      return [confirm(), replaced];
    });
    if (results[0] === "confirmed") {
      expect(results[1]).toBe("already_eaten");
      expect(left).toBe(900);
      expect(eaten).toEqual([chili.title]);
    } else {
      expect(results).toEqual(["changed_by_someone_else", "replaced"]);
      expect(left).toBe(1000);
      expect(eaten).toEqual([]);
    }
  }
});
