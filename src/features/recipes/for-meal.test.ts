import { expect, test } from "vitest";
import { type Need, toBuy } from "@/domain/needs";
import type { PlannedMeal } from "@/features/cook/planned-meal";
import {
  foodRemark,
  forWhom,
  homeSummary,
  mealOfDish,
  sidesOf,
  takesFood,
} from "./for-meal";

const TODAY = "2026-12-24";
const planned = (
  id: string,
  date: string,
  more: Partial<PlannedMeal> = {},
): PlannedMeal => ({
  id,
  date,
  slot: "dinner",
  title: "Dish",
  isCanceled: false,
  isEaten: false,
  leftoverOf: null,
  recipeId: "dish",
  eaterIds: ["one", "two"],
  parts: [],
  sides: [],
  ...more,
});
const idOf = (meals: PlannedMeal[], asked: string | null = null) =>
  mealOfDish(meals, asked, TODAY)?.id;

test("the page is about the asked meal, else tonight's, else the next one to cook", () => {
  const lunch = planned("lunch", TODAY, { slot: "lunch" });
  const tonight = planned("tonight", TODAY);
  const friday = planned("friday", "2026-12-25");
  const sunday = planned("sunday", "2026-12-27");
  expect(idOf([])).toBeUndefined();
  expect(idOf([friday, sunday])).toBe("friday");
  expect(idOf([friday, sunday], "sunday")).toBe("sunday");
  // It got another dish since, or is over.
  expect(idOf([friday, sunday], "gone")).toBe("friday");
  // Tonight's dinner can be cooked from here.
  expect(idOf([lunch, tonight, friday])).toBe("tonight");
  expect(idOf([lunch, friday])).toBe("lunch");
  expect(idOf([{ ...lunch, isEaten: true }, friday])).toBe("friday");
});

test("nothing has to be there for a meal that is eaten, nor for leftovers", () => {
  const glass = {
    eaterId: "one",
    grams: 250,
    food: {
      id: "milk",
      name: "Milk",
      pieceG: null,
      densityGPerMl: null,
      measures: [],
    },
  };
  expect(takesFood(planned("tonight", TODAY))).toBe(true);
  expect(takesFood(planned("tonight", TODAY, { isEaten: true }))).toBe(false);
  expect(takesFood(planned("rest", TODAY, { leftoverOf: "pot" }))).toBe(false);
  expect(
    takesFood(planned("rest", TODAY, { leftoverOf: "pot", sides: [glass] })),
  ).toBe(true);
});

test("leftovers are cooked and bought with the meal before", () => {
  const pot = planned("pot", "2026-12-25");
  const rest = planned("rest", "2026-12-26", {
    slot: "lunch",
    leftoverOf: "pot",
  });
  expect(idOf([pot, rest], "rest")).toBe("pot");
  // The pot is cooked: nothing is needed for the rest any more.
  expect(idOf([{ ...pot, isEaten: true }, rest], "rest")).toBe("rest");
  expect(idOf([rest], "rest")).toBe("rest");
  expect(idOf([rest])).toBeUndefined();
});

test.each([
  [45, null, "45 minutes, for 3"],
  [null, null, "For 3"],
  [45, planned("a", TODAY), "45 minutes, for 3 tonight"],
  [45, planned("a", TODAY, { slot: "lunch" }), "45 minutes, for 3 today"],
  [null, planned("a", "2026-12-26"), "For 3 on Saturday"],
  [45, planned("a", "2026-12-30"), "45 minutes, for 3 on Wednesday"],
  // The Thursday after next Thursday has its number.
  [45, planned("a", "2026-12-31"), "45 minutes, for 3 on Thursday 31"],
])("for whom and when: %s minutes, %o", (minutes, meal, text) => {
  expect(forWhom(minutes, 3, meal, TODAY)).toBe(text);
});

test("what stands beside the plates: each food once, for whom only if it is not for everybody", () => {
  const food = (id: string) => ({
    id,
    name: id,
    pieceG: null,
    densityGPerMl: null,
    measures: [],
  });
  const eaters = ["one", "two", "three"].map((id) => ({ id, name: `N ${id}` }));
  const side = (eaterId: string, id: string, grams: number) => ({
    eaterId,
    grams,
    food: food(id),
  });
  expect(
    sidesOf(
      {
        eaterIds: ["one", "two"],
        sides: [
          side("two", "milk", 250),
          side("one", "bread", 40),
          side("two", "bread", 60),
        ],
      },
      eaters,
    ),
  ).toEqual([
    { food: food("milk"), grams: 250, who: "for N two" },
    { food: food("bread"), grams: 100, who: "" },
  ]);
});

const need = (state: Need["state"], more: Partial<Need> = {}): Need => ({
  productId: "food",
  name: "Food",
  aisle: "other",
  kcal: 100,
  grams: 100,
  isOpen: false,
  isStaple: false,
  isOptional: false,
  isSide: false,
  state,
  ...more,
});
const pinch = { grams: null };
const open = { grams: null, isOpen: true };
const optional = { isOptional: true };

test.each([
  [need("home"), "at home"],
  [need("buy"), "to buy"],
  [need("maybe"), "maybe at home"],
  [need("buy", open), "to buy"],
  [need("maybe", open), "maybe at home"],
  // Salt that nobody wrote down. If the last of it was used up, it is to buy.
  [need("maybe", pinch), undefined],
  [need("buy", pinch), "to buy"],
  // Nobody has to buy it.
  [need("buy", optional), "optional"],
  [need("maybe", optional), "optional"],
  [need("home", optional), "at home"],
])("beside a food: %o", (one, remark) => {
  expect(foodRemark(one)).toBe(remark);
});

test.each<[Need[], string]>([
  [[need("buy"), need("buy"), need("home")], "2 to buy, 1 at home"],
  [
    [need("buy"), need("home"), need("maybe"), need("maybe")],
    "1 to buy, 1 at home, 2 maybe",
  ],
  [[need("home"), need("maybe")], "1 at home, 1 maybe"],
  [[need("buy"), need("maybe")], "1 to buy, 1 maybe at home"],
  [[need("buy")], "1 to buy"],
  [[need("home"), need("maybe", pinch), need("buy", optional)], "All at home"],
  [[need("home"), need("buy", pinch)], "1 to buy, 1 at home"],
  [[], ""],
])("below the title: %#", (needs, text) => {
  expect(homeSummary(needs)).toBe(text);
  // The list of recipes and the rows say the same number.
  const rows = needs.filter((one) => foodRemark(one) === "to buy");
  expect(rows).toHaveLength(toBuy(needs));
});
