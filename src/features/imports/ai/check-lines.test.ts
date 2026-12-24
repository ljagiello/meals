// @vitest-environment node
import { describe, expect, test } from "vitest";
import type { RecipeIngredientDraft, Unit } from "@/domain/drafts";
import {
  checkAgainst,
  checkAmount,
  checkShared,
  isStated,
  saneWeight,
} from "./check-lines";

const row = (
  originalText: string,
  name: string,
  quantity: number | null,
  unit: Unit,
  over: Partial<RecipeIngredientDraft> = {},
): RecipeIngredientDraft => ({
  originalText,
  name,
  quantity,
  unit,
  aisle: "other",
  state: "unspecified",
  gramsPerUnitEstimate: null,
  preparation: null,
  optional: false,
  unclear: false,
  ...over,
});
type Said = [number | null, Unit];

describe("an answer that says what the line says stays quiet", () => {
  // Lines as recipe sites print them, each with the answers that a careful reader could give.
  test.each<[string, ...Said[]]>([
    ["1 1/2 pounds boneless, skinless chicken thighs", [1.5, "lb"]],
    ["1½ tsp salt", [1.5, "tsp"]],
    ["1/3 cup low-sodium soy sauce", [0.33, "cup"], [0.333, "cup"]],
    ["1/8 tsp nutmeg", [0.13, "tsp"]],
    ["1,000 g potatoes", [1000, "g"], [1, "kg"]],
    ["1,5 kg ziemniaków", [1.5, "kg"]],
    // A weight in brackets is as good as the amount in front of it.
    ["¾ cup all-purpose flour (95 g)", [0.75, "cup"], [95, "g"]],
    ["1 medium carrot (78 g)", [1, "piece"], [78, "g"]],
    ["1 medium yellow onion, diced (about 1 cup)", [1, "piece"], [1, "cup"]],
    ["200g / 7 oz dried pasta", [200, "g"], [7, "oz"]],
    ["1 cup/240ml water", [1, "cup"], [240, "ml"]],
    ["1/2 cup (1 stick) butter", [0.5, "cup"], [1, "piece"], [113, "g"]],
    // Cans and packs
    ["1 (15-ounce) can black beans", [1, "can"], [15, "oz"], [425, "g"]],
    ["2 (15.5-oz.) cans chickpeas", [2, "can"], [31, "oz"]],
    ["1 (28 ounce) can crushed tomatoes", [28, "oz"], [1, "can"], [1, "pack"]],
    ["1 can (14 oz) diced tomatoes", [1, "can"], [14, "oz"]],
    ["1 package (12 oz) frozen peas", [1, "pack"], [12, "oz"]],
    ["1 16-ounce package firm tofu", [16, "oz"], [1, "pack"]],
    ["1 14-oz block tofu", [14, "oz"], [1, "pack"], [1, "piece"]],
    ["1 jar marinara sauce", [1, "pack"], [1, "can"]],
    // The weight of one
    ["2 (6 oz) salmon fillets", [12, "oz"], [2, "piece"]],
    ["4 chicken breasts (6 oz each)", [24, "oz"], [4, "piece"]],
    ["2 chicken breasts (about 1 1/2 pounds)", [1.5, "lb"], [2, "piece"]],
    // Ranges: the lower number is asked for, the higher one stands there too.
    ["4 to 6 cups chicken broth", [4, "cup"], [6, "cup"]],
    ["2-3 cloves garlic, minced", [2, "clove"], [3, "clove"]],
    // Things that are counted
    ["3 plump cloves of garlic", [3, "clove"]],
    ["4 thick slices bacon", [4, "slice"]],
    ["1 head broccoli, cut into florets", [1, "piece"]],
    ["3 stalks celery, chopped", [3, "piece"]],
    ["2 sprigs fresh thyme", [2, "piece"], [null, "to_taste"]],
    ["1 large bunch kale, stems removed", [1, "bunch"]],
    ["a handful of basil leaves", [1, "handful"]],
    ["a dozen eggs", [12, "piece"]],
    ["half a lemon, juiced", [0.5, "piece"]],
    ["juice of one lemon", [1, "piece"]],
    ["Zest and juice of 2 limes", [2, "piece"]],
    ["1-inch piece fresh ginger, grated", [1, "piece"], [null, "to_taste"]],
    // Measures that the app has no word for
    ["1 stick unsalted butter", [8, "tbsp"], [0.5, "cup"], [113, "g"]],
    ["1 quart stock", [4, "cup"], [0.95, "l"], [32, "fl_oz"]],
    ["1 pint heavy cream", [2, "cup"]],
    ["8 oz milk", [8, "fl_oz"], [1, "cup"]],
    // Sums
    ["1 cup + 2 tablespoons milk", [1.125, "cup"], [18, "tbsp"]],
    ["1 pound 4 ounces beef", [20, "oz"], [1.25, "lb"]],
    // No amount
    ["Kosher salt and freshly ground black pepper", [null, "to_taste"]],
    ["Pinch of cayenne", [1, "pinch"], [null, "to_taste"]],
    ["1/4 tsp salt, or to taste", [0.25, "tsp"], [null, "to_taste"]],
    ["1/4 teaspoon each salt and pepper", [0.25, "tsp"]],
    ["Cooking spray", [null, "to_taste"]],
    // Polish
    ["2 łyżki oliwy z oliwek", [2, "tbsp"], [30, "ml"]],
    ["1 łyżeczka soli", [1, "tsp"]],
    ["pół szklanki mleka", [0.5, "glass"], [0.5, "cup"], [125, "ml"]],
    ["3 ząbki czosnku", [3, "clove"]],
    ["20 dag mąki", [200, "g"], [0.2, "kg"]],
    ["1 puszka pomidorów (400 g)", [1, "can"], [400, "g"]],
    ["szczypta soli", [1, "pinch"], [null, "to_taste"]],
    ["sól do smaku", [null, "to_taste"]],
    ["2 cebule", [2, "piece"]],
    ["1 pęczek koperku", [1, "bunch"]],
  ])("%s", (line, ...said) => {
    for (const [quantity, unit] of said)
      expect(isStated({ quantity, unit }, line), `${quantity} ${unit}`).toBe(
        true,
      );
  });
});

