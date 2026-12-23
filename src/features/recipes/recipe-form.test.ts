import { expect, test } from "vitest";
import { parseLine } from "./amounts";
import {
  addLine,
  changePart,
  emptyRecipe,
  type FormFood,
  foodsLike,
  formIngredient,
  gramsOf,
  missingIn,
  type RecipeForm,
  roleOf,
  toRecipe,
} from "./recipe-form";

const food = (name: string, more: Partial<FormFood> = {}): FormFood => ({
  id: crypto.randomUUID(),
  name,
  measures: [],
  densityGPerMl: null,
  isNew: false,
  ...more,
});

test.each([
  ["200 g rice", 200, "g", "Rice", null],
  ["2 onions, diced", 2, "piece", "Onions", "diced"],
  ["1 1/2 cups of milk", 1.5, "cup", "Milk", null],
  ["½ tsp salt", 0.5, "tsp", "Salt", null],
  ["salt", null, "to_taste", "Salt", null],
  ["1.25 lb ground beef", 1.25, "lb", "Ground beef", null],
  ["2 garlic cloves", 2, "piece", "Garlic cloves", null],
  ["3 cloves garlic", 3, "clove", "Garlic", null],
])("typed: %s", (text, quantity, unit, name, preparation) => {
  expect(parseLine(text)).toEqual({ quantity, unit, name, preparation });
});

test("grams: weight, saved measure, else a marked guess", () => {
  const egg = food("Eggs", {
    measures: [{ unit: "piece", grams: 50, source: "reference" }],
  });
  expect(gramsOf(egg, 2, "lb")).toEqual({ grams: 907.2, gramsSource: "exact" });
  expect(gramsOf(egg, 3, "piece")).toEqual({
    grams: 150,
    gramsSource: "measure",
  });
  expect(gramsOf(food("Onions"), 2, "piece")).toEqual({
    grams: 200,
    gramsSource: "estimate",
  });
  expect(gramsOf(food("Onions"), 2, "piece", 150)).toEqual({
    grams: 300,
    gramsSource: "estimate",
  });
  expect(gramsOf(food("Stock"), 2, "cup").gramsSource).toBe("estimate");
  expect(gramsOf(food("Oil", { densityGPerMl: 0.92 }), 1, "tbsp")).toEqual({
    grams: 13.8,
    gramsSource: "density",
  });
  expect(gramsOf(food("Salt"), null, "to_taste").grams).toBeNull();
});

const withLines = (title: string): RecipeForm => {
  const form = emptyRecipe(crypto.randomUUID(), title);
  const [part] = form.components;
  if (!part) throw new Error("no part");
  const rice = food("Rice");
  return changePart(form, part.id, (old) =>
    addLine(
      addLine(old, parseLine("200 g rice"), [rice]),
      parseLine("2 onions"),
      [rice],
    ),
  );
};

test("a typed recipe can be saved: new foods come along, the part is named after the dish", () => {
  const form = withLines("Rice with onions");
  expect(missingIn(emptyRecipe("x"))).toBe("Add a title");
  expect(missingIn(emptyRecipe("x", "Rice"))).toBe("Add an ingredient");
  expect(missingIn(form)).toBeNull();
  const { recipe, newFoods } = toRecipe({
    ...form,
    steps: [
      { key: "a", title: null, text: "Cook.", minutes: 10 },
      { key: "b", title: null, text: "  ", minutes: null },
    ],
  });
  expect(newFoods.map(({ name }) => name)).toEqual(["Onions"]);
  expect(newFoods[0]).toMatchObject({
    nutritionSource: "missing",
    per100g: null,
  });
  expect(recipe.components).toHaveLength(1);
  expect(recipe.components[0]).toMatchObject({
    name: "Rice with onions",
    role: "mixed",
  });
  expect(recipe.components[0]?.ingredients[1]).toEqual({
    productId: newFoods[0]?.id,
    grams: 200,
    quantity: 2,
    unit: "piece",
    gramsSource: "estimate",
    preparation: null,
    optional: false,
  });
  expect(recipe.steps).toEqual([{ title: null, text: "Cook.", minutes: 10 }]);
});

test("saving keeps everything the editor does not show", () => {
  const form: RecipeForm = {
    ...withLines("Rice"),
    tags: ["quick"],
    sourceType: "link",
    sourceUrl: "https://example.com/rice",
    sourceSite: "example.com",
    photoId: crypto.randomUUID(),
    statedPerServing: [
      {
        nutrient: "energy",
        amount: 100,
        unit: "kcal",
        printed: "100 kcal",
        qualifier: "exact",
      },
    ],
  };
  const { recipe } = toRecipe(form);
  const { components: _, steps: __, ...shown } = form;
  expect(recipe).toMatchObject(shown);
});

test("typed parts get their place on the plate; an import keeps what it said", () => {
  const form = withLines("Dinner");
  const [part] = form.components;
  if (!part) throw new Error("no part");
  const parts = [
    { ...part, name: "Rice" },
    { ...part, id: crypto.randomUUID(), name: "Chicken" },
  ];
  const roles = (one: RecipeForm) =>
    toRecipe(one).recipe.components.map(({ role }) => role);
  expect(roles({ ...form, components: parts })).toEqual(["carb", "protein"]);
  expect(roles({ ...form, sourceType: "text", components: parts })).toEqual([
    "mixed",
    "mixed",
  ]);
  expect(["Green salad", "Garlic yogurt sauce", "Stew"].map(roleOf)).toEqual([
    "veg",
    "sauce",
    "mixed",
  ]);
});

test("a weighed part forgets its weight when its food changes, not when its name does", () => {
  const form = withLines("Stew");
  const [part] = form.components;
  if (!part) throw new Error("no part");
  const heavy = changePart(form, part.id, (old) => ({
    ...old,
    cookedWeightG: 900,
  }));
  const weightAfter = (change: Parameters<typeof changePart>[2]) =>
    changePart(heavy, part.id, change).components[0]?.cookedWeightG;
  expect(weightAfter((old) => ({ ...old, name: "Pot" }))).toBe(900);
  expect(
    weightAfter((old) => ({
      ...old,
      ingredients: [
        ...old.ingredients,
        formIngredient({ food: food("Peas"), quantity: 100, unit: "g" }),
      ],
    })),
  ).toBeNull();
});

test("saved foods: the start of a word counts, the start of the name first", () => {
  const foods = ["Brown rice", "Rice noodles", "Licorice", "Rice"].map((name) =>
    food(name),
  );
  const names = (text: string) =>
    foodsLike(foods, text).map(({ name }) => name);
  expect(names("ric")).toEqual(["Rice", "Rice noodles", "Brown rice"]);
  expect(names("r")).toEqual([]);
});
