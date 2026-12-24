import { describe, expect, test } from "vitest";
import { FOOD_KEYS, starterProduct } from "@/content/starter";
import { StockAmount } from "@/domain/drafts";
import { amountText, choicesFor, readAmount, rowText } from "./amounts";
import { afterSet, type StockRow, type StockState, THERE } from "./stock";

const row = (
  name: string,
  food: Partial<StockRow["food"]> = {},
  state: Partial<StockState> = {},
  isLow = false,
): StockRow => ({
  location: "fridge",
  isLow,
  isStale: false,
  food: {
    id: name,
    name,
    aisle: "other",
    foodGroup: "other",
    packG: null,
    pieceG: null,
    densityGPerMl: null,
    ...food,
  },
  state: {
    amount: null,
    unit: null,
    level: null,
    pack_g: null,
    is_rough: true,
    at_least_g: null,
    needs_check: false,
    last_seen_at: "",
    counted_at: "",
    ...state,
  },
});
const g = (amount: number, more: Partial<StockState> = {}) => ({
  amount,
  unit: "g",
  ...more,
});
const MILK = { aisle: "dairy_eggs", packG: 1950, densityGPerMl: 1.03 };
const EGGS = { aisle: "dairy_eggs", packG: 600, pieceG: 50 };
const LEMONS = { aisle: "produce", pieceG: 60 };
const BEANS = { aisle: "canned", packG: 425 };
const BREAD = { aisle: "bakery", packG: 454 };
const PORK = { aisle: "meat_fish" };
const RICE = { aisle: "dry_goods", packG: 2268 };

describe("the left column", () => {
  test.each<[string, StockRow]>([
    // Only a level is known: what that is of the usual pack.
    ["½ gal", row("Milk", MILK, { level: "full" })],
    ["¼ gal", row("Milk", MILK, { level: "half" })],
    ["low", row("Milk", MILK, { level: "low" })],
    ["½ pack", row("Kimchi", {}, { level: "half" })],
    ["1 pack", row("Kimchi", {}, { level: "full" })],
    // Nobody said how much, and there is no pack: the row asks.
    ["", row("Kimchi")],
    ["", row("Kimchi", {}, g(0))],
    // Known.
    ["½ gal", row("Milk", MILK, g(1950))],
    ["12", row("Eggs", EGGS, g(600))],
    ["4", row("Eggs", EGGS, { amount: 4, unit: "piece" })],
    ["2", row("Eggs", EGGS, g(100), true)],
    ["12", row("Eggs", EGGS, { amount: 1, unit: "pack" })],
    ["3 packs", row("Kimchi", {}, { amount: 3, unit: "pack" })],
    ["1 pack", row("Kimchi", {}, { amount: 1.4, unit: "pack" })],
    ["2 cans", row("Beans", BEANS, g(850))],
    ["½ can", row("Beans", BEANS, g(200))],
    ["2 cans", row("Tuna", { aisle: "canned" }, { amount: 2, unit: "pack" })],
    ["1 loaf", row("Rye bread", BREAD, g(454))],
    ["2 loaves", row("Rye bread", { ...BREAD, pieceG: 454 }, g(908))],
    ["½ loaf", row("Rye bread", BREAD, { level: "half" })],
    ["1.5 lb", row("Pork", PORK, g(680))],
    ["1 oz", row("Marjoram", {}, g(10))],
    ["4 oz", row("Rice", RICE, g(100), true)],
    // A guess that the meals used up. The database leaves a little of it.
    ["low", row("Milk", MILK, g(195, { at_least_g: 0 }))],
  ])("%s", (text, food) => expect(amountText(food)).toBe(text));
  test("nobody counts bay leaves", () => {
    const leaves = row("Bay leaves", { packG: 5, pieceG: 0.2 }, g(5));
    expect(amountText(leaves)).toBe("1 pack");
  });
});

