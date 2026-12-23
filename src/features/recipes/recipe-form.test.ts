import { expect, test } from "vitest";
import { minutesIn, parseLine } from "./amounts";
import {
  addLine,
  amountQuestion,
  changeLine,
  changePart,
  closeLine,
  emptyRecipe,
  type FormFood,
  type FormIngredient,
  foodNamed,
  foodsFor,
  foodsLike,
  forEditing,
  formIngredient,
  gramsOf,
  missingIn,
  type RecipeForm,
  roleOf,
  stepsFollow,
  takeTyped,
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
  ["can of 7 up", null, "to_taste", "Can of 7 up", null],
  ["200 g", 200, "g", "", null],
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
    amountOpen: false,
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

test("a part added by hand gets its role from its name; every other part keeps its own", () => {
  const form = withLines("Chicken curry with rice");
  const [main] = form.components;
  if (!main) throw new Error("no part");
  const { isAdded: _, ...saved } = main;
  const roles = (...components: RecipeForm["components"]) =>
    toRecipe({ ...form, components }).recipe.components.map(({ role }) => role);
  const side = { ...main, id: crypto.randomUUID(), name: "Rice" };
  expect(roles(main, side)).toEqual(["mixed", "carb"]);
  expect(
    roles(
      { ...saved, name: "Chickpea salad" },
      { ...saved, id: side.id, name: "Yogurt", role: "protein" },
    ),
  ).toEqual(["mixed", "protein"]);
});

test.each([
  ["veg", "Green salad, Cucumber sticks, Berries, Avocado, Beans"],
  ["sauce", "Garlic yogurt sauce, Sour cream, Salsa"],
  ["carb", "Mashed potatoes, Rice noodles, Toasted oats, Pierogi, Tortillas"],
  ["protein", "Meat sauce, Goat cheese, Boiled eggs, Cod, Kielbasa"],
  ["mixed", "Beef and bean stew, Pork and rice, Soup, Something else"],
])("the role %s", (role, names) => {
  for (const name of names.split(", "))
    expect(`${name}: ${roleOf(name)}`).toBe(`${name}: ${role}`);
});

test("the same new food in two parts is one food", () => {
  const form = withLines("Noodles");
  const [part] = form.components;
  if (!part) throw new Error("no part");
  const add = (to: RecipeForm, id: string) =>
    changePart(to, id, (old) =>
      addLine(old, parseLine("1 tbsp sesame oil"), foodsFor([], to)),
    );
  const side = { ...part, id: crypto.randomUUID(), ingredients: [] };
  const both = add(
    add({ ...form, components: [...form.components, side] }, part.id),
    side.id,
  );
  const names = toRecipe(both).newFoods.map(({ name }) => name);
  expect(names).toEqual(["Onions", "Sesame oil"]);
});

test("too much text or too large a number can still be saved", () => {
  const form = emptyRecipe(crypto.randomUUID(), "x".repeat(500));
  const [part] = form.components;
  if (!part) throw new Error("no part");
  const { recipe } = toRecipe(
    changePart(form, part.id, (old) =>
      addLine(
        old,
        parseLine(`999999999 g ${"y".repeat(300)}, ${"z".repeat(300)}`),
        [],
      ),
    ),
  );
  expect(recipe.components[0]?.ingredients[0]).toMatchObject({
    quantity: 20000,
    grams: 20000,
    preparation: "z".repeat(120),
  });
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

test("one lemon is the saved food Lemons, and never a second food", () => {
  const foods = ["Lemons", "Tomatoes", "Onion", "Onions", "Berries"].map(
    (name) => ({ ...foodNamed(name, []), isNew: false }),
  );
  const found = (name: string) => foodNamed(name, foods);
  expect(
    ["lemon", "Tomato", "onion", "onions", "berry"].map((n) => found(n).name),
  ).toEqual(["Lemons", "Tomatoes", "Onion", "Onions", "Berries"]);
  expect(found("Lemonade")).toMatchObject({ name: "Lemonade", isNew: true });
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

test("an amount without a food adds nothing", () => {
  const [part] = emptyRecipe("x").components;
  if (!part) throw new Error("no part");
  expect(addLine(part, parseLine("200 g"), [])).toBe(part);
});

test("a changed line: the grams follow, the question is answered", () => {
  const onions = formIngredient({
    food: food("Onions"),
    quantity: 2,
    unit: "piece",
    gramsPerUnit: 150,
    question: "How many?",
  });
  const three = changeLine(onions, { quantity: 3 });
  expect(three).toMatchObject({ grams: 450, question: null, key: onions.key });
  // Emptied while typing, then filled again: the guess is still known.
  const again = changeLine(changeLine(onions, { quantity: null }), {
    quantity: 4,
  });
  expect(again.grams).toBe(600);
  expect(changeLine(three, { gramsPerUnit: 120 }).grams).toBe(360);
  // 150 g was one onion, not one clove and not one leek.
  expect(changeLine(three, { unit: "clove" }).grams).toBe(15);
  expect(changeLine(three, { food: food("Leeks") }).grams).toBe(300);
});

test("keeping the food as it was read answers the question and changes nothing else", () => {
  const rice = formIngredient({
    food: food("Long grain rice", { isNew: true }),
    quantity: 1,
    unit: "cup",
    question: "Which one?",
    source: "1 cup long-grain rice",
    similar: [food("Rice")],
  });
  expect(changeLine(rice, {})).toEqual({ ...rice, question: null });
});

test("only an amount answers how many", () => {
  const skyr = food("Skyr");
  const line = formIngredient({
    food: food("Plain skyr", { isNew: true }),
    quantity: null,
    unit: "piece",
    question: "How many?",
    similar: [skyr],
  });
  expect(changeLine(line, { food: skyr }).question).toBe("How many?");
  expect(changeLine(line, { preparation: "cold" }).question).toBe("How many?");
  expect(changeLine(line, { unit: "cup" }).question).toBe("How many?");
  expect(changeLine(line, { quantity: 2 }).question).toBeNull();
  expect(
    changeLine(line, { unit: "to_taste", quantity: null }).question,
  ).toBeNull();
});

test("a step follows the amount of its ingredient, not another food", () => {
  const empty = emptyRecipe(crypto.randomUUID(), "Rice");
  const rice = formIngredient({
    food: food("Rice"),
    quantity: 300,
    unit: "g",
  });
  const now = (line: FormIngredient): RecipeForm => ({
    ...empty,
    components: empty.components.map((part) => ({
      ...part,
      ingredients: [line],
    })),
    steps: [{ key: "a", title: null, text: "Rinse 300 g rice.", minutes: 12 }],
  });
  const textAfter = (change: Parameters<typeof changeLine>[1]) =>
    stepsFollow(now(changeLine(rice, change)), rice).steps[0]?.text;
  expect(textAfter({ quantity: 600 })).toBe("Rinse 600 g rice.");
  expect(textAfter({ quantity: 2, unit: "cup" })).toBe("Rinse 2 cups rice.");
  expect(textAfter({ preparation: "rinsed" })).toBe("Rinse 300 g rice.");
  expect(textAfter({ unit: "to_taste", quantity: null })).toBe(
    "Rinse 300 g rice.",
  );
  expect(textAfter({ food: food("Quinoa"), quantity: 200 })).toBe(
    "Rinse 300 g rice.",
  );
});

test("what is only there to compare is not saved", () => {
  const empty = emptyRecipe(crypto.randomUUID(), "Rice");
  const line = formIngredient({
    food: food("Rice"),
    quantity: 200,
    unit: "g",
    question: "Which one?",
    source: "200 g rice",
    similar: [food("Brown rice")],
  });
  const components = empty.components.map((part) => ({
    ...part,
    ingredients: [line],
  }));
  const saved = toRecipe({ ...empty, components }).recipe.components[0]
    ?.ingredients[0];
  expect(Object.keys(saved ?? {}).sort()).toEqual([
    "amountOpen",
    "grams",
    "gramsSource",
    "optional",
    "preparation",
    "productId",
    "quantity",
    "unit",
  ]);
});

test.each([
  ["How many?", null, true],
  ["How much?", null, true],
  ["Is this right?", null, true],
  ["Is this right?", 200, false],
  // Which pepper, not how much of it.
  ["Which one?", null, false],
  [null, null, false],
])("%s with %s g: saved as open = %s", (question, quantity, isOpen) => {
  const empty = emptyRecipe(crypto.randomUUID(), "Rice");
  const line = formIngredient({
    food: food("Rice"),
    quantity,
    unit: "g",
    question,
  });
  const savedAs = (one: FormIngredient) =>
    toRecipe({
      ...empty,
      components: empty.components.map((part) => ({
        ...part,
        ingredients: [one],
      })),
    }).recipe.components[0]?.ingredients[0]?.amountOpen;
  expect(savedAs(line)).toBe(isOpen);
  // Two answers: a number, or no number on purpose.
  expect(savedAs(changeLine(line, { quantity: 2, unit: "cup" }))).toBe(false);
  expect(savedAs(changeLine(line, { quantity: null, unit: "to_taste" }))).toBe(
    false,
  );
});

test("counted foods are asked for how many, all others for how much", () => {
  const piece = [{ unit: "piece" as const }];
  expect(amountQuestion({ measures: piece, aisle: "other" })).toBe("How many?");
  expect(amountQuestion({ measures: [], aisle: "produce" })).toBe("How many?");
  expect(amountQuestion({ measures: [], aisle: "dry_goods" })).toBe(
    "How much?",
  );
});

test("new words leave the weight of an imported line alone", () => {
  const line = {
    ...formIngredient({ food: food("Rice"), quantity: 1, unit: "cup" }),
    grams: 185,
  };
  expect(changeLine(line, { preparation: "rinsed" }).grams).toBe(185);
});

test("a line that lost its amount is saved as to taste", () => {
  const form = withLines("Rice");
  const [part] = form.components;
  if (!part) throw new Error("no part");
  const { recipe } = toRecipe(
    changePart(form, part.id, (old) => ({
      ...old,
      ingredients: old.ingredients.map((line) =>
        changeLine(line, { quantity: null }),
      ),
    })),
  );
  expect(recipe.components[0]?.ingredients[0]).toMatchObject({
    grams: null,
    quantity: null,
    unit: "to_taste",
  });
});

test.each([
  ["Simmer for 10 to 12 minutes.", 10],
  ["Bake 1 1/2 hours.", 90],
  ["A 5-minute rest", 5],
  ["Add 2 minced onions", null],
  ["Chop the onions", null],
])("the timer of %s", (text, minutes) => {
  expect(minutesIn(text)).toBe(minutes);
});

test("what still stands in a field is taken in as the return key would", () => {
  const rice = food("Rice");
  const form = withLines("Rice with onions");
  const [main] = form.components;
  if (!main) throw new Error("no part");
  const side = { ...main, id: crypto.randomUUID(), name: "", ingredients: [] };
  const typed: RecipeForm = {
    ...form,
    typed: " Boil for 20 minutes. ",
    components: [
      { ...main, typed: "1 tbsp sesame oil" },
      { ...side, typed: "2 tbsp sesame oil, toasted" },
      { ...side, id: crypto.randomUUID(), typed: "200 g" },
    ],
  };
  const taken = takeTyped(typed, [rice]);
  const [first, second, third] = taken.components;
  expect(first?.ingredients.map((line) => line.food.name)).toEqual([
    "Rice",
    "Onions",
    "Sesame oil",
  ]);
  expect(second?.ingredients).toMatchObject([
    { quantity: 2, unit: "tbsp", preparation: "toasted" },
  ]);
  // A new food typed twice is one food.
  expect(second?.ingredients[0]?.food.id).toBe(first?.ingredients[2]?.food.id);
  expect(taken.steps).toMatchObject([
    { text: "Boil for 20 minutes.", minutes: 20 },
  ]);
  // Of what? It stays in its field, and Save asks.
  expect(third?.typed).toBe("200 g");
  expect(missingIn(taken)).toBe("Which food?");
  expect([taken.typed, first?.typed, second?.typed]).toEqual([
    undefined,
    undefined,
    undefined,
  ]);
  // A second tap takes in nothing twice.
  const again = takeTyped(taken, [rice]);
  expect(again.steps).toHaveLength(1);
  expect(again.components.map((part) => part.ingredients.length)).toEqual([
    3, 1, 0,
  ]);
});

test("a first ingredient that is still in its field is enough for Save", () => {
  const form = emptyRecipe(crypto.randomUUID(), "Rice");
  const typing = (typed: string) =>
    missingIn({
      ...form,
      components: form.components.map((part) => ({ ...part, typed })),
    });
  expect(typing("200 g rice")).toBeNull();
  expect(typing("200 g")).toBe("Add an ingredient");
  expect(typing(" ")).toBe("Add an ingredient");
});

test("closing the sheet of a line takes the other food, with the amount and the open question", () => {
  const form = withLines("Rice with onions");
  const [part] = form.components;
  const before = part?.ingredients[0];
  if (!part || !before) throw new Error("no line");
  const barley = food("Barley");
  const close = (change: Partial<FormIngredient>) =>
    closeLine(
      changePart(form, part.id, (old) => ({
        ...old,
        ingredients: old.ingredients.map((line) =>
          line.key === before.key ? { ...line, ...change } : line,
        ),
      })),
      before,
      [barley],
    ).components[0]?.ingredients[0];
  expect(close({ quantity: 300, typed: "barley" })).toMatchObject({
    food: barley,
    quantity: 300,
    grams: 300,
    typed: undefined,
  });
  const open = { quantity: null, unit: "to_taste", grams: null } as const;
  expect(
    close({ ...open, question: "How many?", typed: "barley" }),
  ).toMatchObject({ food: barley, question: "How many?" });
  // Only looking changes nothing.
  expect(closeLine(form, before, [])).toBe(form);
});

test("a side without a name is saved as Side, and has none again in the editor", () => {
  const form = withLines("Rice with onions");
  const [main] = form.components;
  if (!main) throw new Error("no part");
  const side = { ...main, id: crypto.randomUUID() };
  const names = (one: RecipeForm) =>
    toRecipe(one).recipe.components.map(({ name }) => name);
  const both = { ...form, components: [main, side] };
  expect(names(both)).toEqual(["Rice with onions", "Side"]);
  // The empty first part is not saved: what is left is the dish.
  const empty = { ...main, id: crypto.randomUUID(), ingredients: [] };
  expect(names({ ...form, components: [empty, side] })).toEqual([
    "Rice with onions",
  ]);
  const saved = {
    ...both,
    components: [
      { ...main, name: "Rice with onions", isAdded: false },
      { ...side, name: "Side", isAdded: false },
    ],
  };
  const opened = forEditing(saved);
  expect(opened.components.map(({ name }) => name)).toEqual(["", ""]);
  // The pot goes on being called like the dish, and a side that gets its name gets its role.
  const [pot, rest] = opened.components;
  if (!pot || !rest) throw new Error("no parts");
  const renamed = {
    ...opened,
    title: "Fried rice",
    components: [pot, { ...rest, name: "Toast" }],
  };
  expect(toRecipe(renamed).recipe.components).toMatchObject([
    { name: "Fried rice", role: "mixed" },
    { name: "Toast", role: "carb" },
  ]);
  // A name of its own stays.
  const own = { ...saved, components: [{ ...main, name: "Rice" }, side] };
  expect(forEditing(own).components[0]?.name).toBe("Rice");
});
