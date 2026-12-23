// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, test, vi } from "vitest";
import { guessMeal } from "@/domain/plan";
import { Dish, findDish, KINDS, portionOf, splitMeal } from "./match-dish";
import {
  guessName,
  guessTyped,
  readTypedMeal,
  type TypedFood,
} from "./typed-meal";

/** The real table, so that a dish renamed there is noticed here. */
const folder = "supabase/migrations";
const file = readdirSync(folder).find((f) =>
  f.endsWith("_reference_foods.sql"),
);
const dishes = [
  ...readFileSync(`${folder}/${file}`, "utf8").matchAll(
    /^ *\(\d+, '((?:[^']|'')+)', 'prepared', '(?:[^']|'')*', ([\d.]+), ([\d.]+),.*'(\[.*\])'\)/gm,
  ),
].map(([, name = "", kcal, protein, measures = "[]"]) =>
  Dish.parse({
    name: name.replaceAll("''", "'"),
    kcal: Number(kcal),
    protein_g: Number(protein),
    measures: JSON.parse(measures),
  }),
);
const food = (
  name: string,
  count = 1,
  size: TypedFood["size"] = "not_said",
): TypedFood => ({ name, count, size });
const normal = guessMeal(
  "normal",
  { kcalMin: 1900, kcalTarget: 2000, kcalMax: 2100, proteinG: 100 },
  "dinner",
  "x",
);

describe("which dish is meant", () => {
  test("the table is there, with a usual amount for every dish", () => {
    expect(dishes.length).toBeGreaterThan(150);
    for (const dish of dishes)
      expect(dish.measures.map((m) => m.unit)).toContain("medium");
    const names = dishes.map((dish) => dish.name);
    for (const name of Object.values(KINDS)) expect(names).toContain(name);
  });
  test.each([
    ["cheeseburger", "Cheeseburger"],
    ["burger", "Hamburger"],
    ["french fries", "French fries, fast food"],
    ["fries", "French fries, restaurant"],
    ["slices of pepperoni pizza", "Pepperoni pizza, restaurant"],
    ["pepperoni pizza", "Pepperoni pizza, restaurant"],
    ["mushroom pizza", "Cheese pizza, restaurant"],
    ["slice of pizza", "Cheese pizza, restaurant"],
    ["spicy chicken burrito", "Chicken burrito with cheese"],
    ["mac and cheese", "Mac and cheese (macaroni)"],
    ["Pad Thai", "Pad thai with chicken"],
    ["pork fajitas", "Beef or pork fajita"],
    ["ham sandwich", "Ham sandwich or sub, restaurant"],
    ["pot stickers", "Fried wontons, dumplings or pot stickers"],
    ["bacon cheeseburger with onions", "Cheeseburger"],
    ["chicken noodle soup", "Chicken noodle soup"],
    ["clam chowder", "Clam chowder, New England"],
    ["garlic naan", "Naan"],
    ["eggs over easy", "Fried egg, restaurant"],
    // the way people type on a phone
    ["cheesburger", "Cheeseburger"],
    ["chiken quesadila", "Chicken quesadilla"],
    ["burrito bowl w chicken no beans", "Chicken burrito bowl with rice"],
    ["pho w/ brisket", "Pho with meat"],
    ["2 hot dogs", "Hot dog in a bun"],
    ["grilled cheese", "Grilled cheese sandwich"],
    ["dbl cheeseburger", "Double cheeseburger, fast food"],
    ["nachos w cheese", "Nachos"],
    ["veggie omlette", "Omelet or scrambled eggs with vegetables"],
  ])("%s", (typed, expected) => {
    expect(findDish(dishes, typed)?.name ?? null).toBe(expected);
  });
  test.each([
    "cheese",
    "beef",
    "broccoli",
    "ice cream sandwich",
    "fried chicken",
    "cobb salad", // the table has it without dressing only
    "poppers", // not peppers
    "scrapple egg",
    "toast",
    "salad",
    "fast food",
    "flumpkin", // no such dish: the table grows
    "flumpkin pie",
    "constructor",
    "",
  ])("nothing rather than something else: %s", (typed) => {
    expect(findDish(dishes, typed)).toBeNull();
  });
});

