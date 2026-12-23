import { expect, test } from "vitest";
import {
  type AmountLine,
  amountsPerStep,
  lineAmount,
  lineText,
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
