import { expect, test } from "vitest";
import {
  type AmountLine,
  amountsPerStep,
  lineAmount,
  lineText,
  scaledText,
  scaleStep,
} from "./amounts";

const line = (
  name: string,
  quantity: number | null,
  unit: AmountLine["unit"],
  factor: number,
  part = "Main",
  grams: number | null = 100,
): AmountLine => ({ name, part, quantity, unit, grams, factor });

test.each([
  [454, "g", 1, "454 g"], // as written
  [600, "g", 1.37, "820 g"],
  [30, "g", 1.37, "40 g"],
  [2.5, "g", 0.1, "1 g"], // never nothing
  [1, "tbsp", 1.5, "1½ tbsp"],
  [1, "tbsp", 0.5, "1½ tsp"],
  [2, "tsp", 1.37, "2½ tsp"],
  [4, "tsp", 1.6, "2 tbsp"],
  [0.333, "cup", 1, "⅓ cup"],
  [1, "cup", 1.5, "1½ cups"],
  [2, "piece", 1.37, "2½"],
  [3, "clove", 1.37, "4 cloves"],
  [1.25, "lb", 1.37, "1.7 lb"],
  [6, "slice", 1.4, "8 slices"],
] as const)("%s %s times %s is %s", (quantity, unit, factor, text) => {
  expect(scaledText(quantity, unit, factor)).toBe(text);
});

test("an ingredient without a number has an empty or a one-word amount", () => {
  expect(lineAmount(line("Salt", null, "to_taste", 2, "Main", null))).toBe("");
  expect(lineAmount(line("Salt", null, "pinch", 2, "Main", null))).toBe(
    "pinch",
  );
  expect(lineAmount(line("Rice", null, "cup", 2))).toBe("200 g");
});

test("a long unit stands with the food", () => {
  expect(lineText(line("Fresh basil", 1, "handful", 1.6))).toEqual({
    amount: "2",
    name: "handfuls of fresh basil",
  });
  expect(lineText(line("Garlic", 2, "clove", 1))).toEqual({
    amount: "2 cloves",
    name: "Garlic",
  });
});

const lemonChicken = [
  line("Chicken breast", 600, "g", 1.5, "Chicken", 600),
  line("Olive oil", 30, "g", 1.5, "Chicken", 30),
  line("Lemon", 1, "piece", 1.5, "Chicken", 100),
  line("Jasmine rice", 340, "g", 2, "Rice", 340),
  line("Broccoli", 440, "g", 1, "Broccoli", 440),
  line("Butter", 50, "g", 1, "Broccoli", 50),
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
    "a part that is cooked as written",
    "Steam 440 g broccoli for 5 minutes. Toss with 50 g butter.",
    "Steam 440 g broccoli for 5 minutes. Toss with 50 g butter.",
  ],
  [
    "a counted food, and its plural",
    "Squeeze 1 lemon over the chicken. Rest for 2 minutes.",
    "Squeeze 1½ lemons over the chicken. Rest for 2 minutes.",
  ],
  [
    "part of an ingredient",
    "Fry the chicken in 1 tbsp of the oil.",
    "Fry the chicken in 1½ tbsp of the oil.",
  ],
  [
    "ranges and written-out units",
    "Add 2-3 tablespoons olive oil.",
    "Add 3 to 4½ tbsp olive oil.",
  ],
  [
    "times, heat, sizes and counts of something else",
    "Heat the oven to 200 C. Cut the chicken into 4 pieces of 150 g each. Use a 2 l pot. Bake 25-30 minutes, turn 2 times.",
    "Heat the oven to 200 C. Cut the chicken into 4 pieces of 150 g each. Use a 2 l pot. Bake 25-30 minutes, turn 2 times.",
  ],
])("%s", (_name, text, expected) => {
  expect(scaleStep(text, lemonChicken)).toBe(expected);
});

test("the text is untouched when the recipe is cooked as written", () => {
  const text = "Add 1 1/2 cups of water and 2 tablespoons of oil.";
  expect(
    scaleStep(
      text,
      lemonChicken.map((l) => ({ ...l, factor: 1.01 })),
    ),
  ).toBe(text);
});

test("fewer people: one onion instead of two", () => {
  const lines = [
    line("Onions", 2, "piece", 0.5),
    line("Eggs", 8, "piece", 0.5),
  ];
  expect(scaleStep("Chop 2 onions. Beat 8 eggs.", lines)).toBe(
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
  expect(scaleStep(text, [line(name, quantity, "piece", 2)])).toBe(expected);
});

test("a step without amounts lists what it takes, once", () => {
  expect(
    amountsPerStep(
      [
        { title: "Cook the rice", text: "Boil until soft." },
        { title: null, text: "Fry the chicken in the oil." },
        { title: null, text: "Turn the chicken. Add 1 lemon." },
        { title: null, text: "Season with salt and pepper." },
      ],
      [...lemonChicken, line("Bell pepper", 2, "piece", 1)],
    ),
  ).toEqual([
    "680 g jasmine rice",
    "900 g chicken breast, 45 g olive oil",
    "",
    "",
  ]);
});

test("the same oil in two parts goes to the part the step is about", () => {
  const lines = [
    line("Chicken breast", 600, "g", 1, "Chicken"),
    line("Olive oil", 2, "tsp", 1, "Chicken"),
    line("Cucumber", 1, "piece", 1, "Salad"),
    line("Olive oil", 1, "tbsp", 1, "Salad"),
  ];
  expect(
    amountsPerStep(
      [{ title: "Make the salad", text: "Toss with oil." }],
      lines,
    ),
  ).toEqual(["1 tbsp olive oil"]);
  expect(
    amountsPerStep([{ title: null, text: "Heat the oil." }], lines),
  ).toEqual([""]);
});

test("a word that fits two foods is left out", () => {
  const lines = [
    line("Tomatoes", 2, "piece", 1),
    line("Crushed tomatoes, canned", 1, "can", 1),
    line("Chicken broth", 1, "cup", 1),
    line("Chicken breast", 600, "g", 1),
  ];
  expect(
    amountsPerStep(
      [
        { title: null, text: "Add the tomatoes and the chicken broth." },
        { title: null, text: "Add the chicken breast." },
      ],
      lines,
    ),
  ).toEqual(["1 cup chicken broth", "600 g chicken breast"]);
});

test("the same amount of oil in two parts grows with its own part", () => {
  const lines = [
    line("Shrimp", 600, "g", 1, "Shrimp"),
    line("Canola oil", 1, "tbsp", 1, "Shrimp"),
    line("Canola oil", 1, "tbsp", 2, "Vegetables"),
  ];
  expect(
    scaleStep("Heat 1 tbsp canola oil. Stir-fry the vegetables.", lines),
  ).toBe("Heat 2 tbsp canola oil. Stir-fry the vegetables.");
  expect(scaleStep("Fry the shrimp in 1 tbsp canola oil.", lines)).toBe(
    "Fry the shrimp in 1 tbsp canola oil.",
  );
});
