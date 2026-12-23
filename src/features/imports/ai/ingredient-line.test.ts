// @vitest-environment node
import { describe, expect, test } from "vitest";
import { type ParsedLine, parseIngredientLine } from "./ingredient-line";

const read = (line: string) => {
  const parsed: ParsedLine | null = parseIngredientLine(line);
  return parsed && [parsed.quantity, parsed.unit, parsed.name];
};

describe("ingredient lines read by code alone", () => {
  test.each([
    ["2 cups flour", [2, "cup", "flour"]],
    ["1½ tsp salt", [1.5, "tsp", "salt"]],
    ["1 1/2 lbs. potatoes, cubed", [1.5, "lb", "potatoes"]],
    ["4 to 6 cups broth", [4, "cup", "broth"]],
    ["3 eggs", [3, "piece", "eggs"]],
    // T and t are two different spoons.
    ["2 T butter", [2, "tbsp", "butter"]],
    ["2 t vanilla", [2, "tsp", "vanilla"]],
    ["8 fl oz milk", [8, "fl_oz", "milk"]],
    ["1 quart stock", [4, "cup", "stock"]],
    ["2 pints cream", [4, "cup", "cream"]],
    ["1 large bunch kale, stems removed", [1, "bunch", "kale"]],
    ["3 stalks celery", [3, "piece", "celery"]],
    ["1 stick unsalted butter, soft", [8, "tbsp", "unsalted butter"]],
    ["half a lemon", [0.5, "piece", "lemon"]],
    ["a handful of basil", [1, "handful", "basil"]],
    ["Pinch of cayenne", [1, "pinch", "cayenne"]],
    ["2 garlic cloves, minced", [2, "clove", "garlic"]],
    [
      "1 tbsp cooking/kosher salt ((for the water))",
      [1, "tbsp", "cooking/kosher salt"],
    ],
    ["Juice of 1 lime", [1, "piece", "lime"]],
    ["▢ 1 cup rice", [1, "cup", "rice"]],
  ])("%s", (line, expected) => {
    expect(read(line)).toEqual(expected);
  });

  test("the name does not end at a comma between two describing words", () => {
    expect(read("1 lb boneless, skinless chicken thighs, trimmed")).toEqual([
      1,
      "lb",
      "boneless skinless chicken thighs",
    ]);
  });

  test("a usual can is a can, any other printed weight counts by its weight", () => {
    for (const line of [
      "2 (15-ounce) cans beans, drained",
      "2 15-oz. cans beans",
      "2 (425 g) cans beans",
    ])
      expect(read(line), line).toEqual([2, "can", "beans"]);
    expect(parseIngredientLine("2 15-oz. cans beans")?.printed).toEqual({
      quantity: 30,
      unit: "oz",
    });
    expect(read("1 (28 ounce) can tomatoes")).toEqual([28, "oz", "tomatoes"]);
    expect(read("2 (6 oz) salmon fillets")).toEqual([
      12,
      "oz",
      "salmon fillets",
    ]);
    expect(read("1 16-ounce package tofu")).toEqual([16, "oz", "tofu"]);
  });

  test("the same amount twice counts once, and two amounts are added", () => {
    expect(read("200g / 7 oz pasta")).toEqual([200, "g", "pasta"]);
    expect(read("1 cup/240ml water")).toEqual([1, "cup", "water"]);
    expect(read("1 cup + 2 tablespoons milk")).toEqual([1.125, "cup", "milk"]);
    expect(read("1 tablespoon plus 1 teaspoon oil")).toEqual([
      1.333,
      "tbsp",
      "oil",
    ]);
  });

  test("seasoning needs no amount", () => {
    for (const [line, name] of [
      ["Salt", "Salt"],
      ["Black pepper, to taste", "Black pepper"],
      ["Lime wedges, for serving", "Lime wedges"],
    ] as const)
      expect(read(line), line).toEqual([null, "to_taste", name]);
    expect(read("2 sprigs thyme")).toEqual([null, "to_taste", "fresh thyme"]);
  });

  test.each([
    "1-inch piece ginger",
    "1/4 teaspoon each salt and pepper",
    "a good splash of cream",
    "a few basil leaves",
    "1 pound 4 ounces beef",
    "Rice",
    "2",
    "1/0 cup milk",
    "",
  ])("a person is asked about: %s", (line) => {
    expect(read(line)).toBeNull();
  });
});