test("the name fits the number beside it", () => {
  expect(
    [
      row("Lemons", LEMONS, { amount: 1, unit: "piece" }),
      row("Lemons", LEMONS, g(120)),
      row("Lemons", LEMONS),
      row("Canned black beans", BEANS, g(425)),
      row("Canned black beans", BEANS, { level: "low" }),
      row("Mushrooms", {}, { amount: 1, unit: "pack" }),
      row("Chives", { pieceG: 20, packG: 20 }, { amount: 1, unit: "piece" }),
      row("Cilantro", { pieceG: 60, packG: 60 }, g(120)),
      row("Celery", { pieceG: 454, packG: 454 }, { level: "half" }),
      row("Garlic", { pieceG: 50, packG: 50 }, g(50)),
      row("Green cabbage", { pieceG: 1068 }, { amount: 2, unit: "piece" }),
      row("Ginger", { pieceG: 60, packG: 60 }, g(60)),
      row("Extra firm tofu", { pieceG: 397, packG: 397 }, g(397)),
      row("Rye bread", BREAD, g(908)),
    ].map((food) => `${rowText(food).amount} ${rowText(food).name}`.trim()),
  ).toEqual([
    "1 Lemon",
    "2 Lemons",
    "Lemons",
    "1 can Black beans",
    "low Canned black beans",
    "1 pack Mushrooms",
    "1 bunch Chives",
    // Two do not fit the column. A recipe says it like this, too.
    "2 bunches of cilantro",
    "½ bunch of celery",
    "1 head Garlic",
    "2 heads Green cabbage",
    "1 piece Ginger",
    "1 pack Extra firm tofu",
    "2 loaves Rye bread",
  ]);
});

describe("the sheet", () => {
  const texts = (food: StockRow) => choicesFor(food).choices.map((c) => c.text);
  const asked = (food: StockRow) =>
    choicesFor(food)
      .choices.map(({ text }) =>
        text === choicesFor(food).checked ? `[${text}]` : text,
      )
      .join(", ");
  test.each([
    [row("Milk", MILK, g(1950)), "1 gal, [½ gal], ¼ gal, Almost none, Gone"],
    [row("Milk", MILK), "1 gal, ½ gal, ¼ gal, Almost none, Gone"],
    [
      row("Milk", MILK, { level: "low" }),
      "1 gal, ½ gal, ¼ gal, [Almost none], Gone",
    ],
    [row("Milk", MILK, g(0)), "1 gal, ½ gal, ¼ gal, Almost none, [Gone]"],
    [row("Eggs", EGGS, g(600)), "24, [12], 6, 2, Gone"],
    // Today's amount is always among them, and there are never more than five.
    [row("Eggs", EGGS, g(450)), "12, [9], 6, 2, Gone"],
    [row("Eggs", EGGS, g(1500)), "[30], 24, 12, 6, Gone"],
    [row("Lemons", LEMONS, g(180)), "4, [3], 2, 1, Gone"],
    [row("Beans", BEANS, g(850)), "4 cans, 3 cans, [2 cans], 1 can, Gone"],
    [
      row("Cilantro", { pieceG: 60, packG: 60 }, g(60)),
      "2 bunches, [1 bunch], ½ bunch, Almost none, Gone",
    ],
    [
      row("Green cabbage", { pieceG: 1068 }),
      "2 heads, 1 head, ½ head, Almost none, Gone",
    ],
    [row("Rye bread", BREAD), "2 loaves, 1 loaf, ½ loaf, Almost none, Gone"],
    [row("Pork", PORK), "3 lb, 2 lb, 1 lb, 8 oz, Gone"],
    [row("Pork", PORK, g(680)), "2 lb, [1.5 lb], 1 lb, 8 oz, Gone"],
    [row("Rice", RICE, g(1950)), "5 lb, [4.25 lb], 2.5 lb, Almost none, Gone"],
    [row("Oat milk"), "1 gal, ½ gal, 1 qt, Almost none, Gone"],
    [row("Kimchi"), "2 packs, 1 pack, ½ pack, Almost none, Gone"],
    [
      row("Spinach", { aisle: "produce" }),
      "2 lb, 1 lb, 8 oz, Almost none, Gone",
    ],
  ])("$food.name $state.amount", (food, expected) =>
    expect(asked(food)).toBe(expected),
  );

  test("for every starter food: two to five answers, each of them another one, and each is what the row says after the tap", () => {
    expect(FOOD_KEYS.length).toBeGreaterThan(100);
    for (const key of FOOD_KEYS) {
      const food = starterProduct(key, crypto.randomUUID());
      const { name, packG: pack } = food;
      for (const state of [
        {},
        g(0),
        g(700),
        g(37),
        { level: "half" },
        { level: "low" },
        { amount: 3, unit: "pack" },
        g(pack ?? 500, { at_least_g: (pack ?? 500) / 2 }),
      ]) {
        const now = row(name, food, state);
        const { choices, checked } = choicesFor(now);
        const all = choices.map((c) => c.text);
        const about = `${name} ${JSON.stringify(state)}: ${all}`;
        expect(new Set(all).size, about).toBe(all.length);
        expect(all.length, about).toBeGreaterThan(2);
        expect(all.length, about).toBeLessThan(6);
        if (Object.keys(state).length && amountText(now))
          expect(all, about).toContain(checked);
        for (const { text, amount } of choices) {
          expect(StockAmount.safeParse(amount).success, about).toBe(true);
          const after = { ...now, state: afterSet(now, amount, "") };
          expect(amountText(after), about).toBe(
            { "Almost none": "low", Gone: "" }[text] ?? text,
          );
        }
      }
    }
  });
  test("tapping what is true keeps it to the gram", () => {
    const eggs = choicesFor(row("Eggs", EGGS, g(437)));
    const now = eggs.choices.find(({ text }) => text === eggs.checked);
    expect(now?.amount).toMatchObject({ amount: 437, unit: "g" });
  });
  test("what is looked at is a guess, what is counted is not", () => {
    const rough = (food: StockRow, text: string) =>
      choicesFor(food).choices.find((c) => c.text === text)?.amount.isRough;
    expect(rough(row("Milk", MILK), "¼ gal")).toBe(true);
    expect(rough(row("Eggs", EGGS), "6")).toBe(false);
    expect(rough(row("Beans", BEANS), "2 cans")).toBe(false);
    expect(rough(row("Rye bread", BREAD), "½ loaf")).toBe(true);
    expect(texts(row("Beans", BEANS))).toHaveLength(5);
  });
});

