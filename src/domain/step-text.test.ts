import { expect, test } from "vitest";
import type { Unit } from "./drafts";
import {
  parseNumber,
  scaledText,
  scaleStepText,
  stepWithNewAmount,
} from "./step-text";

type Line = {
  name: string;
  quantity: number | null;
  unit: Unit;
  factor: number;
  part: string;
};
const line = (
  name: string,
  quantity: number | null,
  unit: Unit,
  factor: number,
  part = "Main",
): Line => ({ name, part, quantity, unit, factor });
const scale = (text: string, lines: Line[]) =>
  scaleStepText(text, lines, ({ factor }) => factor);

test.each([
  [454, "g", 1, "454 g"], // as written
  [600, "g", 1.37, "820 g"],
  [1200, "g", 1, "1,200 g"],
  [900, "ml", 1.4, "1,260 ml"],
  [210, "g", 1.5, "315 g"],
  [30, "g", 1.37, "40 g"],
  [2.5, "g", 0.1, "1 g"], // never nothing
  [1, "tbsp", 1.5, "1½ tbsp"],
  [1, "tbsp", 1.75, "1¾ tbsp"],
  [1, "tbsp", 0.5, "1½ tsp"],
  [2, "tsp", 1.37, "2¾ tsp"],
  [4, "tsp", 1.6, "2¼ tbsp"],
  [0.333, "cup", 1, "⅓ cup"],
  [1, "cup", 1.5, "1½ cups"],
  [2, "piece", 1.37, "2½"],
  [3, "piece", 1.5, "5"],
  [3, "clove", 1.37, "4 cloves"],
  [1.25, "lb", 1.37, "1.7 lb"],
  [6, "slice", 1.4, "8 slices"],
] as const)("%s %s times %s is %s", (quantity, unit, factor, text) => {
  expect(scaledText(quantity, unit, factor)).toBe(text);
});

test.each([
  ["1,910", 1910],
  ["12,500", 12500],
  ["1,5", 1.5],
  ["0,125", 0.125],
  ["1910", 1910],
  ["1½", 1.5],
])("%s is read as %d", (text, number) =>
  expect(parseNumber(text)).toBe(number),
);

test("a thousand in a step is found again when the amount changes", () => {
  const stock = line("Vegetable stock", 1200, "ml", 1);
  const text = stepWithNewAmount(
    "Pour in 1,200 ml vegetable stock.",
    [stock],
    stock,
    { quantity: 1500, unit: "ml" },
  );
  expect(text).toBe("Pour in 1,500 ml vegetable stock.");
  expect(scale(text, [{ ...stock, quantity: 1500, factor: 0.5 }]).text).toBe(
    "Pour in 750 ml vegetable stock.",
  );
});

test("nobody cooks one and a half eggs or tortillas", () => {
  expect(scaledText(1, "piece", 1.5, "Eggs")).toBe("2");
  expect(scaledText(2, "piece", 1.3, "Flour tortillas")).toBe("3");
  expect(scaledText(1, "piece", 1.5, "Eggplant")).toBe("1½");
});

const lemonChicken = [
  line("Chicken breast", 600, "g", 1.5, "Chicken"),
  line("Olive oil", 30, "g", 1.5, "Chicken"),
  line("Lemon", 1, "piece", 1.5, "Chicken"),
  line("Jasmine rice", 340, "g", 2, "Rice"),
  line("Broccoli", 440, "g", 1, "Broccoli"),
  line("Butter", 50, "g", 1, "Broccoli"),
];