describe("an answer that says something else is asked about", () => {
  test.each<[string, ...Said[]]>([
    ["1/4 tsp salt", [500, "g"], [0.25, "cup"], [4, "tsp"], [null, "to_taste"]],
    ["1 lb chicken breast", [10, "g"], [1, "kg"], [10, "lb"]],
    ["1 cup rice", [200, "g"], [2, "cup"], [1, "tbsp"], [1, "pack"]],
    ["1 onion", [2, "piece"], [1, "kg"], [1, "bunch"]],
    ["2 garlic cloves", [2, "piece"], [20, "clove"]],
    ["1 1/2 cups milk", [1, "cup"], [0.5, "cup"]],
    ["salt", [500, "g"], [1, "tsp"]],
    ["2 (6 oz) salmon fillets", [6, "oz"], [2, "lb"]],
    ["2 (28 oz) cans tomatoes", [28, "oz"], [1, "can"]],
    // Code cannot read these lines, but the amount has to stand there all the same.
    ["1/4 teaspoon each salt and pepper", [500, "g"], [0.25, "cup"]],
    ["1-inch piece fresh ginger", [300, "g"], [5, "piece"]],
    ["2 łyżki oliwy", [2, "cup"], [200, "ml"]],
  ])("%s", (line, ...said) => {
    for (const [quantity, unit] of said)
      expect(isStated({ quantity, unit }, line), `${quantity} ${unit}`).toBe(
        false,
      );
  });
  test("the amount of the line stands until somebody answers", () => {
    expect(checkAmount(row("1/4 tsp salt", "salt", 500, "g"))).toMatchObject({
      quantity: 0.25,
      unit: "tsp",
      unclear: true,
    });
    expect(
      checkAmount(
        row("1-inch piece ginger", "ginger", 300, "piece", {
          gramsPerUnitEstimate: 900,
        }),
      ),
    ).toMatchObject({
      quantity: null,
      unit: "to_taste",
      gramsPerUnitEstimate: null,
      unclear: true,
    });
  });
});

