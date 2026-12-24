import { expect, test } from "vitest";
import {
  besideAmount,
  countText,
  inRow,
  packWord,
  pieceText,
  sizeText,
} from "./size-text";

const pork = {
  label: "Pork tenderloin",
  aisle: "meat_fish",
  packG: null,
  densityGPerMl: null,
};
const yogurt = { ...pork, label: "Greek yogurt", aisle: "dairy_eggs" };
const milk = { ...pork, label: "Whole milk", densityGPerMl: 1.03 };

test.each([
  ["2 lb", pork, 855],
  ["4 oz", pork, 100],
  // Whole packs say their own size, the rest of one is weighed.
  ["32 oz", { ...yogurt, packG: 907 }, 907],
  ["11 oz", { ...yogurt, packG: 907 }, 300],
  ["10 lb", { ...pork, packG: 2268 }, 4536],
  ["4.5 lb", { ...pork, packG: 2268 }, 2000],
  ["½ gal", { ...milk, packG: 1950 }, 1950],
  // The rest of a big one is said in quarters of a gallon.
  ["¼ gal", { ...milk, packG: 1950 }, 975],
  ["¾ gal", { ...milk, packG: 3900 }, 2900],
  ["½ gal", { ...milk, packG: 1950 }, 1700],
  ["12 fl oz", { ...milk, packG: 1950 }, 366],
  ["8 fl oz", milk, 245],
  // Its density is for cups in a recipe. The jar says ounces.
  ["13 oz", { ...milk, label: "Strawberry jam", packG: 370 }, 370],
])("%s", (text, food, g) => expect(sizeText(food, g)).toBe(text));

test("a food that was just typed in has no density: only a liquid is measured as one", () => {
  const typed = (label: string) =>
    sizeText({ label, aisle: "other", packG: null, densityGPerMl: null }, 1892);
  expect(["Oat milk", "Milk 2%", "Olive oil"].map(typed)).toEqual([
    "½ gal",
    "½ gal",
    "½ gal",
  ]);
  for (const label of ["Milk bread", "Sardines in olive oil", "Ice cream"])
    expect(typed(label), label).toBe("4 lb");
});

test("cans and loaves are counted", () => {
  const words = [
    ["canned", "Canned tuna"],
    ["bakery", "Rye bread"],
    ["bakery", "Muffins"],
    ["dry_goods", "Breadcrumbs"],
  ].map(([aisle = "", label = ""]) =>
    packWord({ aisle, label, densityGPerMl: null }),
  );
  expect(words).toEqual(["can", "loaf", "pack", null]);
  // Broth stands next to the cans and comes in cartons.
  expect(
    packWord({ aisle: "canned", label: "Chicken broth", densityGPerMl: 1 }),
  ).toBe(null);
  expect(
    [0.5, 1, 2].map((n) => [countText(n, "can"), countText(n, "loaf")]),
  ).toEqual([
    ["½ can", "½ loaf"],
    ["1 can", "1 loaf"],
    ["2 cans", "2 loaves"],
  ]);
  expect([countText(12, "can"), countText(12, "loaf")]).toEqual([
    "12 cans",
    "12 pk",
  ]);
  expect(besideAmount("Canned black beans", "2 cans")).toBe("Black beans");
  expect(besideAmount("Canned black beans", "low")).toBe("Canned black beans");
});

test("one what? A bunch, a head, a piece. Lemons are only counted", () => {
  const whole = (label: string, pieceG = 60) =>
    pieceText({ label, pieceG, packG: pieceG }, 1);
  expect([
    whole("Cilantro"),
    whole("Celery", 454),
    whole("Garlic", 50),
    whole("Ginger"),
    whole("Extra firm tofu", 397),
    pieceText({ label: "Green cabbage", pieceG: 1068, packG: null }, 2),
    pieceText({ label: "Lemons", pieceG: 97, packG: null }, 1),
    // A clove is no head.
    pieceText({ label: "Garlic", pieceG: 3, packG: null }, 5),
    pieceText({ label: "Eggs", pieceG: 50, packG: 600 }, 12),
  ]).toEqual([
    "1 bunch",
    "1 bunch",
    "1 head",
    "1 piece",
    "1 pack",
    "2 heads",
    "1",
    "5",
    "12",
  ]);
});

test("what does not fit the column goes to the name, as in a recipe", () => {
  expect(inRow("1 bunch", "Cilantro")).toEqual({
    amount: "1 bunch",
    name: "Cilantro",
  });
  expect(inRow("2 bunches", "Cilantro")).toEqual({
    amount: "2",
    name: "bunches of cilantro",
  });
  expect(inRow("2 cans", "Canned black beans").name).toBe("Black beans");
});

test("the rest of a pack is about that much; what is needed is rounded up", () => {
  const pepper = { label: "Black pepper", aisle: "spices_sauces" };
  const say = (packG: number | null, g: number) =>
    sizeText({ ...pepper, packG, densityGPerMl: null }, g);
  expect([say(60, 60), say(60, 30), say(null, 30)]).toEqual([
    "2 oz",
    "1 oz",
    "2 oz",
  ]);
});