test.each([
  [
    "each part grows by itself, water follows the rice",
    "Rinse 340 g rice. Add 2 cups of water and bring to a boil. Leave on low heat for 12 minutes.",
    "Rinse 680 g rice. Add 4 cups of water and bring to a boil. Leave on low heat for 12 minutes.",
  ],
  [
    "two foods in one step",
    "Slice 600 g chicken breast into 2 cm strips. Toss with 30 g olive oil, lemon zest and salt.",
    "Slice 900 g chicken breast into 2 cm strips. Toss with 45 g olive oil, lemon zest and salt.",
  ],
  [
    "a part that is cooked as written keeps its words",
    "Steam 440 grams broccoli for 5 minutes. Toss with 50 grams butter.",
    "Steam 440 grams broccoli for 5 minutes. Toss with 50 grams butter.",
  ],
  [
    "a counted food, and its plural",
    "Squeeze 1 lemon over the chicken. Rest for 2 minutes.",
    "Squeeze 1½ lemons over the chicken. Rest for 2 minutes.",
  ],
  [
    "a number in words",
    "Squeeze one lemon over the chicken. Rest half an hour.",
    "Squeeze 1½ lemons over the chicken. Rest half an hour.",
  ],
  [
    "part of an ingredient",
    "Fry the chicken in 1 tbsp of the oil, then add half of the lemon.",
    "Fry the chicken in 1½ tbsp of the oil, then add half of the lemon.",
  ],
  [
    "ranges and written-out units",
    "Add 2-3 tablespoons olive oil.",
    "Add 3 to 4½ tbsp olive oil.",
  ],
  [
    "the same weight said twice",
    "Slice 1.3 lb (600 g) chicken breast.",
    "Slice 2 lb (900 g) chicken breast.",
  ],
  [
    "times, heat, sizes and counts of something else",
    "Heat the oven to 200 C (400°F). Cut the chicken into 4 pieces of 150 g each. Use a 2 l pot and two forks. Bake 25-30 minutes, turn 2 times. Serve on 3 plates.",
    "Heat the oven to 200 C (400°F). Cut the chicken into 4 pieces of 150 g each. Use a 2 l pot and two forks. Bake 25-30 minutes, turn 2 times. Serve on 3 plates.",
  ],
  [
    "a and one that are no amounts",
    "Heat a wide pan. Lay the chicken on one half of a sheet pan. Add a pinch of salt and the juice of one lemon half.",
    "Heat a wide pan. Lay the chicken on one half of a sheet pan. Add a pinch of salt and the juice of one lemon half.",
  ],
])("%s", (_name, text, expected) => {
  expect(scale(text, lemonChicken)).toEqual({ text: expected, unknown: [] });
});

test("the text is untouched when the recipe is cooked as written", () => {
  const text = "Add 1 1/2 cups of water, 2 peppers and 2 tablespoons of oil.";
  expect(scaleStepText(text, lemonChicken, 1.01)).toEqual({
    text,
    unknown: [],
  });
});

test("one factor for the whole dish, fewer people", () => {
  const lines = [line("Onions", 2, "piece", 1), line("Eggs", 8, "piece", 1)];
  expect(scaleStepText("Chop 2 onions. Beat 8 eggs.", lines, 0.5).text).toBe(
    "Chop 1 onion. Beat 4 eggs.",
  );
});

test.each([
  ["Dice 1 red bell pepper.", "Dice 2 red bell peppers.", "Red bell peppers"],
  [
    "Warm 6 flour tortillas in a pan.",
    "Warm 12 flour tortillas in a pan.",
    "Flour tortillas",
  ],
  ["Add 1 bay leaf and stir.", "Add 2 bay leaves and stir.", "Bay leaves"],
  ["Mash 1 avocado, 1 day old.", "Mash 2 avocados, 1 day old.", "Avocado"],
  ["Slice 1 large tomato.", "Slice 2 large tomatoes.", "Tomatoes"],
  ["Juice of 1 lemon", "Juice of 2 lemons", "Lemon"],
])("the right word gets its plural: %s", (text, expected, name) => {
  const quantity = text.includes("6") ? 6 : 1;
  expect(scale(text, [line(name, quantity, "piece", 2)]).text).toBe(expected);
});

test("cans: how many grows, how big does not", () => {
  const lines = [line("Crushed tomatoes", 1, "can", 2)];
  expect(scale("Add 1 can (400 g) crushed tomatoes.", lines).text).toBe(
    "Add 2 cans (400 g) crushed tomatoes.",
  );
  expect(scale("Add a can of tomatoes.", lines).text).toBe(
    "Add 2 cans of tomatoes.",
  );
  expect(scale("Add the 400 g can of tomatoes.", lines).unknown).toEqual([
    "400 g can of tomatoes",
  ]);
});

