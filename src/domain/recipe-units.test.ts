import { describe, expect, test } from "vitest";
import { inUnits, readWeight, weightText } from "./recipe-units";
import { scaledText, scaleStepText } from "./step-text";

const us = (text: string) => inUnits(text, "us");
const metric = (text: string) => inUnits(text, "metric");

describe("pounds, ounces and cups", () => {
  test.each([
    ["5 g", "0.2 oz"],
    ["40 g", "1.5 oz"],
    ["45 g", "1.5 oz"],
    ["60 g", "2 oz"],
    ["90 g", "3.25 oz"],
    ["120 g", "4 oz"],
    ["150 g", "5.5 oz"],
    ["200 g", "7 oz"],
    ["225 g", "8 oz"],
    ["300 g", "10.5 oz"],
    ["400 g", "14 oz"],
    ["450 g", "1 lb"],
    ["600 g", "1.3 lb"],
    ["900 g", "2 lb"],
    ["1,360 g", "3 lb"],
    ["0.25 kg", "9 oz"],
    ["1.5 kg", "3.3 lb"],
    ["5 ml", "1 tsp"],
    ["15 ml", "1 tbsp"],
    ["20 ml", "4 tsp"],
    ["50 ml", "3½ tbsp"],
    ["60 ml", "¼ cup"],
    ["100 ml", "3.5 fl oz"],
    ["150 ml", "5 fl oz"],
    ["160 ml", "⅔ cup"],
    ["250 ml", "1 cup"],
    ["400 ml", "1⅔ cups"],
    ["1 l", "4¼ cups"],
    ["2 l", "2 qt"],
  ])("%s is %s", (from, to) => expect(us(from)).toBe(to));

  test("no amount is off by more than the kitchen can bear", () => {
    const grams: Record<string, number> = { oz: 28.35, lb: 453.6 };
    for (let g = 15; g <= 3000; g += 5) {
      const [n = "", unit = ""] = us(`${g} g`).split(" ");
      const shown = Number(n) * (grams[unit] ?? Number.NaN);
      expect(Math.abs(shown - g) / g, `${g} g: ${n} ${unit}`).toBeLessThan(
        0.09,
      );
    }
  });
});

describe("grams", () => {
  test.each([
    ["1 lb", "455 g"],
    ["1.5 lb", "680 g"],
    ["3 lb", "1,360 g"],
    ["5 oz", "140 g"],
    ["½ oz", "14 g"],
    ["8 fl oz", "240 ml"],
    ["1 lb 4 oz", "565 g"],
  ])("%s is %s", (from, to) => expect(metric(from)).toBe(to));
});

test("cups, spoons, pieces and what already fits stay as they are", () => {
  for (const text of ["1½ cups", "2 tbsp", "3 cloves", "2 cans", "4", ""]) {
    expect(us(text)).toBe(text);
    expect(metric(text)).toBe(text);
  }
  expect(us("1 lb 4 oz")).toBe("1 lb 4 oz");
  expect(metric("1,910 g")).toBe("1,910 g");
  expect(inUnits("450 g or 1 lb", null)).toBe("450 g or 1 lb");
});

describe("in a sentence", () => {
  test.each([
    [
      "Fry 450 g ground turkey until it is 165°F inside.",
      "Fry 1 lb ground turkey until it is 165°F inside.",
    ],
    [
      "Spread 90 g cream cheese on it. Top with 225 g salmon.",
      "Spread 3.25 oz cream cheese on it. Top with 8 oz salmon.",
    ],
    [
      "Mash with 100 ml milk and 2 tbsp butter.",
      "Mash with 3.5 fl oz milk and 2 tbsp butter.",
    ],
    ["Boil 2 l water in a 3 l pot.", "Boil 2 qt water in a 3¼ qt pot."],
    ["Add 200-250 g rice.", "Add 7 to 9 oz rice."],
    ["Add 400 to 500 g rice.", "Add 14 oz to 1.1 lb rice."],
    // Said twice: once is enough.
    ["Add 1 lb (450 g) beef.", "Add 1 lb beef."],
    ["Add 450 g (about 1 lb) beef.", "Add 1 lb beef."],
    ["Add 200 g/7 oz pasta.", "Add 7 oz pasta."],
    ["Add 1 cup (240 ml) milk.", "Add 1 cup milk."],
    // The same food as a weight and in cups says more than once.
    ["Add 1 cup (120 g) flour.", "Add 1 cup (4 oz) flour."],
    ["Drain 1 can (400 g) beans.", "Drain 1 can (14 oz) beans."],
    [
      "Duck à l'orange, 5 minutes, 2 cm slices.",
      "Duck à l'orange, 5 minutes, 2 cm slices.",
    ],
  ])("%s", (from, to) => expect(us(from)).toBe(to));

  test.each([
    ["Brown half a pound of beef.", "Brown 225 g of beef."],
    ["Add 1 lb (450 g) beef.", "Add 450 g beef."],
    ["Drain a 15-ounce can.", "Drain a 425 g can."],
    [
      "Pound the meat. Bake at 400°F for 8 minutes.",
      "Pound the meat. Bake at 400°F for 8 minutes.",
    ],
    ["Add 1 cup (8 fl oz) milk.", "Add 1 cup milk."],
  ])("%s", (from, to) => expect(metric(from)).toBe(to));
});

test("a step and its line in the list always say the same", () => {
  for (const grams of [40, 90, 150, 200, 280, 450, 600, 900])
    for (const factor of [1, 0.5, 0.75, 1.25, 1.4, 2]) {
      const line = { name: "rice", quantity: grams, unit: "g" as const };
      const { text } = scaleStepText(`Rinse ${grams} g rice.`, [line], factor);
      const inList = us(scaledText(grams, "g", factor, "rice"));
      expect(us(text)).toBe(`Rinse ${inList} rice.`);
    }
});

test("the weight of a pot, typed as the scale shows it", () => {
  expect(weightText(1050.4, "metric")).toBe("1,050 g");
  expect(weightText(1050.4, "us")).toBe("37 oz");
  for (const [text, units, g] of [
    ["1050", "metric", 1050],
    ["1050 g", "metric", 1050],
    ["1,050 g", "us", 1050],
    ["37", "us", 1049],
    ["37.5 oz", "us", 1063],
    ["2 lb 5 oz", "us", 1049],
    ["2 lb", "metric", 907],
    ["1.2 kg", "metric", 1200],
    ["", "us", null],
    ["pot", "metric", null],
    ["0", "metric", null],
  ] as const)
    expect(readWeight(text, units), text).toBe(g);
});
