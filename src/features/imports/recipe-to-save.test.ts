// @vitest-environment node
import { expect, test } from "vitest";
import { SaveImportInput } from "@/domain/drafts";
import { changeLine } from "@/features/recipes/recipe-form";
import { ImportDraft } from "./ai/read-photos";
import type { FoodIndex, SavedFood } from "./match-food";
import { reviewDraft } from "./recipe-review";
import { formOf, toSave } from "./recipe-to-save";
import { SAMPLE_ANSWERS } from "./samples";

const saved = (name: string): SavedFood => ({
  id: crypto.randomUUID(),
  name,
  brand: null,
  barcode: null,
  measures: [],
  densityGPerMl: null,
  proteinPer100g: null,
  isStaple: false,
  location: "cupboard",
});
const [read] = ImportDraft.parse(SAMPLE_ANSWERS["read-recipe"]).recipes;
if (!read) throw new Error("No sample recipe");
const source = {
  id: crypto.randomUUID(),
  sourceType: "link" as const,
  sourceUrl: "https://www.example.com/fajitas",
};
const start = (...foods: SavedFood[]) => {
  const index: FoodIndex = {
    foods,
    aliases: new Map(),
    usedBarcodes: new Set(),
  };
  const review = reviewDraft(read.recipe, index, { from: "photo" });
  return { review, form: formOf(review, source) };
};

test("the editor shows questions first and the source", () => {
  const { form } = start(saved("Taco seasoning"));
  expect(form).toMatchObject({
    sourceType: "link",
    sourceSite: "example.com",
    importId: source.id,
  });
  expect(
    form.components[0]?.ingredients.map((l) => [l.food.name, l.question]),
  ).toEqual([
    ["Red bell peppers", "How many?"],
    ["Chicken breast", null],
    ["Onions", null],
    ["Olive oil", null],
    ["Fajita seasoning", null],
  ]);
});

test("Save writes the recipe with all its new foods, and what was found about them", () => {
  const { review, form } = start(saved("Onions"));
  const input = SaveImportInput.parse(toSave([{ review, form }]));
  expect(input.products.map((p) => [p.name, p.nutritionSource])).toEqual([
    ["Red bell peppers", "generic"],
    ["Chicken breast", "generic"],
    ["Olive oil", "generic"],
    ["Fajita seasoning", "missing"],
    ["Flour tortillas", "generic"],
  ]);
  const used = input.recipes.flatMap((r) =>
    r.components.flatMap((c) => c.ingredients),
  );
  expect(used).toHaveLength(6);
  expect(used.map((l) => [l.unit, l.grams])).toEqual([
    ["to_taste", null],
    ["lb", 680.4],
    ["piece", 110],
    ["tbsp", 27],
    ["tbsp", 8],
    ["piece", 392],
  ]);
  expect(input.aliases).toEqual([]);
});

test("another food for a line: the found numbers are not carried over, and a saved one is remembered", () => {
  const mix = saved("Taco mix");
  const { review, form } = start(mix);
  const [part] = form.components;
  if (!part) throw new Error("No part");
  part.ingredients = part.ingredients.map((line) => {
    if (line.food.name === "Fajita seasoning")
      return changeLine(line, { food: { ...mix, isNew: false } });
    if (line.food.name === "Chicken breast")
      return changeLine(line, { food: { ...line.food, name: "Tofu" } });
    return line;
  });
  const input = SaveImportInput.parse(toSave([{ review, form }]));
  expect(input.aliases).toEqual([
    { alias: "fajita seasoning", productId: mix.id },
  ]);
  expect(input.products.find((p) => p.name === "Tofu")).toMatchObject({
    nutritionSource: "missing",
    per100g: null,
  });
});