describe("one line, two rows", () => {
  const unclear = (rows: RecipeIngredientDraft[], line: string, times = 1) =>
    checkShared(rows, line, times).map((r) => [r.quantity, r.unclear]);
  test("two foods that the line names", () => {
    const line = "Salt and freshly ground black pepper";
    expect(
      unclear(
        [
          row(line, "salt", null, "to_taste"),
          row(line, "black pepper", null, "to_taste"),
        ],
        line,
      ),
    ).toEqual([
      [null, false],
      [null, false],
    ]);
    const polish = "sól i pieprz";
    expect(
      unclear(
        [
          row(polish, "salt", null, "to_taste"),
          row(polish, "black pepper", null, "to_taste"),
        ],
        polish,
      ),
    ).toEqual([
      [null, false],
      [null, false],
    ]);
  });
  test("a food that the line does not name, and the same food twice", () => {
    const line = "1 cup rice";
    expect(
      unclear(
        [row(line, "rice", 1, "cup"), row(line, "peanuts", 1, "cup")],
        line,
      ),
    ).toEqual([
      [1, false],
      [null, true],
    ]);
    const twice = [row(line, "rice", 1, "cup"), row(line, "rice", 1, "cup")];
    expect(unclear(twice, line)).toEqual([
      [1, false],
      [null, true],
    ]);
    // The line itself stands there twice.
    expect(unclear(twice, line, 2)).toEqual([
      [1, false],
      [1, false],
    ]);
  });
});

describe("rows from a text", () => {
  const TEXT = `Rice with chicken
Serves 4
• 1 ½ cups rice
2. 1/4 tsp salt
“2 tbsp” olive oil
4 to 6 chicken thighs,
bone in

For the sauce
1/4 tsp salt
2 łyżki śmietany`;
  const said = (...rows: RecipeIngredientDraft[]) =>
    checkAgainst(TEXT, rows).map((r) => [
      r.originalText,
      r.quantity,
      r.unit,
      r.unclear,
    ]);
  test("copied lines stay quiet, whatever the bullets, quotes and fractions look like", () => {
    const rows = [
      row("1 1/2 cups rice", "rice", 1.5, "cup"),
      row("1/4 tsp salt", "salt", 0.25, "tsp"),
      row("2 tbsp olive oil", "olive oil", 2, "tbsp"),
      row("4 to 6 chicken thighs, bone in", "chicken thighs", 4, "piece"),
      row("¼ tsp salt", "salt", 0.25, "tsp"),
      row("2 łyżki śmietany", "sour cream", 2, "tbsp"),
    ];
    expect(checkAgainst(TEXT, rows)).toEqual(rows);
  });
  test("a line that was never there is replaced by the nearest one", () => {
    expect(
      said(
        row("500 g salt", "salt", 500, "g"),
        row("1/2 cups rice", "rice", 0.5, "cup"), // the 1 is missing
        row("200 g peanuts", "peanuts", 200, "g"),
      ),
    ).toEqual([
      ["1/4 tsp salt", 0.25, "tsp", true],
      ["• 1 ½ cups rice", 1.5, "cup", true],
      ["", null, "to_taste", true],
    ]);
  });
  test("a second food on a line, and an amount that is not the one of the line", () => {
    expect(
      said(
        row("1 1/2 cups rice", "rice", 1.5, "cup"),
        row("1 1/2 cups rice", "peanuts", 1.5, "cup"),
        row("2 tbsp olive oil", "olive oil", 2, "cup"),
      ),
    ).toEqual([
      ["1 1/2 cups rice", 1.5, "cup", false],
      ["1 1/2 cups rice", null, "to_taste", true],
      ["2 tbsp olive oil", 2, "tbsp", true],
    ]);
  });
});

test("what one of them can weigh", () => {
  for (const [unit, grams] of [
    ["piece", 110],
    ["piece", 1],
    ["cup", 30],
    ["cup", 340],
    ["tbsp", 8],
    ["can", 400],
    ["bunch", 60],
    ["pinch", 0.3],
  ] as const)
    expect(saneWeight(unit, grams), `${grams} g per ${unit}`).toBe(grams);
  for (const [unit, grams] of [
    ["piece", 19_000],
    ["piece", 0],
    ["piece", -5],
    ["piece", Number.NaN],
    ["cup", 19_000],
    ["tsp", 200],
    ["clove", 500],
  ] as const)
    expect(saneWeight(unit, grams), `${grams} g per ${unit}`).toBeNull();
});