describe("what counts", () => {
  const guess = (...foods: TypedFood[]) =>
    guessTyped("What was typed", foods, dishes, normal);
  test("pieces are counted, whole things are multiplied", () => {
    const one = guess(food("chicken nuggets", 6));
    const two = guess(food("chicken nuggets", 12));
    expect(one).toMatchObject({ source: "description", missingCount: 0 });
    // 6 pieces of 16 g, not 6 helpings of 80 g
    expect(one?.kcal).toBeLessThan(350);
    expect(two?.kcal).toBeGreaterThan((one?.kcal ?? 0) * 1.9);
    const slice = guess(food("slice of pizza"))?.kcal ?? 0;
    expect(guess(food("pizza"))?.kcal).toBeGreaterThan(slice * 1.9);
    const roll = guess(food("california roll"))?.kcal ?? 0;
    expect(guess(food("california rolls", 2))?.kcal).toBeGreaterThan(
      roll * 1.9,
    );
  });
  test.each([
    // typed, at least, at most
    ["3 scrambled eggs", 200, 350],
    ["1 scrambled egg", 60, 130],
    ["2 omelets", 350, 600],
    ["scrambled eggs", 150, 300],
    ["1 egg scramble", 150, 300],
    ["2 breadsticks", 200, 450],
    ["10 wings", 450, 900],
    ["10 buffalo wings", 600, 1200],
    ["3 slices cheese pizza", 650, 1100],
    ["6 nuggets", 200, 400],
    ["3 pancakes", 300, 600],
    ["2 tacos", 400, 700],
  ])("a count is about pieces: %s", (typed, low, high) => {
    const kcal = guess(...splitMeal(typed))?.kcal ?? 0;
    expect(kcal).toBeGreaterThanOrEqual(low);
    expect(kcal).toBeLessThanOrEqual(high);
  });
  test("several of something, nobody says how many: no guess from one of them", () => {
    for (const typed of ["chicken fajitas", "tacos", "burgers"])
      expect(portionOf(dishes, food(typed)), typed).toBeNull();
    for (const typed of [
      "chicken fajita",
      "a taco",
      "nachos",
      "fries",
      "mashed potatos",
      "wings",
    ])
      expect(portionOf(dishes, food(typed)), typed).not.toBeNull();
    expect(portionOf(dishes, food("tacos", 3))).not.toBeNull();
    expect(portionOf(dishes, food("tacos", 1, "large"))).not.toBeNull();
  });
  test("an unknown food: the normal meal if that is more, otherwise at least what is known", () => {
    expect(guess(food("flumpkin"))).toEqual({
      ...normal,
      name: "What was typed",
    });
    expect(guess(food("soft pretzel"), food("flumpkin"))).toMatchObject({
      source: "size",
    });
    expect(guess(food("cheeseburger", 2), food("flumpkin"))).toMatchObject({
      source: "description",
      missingCount: 1,
    });
    expect(guessTyped("x", [food("flumpkin")], dishes, null)).toBeNull();
  });
  test("a typo is not a meal of 20,000", () => {
    expect(guess(food("cheeseburger", 50))).toMatchObject({ source: "size" });
  });
});

describe("words -> foods", () => {
  test("without AI", () => {
    expect(splitMeal("2 tacos, large fries and a coke")).toEqual([
      food("tacos", 2),
      food("fries", 1, "large"),
      food("coke"),
    ]);
    expect(splitMeal("Mac and cheese with a small salad")).toEqual([
      food("Mac and cheese"),
      food("salad", 1, "small"),
    ]);
    expect(splitMeal("half a burrito with cheese")).toEqual([
      food("burrito with cheese", 0.5),
    ]);
    expect(splitMeal("lg fries n 2 hot dogs w coleslaw")).toEqual([
      food("fries", 1, "large"),
      food("hot dogs", 2),
      food("coleslaw"),
    ]);
    // A length or a weight is no count.
    expect(
      splitMeal("6 in turkey sub, 12 oz steak, french toast 3 pc"),
    ).toEqual([food("turkey sub"), food("steak"), food("french toast", 3)]);
    expect(splitMeal("beef n brocoli, bacon egg n cheese biscuit")).toEqual([
      food("beef and brocoli"),
      food("bacon egg and cheese biscuit"),
    ]);
    expect(splitMeal("taco x2, pierogi like 6")).toEqual([
      food("taco", 2),
      food("pierogi", 6),
    ]);
    expect(splitMeal("kung pao chicken w white rice")).toEqual([
      food("kung pao chicken"),
      food("white rice"),
    ]);
    expect(splitMeal(" , and ")).toEqual([]);
  });
  afterEach(() => vi.unstubAllGlobals());
  test("AI reads them; anything that goes wrong there is not noticed", async () => {
    const answers = (make: () => Response | Promise<Response>) =>
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => make()),
      );
    answers(() => Response.json({ ok: true, foods: [food("taco", 2)] }));
    expect(await readTypedMeal("dos tacos")).toEqual([food("taco", 2)]);
    // Fixed samples of the local stack are marked where their numbers stand.
    answers(() =>
      Response.json({ ok: true, foods: [food("taco", 2)], isSample: true }),
    );
    const samples = await readTypedMeal("soup");
    expect(samples).toEqual([{ ...food("taco", 2), isSample: true }]);
    expect(guessName(" soup ", samples)).toBe("soup (sample)");
    expect(guessName(" soup ", [food("soup")])).toBe("soup");
    expect(guessName("  ", samples)).toBe("");
    const bySplitting = [food("tacos", 2)];
    for (const wrong of [
      () => Response.json({ ok: false, code: "config" }),
      () => Response.json({ ok: true, foods: [{ name: 1 }] }),
      () => new Response("<html>", { status: 502 }),
      () => Promise.reject(new TypeError("Failed to fetch")),
    ]) {
      answers(wrong);
      expect(await readTypedMeal("2 tacos")).toEqual(bySplitting);
    }
  });
});