describe("typed", () => {
  const read = (text: string, food: StockRow) => {
    const amount = readAmount(text, food);
    if (!amount) return null;
    expect(amount.isRough).toBe(false);
    return amountText({ ...food, state: afterSet(food, amount, "") });
  };
  test.each([
    ["1.5 lb", row("Pork", PORK), "1.5 lb"],
    ["500 g", row("Pork", PORK), "1.25 lb"],
    ["500g", row("Pork", PORK), "1.25 lb"],
    ["1 1/2 pounds", row("Pork", PORK), "1.5 lb"],
    ["half a gallon", row("Milk", MILK), "½ gal"],
    ["½ gal", row("Milk", MILK), "½ gal"],
    ["1 gallon of milk", row("Milk", MILK), "1 gal"],
    ["16 oz", row("Milk", MILK), "16 fl oz"],
    ["8 fl oz", row("Milk", MILK), "8 fl oz"],
    // Nobody knows the density of a food that was just typed in.
    ["½ gal", row("Oat milk"), "½ gal"],
    ["2 cans", row("Canned black beans", BEANS), "2 cans"],
    ["2 cans black beans", row("Canned black beans", BEANS), "2 cans"],
    ["3", row("Canned black beans", BEANS), "3 cans"],
    ["2 jars", row("Kimchi"), "2 packs"],
    ["2 bunches", row("Cilantro", { pieceG: 60, packG: 60 }), "2 bunches"],
    ["2 heads", row("Green cabbage", { pieceG: 1068 }), "2 heads"],
    ["half", row("Garlic", { pieceG: 50, packG: 50 }), null],
    ["1", row("Garlic", { pieceG: 50, packG: 50 }), "1 head"],
    [
      "2 pieces of ginger",
      row("Ginger", { pieceG: 60, packG: 60 }),
      "2 pieces",
    ],
    ["6", row("Eggs", EGGS), "6"],
    ["a dozen", row("Eggs", EGGS), "12"],
    ["2 dozen eggs", row("Eggs", EGGS), "24"],
    ["three", row("Lemons", LEMONS), "3"],
    ["0", row("Milk", MILK), ""],
  ])("%s", (text, food, expected) => expect(read(text, food)).toBe(expected));

  test("not an amount of this food: nothing is guessed", () => {
    for (const [text, food] of [
      ["2", row("Milk", MILK)], // gallons or cartons?
      ["some", row("Milk", MILK)],
      ["lots of 3", row("Milk", MILK)],
      ["2 lb rice", row("Pork", PORK)],
      ["-3 lb", row("Pork", PORK)],
      ["99999999 lb", row("Pork", PORK)],
      ["1 cup", row("Pork", PORK)],
      ["", row("Pork", PORK)],
    ] as const)
      expect(readAmount(text, food), text).toBeNull();
  });
});

test("the guess that the sheet starts with is the usual pack", () => {
  const milk = row("Milk", MILK);
  expect(amountText({ ...milk, state: afterSet(milk, THERE, "") })).toBe(
    "½ gal",
  );
});
