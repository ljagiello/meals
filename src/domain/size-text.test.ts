import { expect, test } from "vitest";
import { besideAmount, countText, packWord, sizeText } from "./size-text";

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
  ["4.25 lb", { ...pork, packG: 2268 }, 2000],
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
