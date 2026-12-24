import { expect, test } from "vitest";
import {
  type AmountLine,
  amountsPerStep,
  lineAmount,
  lineText,
  stepToday,
} from "./amounts";

const line = (
  name: string,
  quantity: number | null,
  unit: AmountLine["unit"],
  factor: number,
  part = "Main",
  grams: number | null = 100,
): AmountLine => ({ name, part, quantity, unit, grams, factor });

test("an ingredient without a number has an empty or a one-word amount", () => {
  expect(
    lineAmount(line("Salt", null, "to_taste", 2, "Main", null), null),
  ).toBe("");
  expect(lineAmount(line("Salt", null, "pinch", 2, "Main", null), null)).toBe(
    "pinch",
  );
  expect(lineAmount(line("Rice", null, "cup", 2), null)).toBe("200 g");
});

test("a long unit stands with the food", () => {
  expect(lineText(line("Fresh basil", 1, "handful", 1.6), null)).toEqual({
    amount: "2",
    name: "handfuls of fresh basil",
  });
  expect(lineText(line("Garlic", 2, "clove", 1), null)).toEqual({
    amount: "2 cloves",
    name: "Garlic",
  });
});

test.each([
  ["Red bell peppers", 1, "piece", 1, "1", "Red bell pepper"],
  ["Onions", 1, "piece", 0.5, "½", "Onion"],
  ["Onions", 1, "piece", 1.5, "1½", "Onions"],
  ["Eggs", 2, "piece", 0.6, "1", "Egg"],
  ["Bay leaves (dried)", 1, "piece", 1, "1", "Bay leaf (dried)"],
  ["Asparagus", 1, "piece", 1, "1", "Asparagus"],
  ["Cookies", 1, "piece", 1, "1", "Cookie"],
  ["Cherries", 1, "piece", 1, "1", "Cherry"],
  ["Carrots", 100, "g", 1, "100 g", "Carrots"],
  ["Canned black beans", 1, "can", 2, "2 cans", "Black beans"],
  ["Canned black beans", 200, "g", 1, "200 g", "Canned black beans"],
] as const)(
  "the list says it as people do: %s, %s %s times %s",
  (name, quantity, unit, factor, amount, text) => {
    expect(lineText(line(name, quantity, unit, factor), null)).toEqual({
      amount,
      name: text,
    });
  },
);

const lemonChicken = [
  line("Chicken breast", 600, "g", 1.5, "Chicken", 600),
  line("Olive oil", 30, "g", 1.5, "Chicken", 30),
  line("Lemon", 1, "piece", 1.5, "Chicken", 100),
  line("Jasmine rice", 340, "g", 2, "Rice", 340),
  line("Broccoli", 440, "g", 1, "Broccoli", 440),
  line("Butter", 50, "g", 1, "Broccoli", 50),
];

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
      null,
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
      null,
    ),
  ).toEqual(["1 tbsp olive oil"]);
  expect(
    amountsPerStep([{ title: null, text: "Heat the oil." }], lines, null),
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
      null,
    ),
  ).toEqual(["1 cup chicken broth", "600 g chicken breast"]);
});

test("in pounds and ounces the list, the step and the line below it agree", () => {
  const text = "Fry 600 g chicken in the oil. Add 1 lemon.";
  const [chicken] = lemonChicken;
  if (!chicken) throw new Error("no chicken");
  expect(lineText(chicken, "us").amount).toBe("2 lb");
  expect(stepToday(text, lemonChicken, "us").text).toBe(
    "Fry 2 lb chicken in the oil. Add 1½ lemons.",
  );
  expect(
    amountsPerStep(
      [{ title: null, text: "Rinse the rice." }],
      lemonChicken,
      "us",
    ),
  ).toEqual(["1.5 lb jasmine rice"]);
  // An amount that nobody understands stays that of the recipe, but not in grams.
  expect(stepToday("Add the 400 g can.", lemonChicken, "us")).toEqual({
    text: "Add the 14 oz can.",
    isAsWritten: true,
  });
});