test.each([
  ["a food that is not in the list", "Dice 2 peppers.", "2 peppers"],
  ["only some of the pieces", "Fry 2 onions in the oil.", "2 onions"],
  ["what comes out of it", "Shape 8 patties.", "8 patties"],
  ["a guess about how many", "Add 2-3 onions.", "2-3 onions"],
  ["cups with one letter", "Stir in 1 c rice.", "1 c rice"],
])("reported, and the step stays as written: %s", (_name, text, amount) => {
  const lines = [
    line("Onions", 3, "piece", 2),
    line("Rice", 300, "g", 2),
    line("Olive oil", 2, "tbsp", 2),
  ];
  const all = `Heat 2 tbsp olive oil. ${text}`;
  expect(scale(all, lines)).toEqual({ text: all, unknown: [amount] });
});

test("the same amount of oil in two parts grows with its own part", () => {
  const lines = [
    line("Shrimp", 600, "g", 1, "Shrimp"),
    line("Canola oil", 1, "tbsp", 1, "Shrimp"),
    line("Canola oil", 1, "tbsp", 2, "Vegetables"),
  ];
  expect(
    scale("Heat 1 tbsp canola oil. Stir-fry the vegetables.", lines).text,
  ).toBe("Heat 2 tbsp canola oil. Stir-fry the vegetables.");
  expect(scale("Fry the shrimp in 1 tbsp canola oil.", lines).text).toBe(
    "Fry the shrimp in 1 tbsp canola oil.",
  );
  // Nothing says which one: no guess.
  expect(scale("Heat 1 tbsp canola oil.", lines).unknown).toEqual([
    "1 tbsp canola oil",
  ]);
});

test("salt in another part does not make the water unclear", () => {
  const lines = [
    ...lemonChicken,
    line("Salt", null, "to_taste", 1.5, "Chicken"),
    line("Salt", null, "to_taste", 2, "Rice"),
  ];
  expect(
    scale("Simmer the rice with half a cup of water and salt.", lines).text,
  ).toBe("Simmer the rice with 1 cup of water and salt.");
});

test("water that belongs to foods that grow differently is not guessed", () => {
  const text = "Boil the rice and the broccoli in 1 l of water.";
  expect(scale(text, lemonChicken)).toEqual({
    text,
    unknown: ["1 l of water"],
  });
});

test.each([
  ["Rinse 300 g rice.", "Rice", 600, "g", "Rinse 600 g rice."],
  ["Rinse 300 g rice.", "Rice", 1.5, "cup", "Rinse 1½ cups rice."],
  ["Dice 1 onion.", "Onions", 2, "piece", "Dice 2 onions."],
  ["Dice one onion.", "Onions", 200, "g", "Dice 200 g onions."],
  // Only part of it, or somebody else's: nobody knows how much of it is meant.
  ["Fry in 1 tbsp of the oil.", "Olive oil", 4, "tbsp", null],
  ["Rinse 200 g rice.", "Rice", 600, "g", null],
  ["Add 300 g beans and simmer for 2 minutes.", "Rice", 600, "g", null],
  // The same oil in two parts, and nothing says which one.
  ["Heat 2 tbsp olive oil.", "Olive oil", 4, "tbsp", null],
  [
    "Heat 2 tbsp olive oil. Dress the salad.",
    "Olive oil",
    4,
    "tbsp",
    "Heat 2 tbsp olive oil. Dress the salad.",
  ],
] as const)(
  "a changed recipe, its step follows: %s",
  (text, name, quantity, unit, expected) => {
    const lines = [
      line("Rice", 300, "g", 1),
      line("Onions", 1, "piece", 1),
      line("Olive oil", 2, "tbsp", 1),
      line("Beans", 300, "g", 1),
      line("Olive oil", 2, "tbsp", 1, "Salad"),
    ];
    const changed = lines.find((one) => one.name === name);
    if (!changed) throw new Error(name);
    expect(stepWithNewAmount(text, lines, changed, { quantity, unit })).toBe(
      expected ?? text,
    );
  },
);
