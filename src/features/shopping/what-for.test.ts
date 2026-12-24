import { describe, expect, test } from "vitest";
import type { ForMeal, ShopLine } from "@/domain/shopping";
import { comingMeals, whatForText } from "./what-for";

const THURSDAY = "2026-12-24";
const meal = (dish: string, date: string, more: Partial<ForMeal> = {}) => ({
  mealId: `${dish} ${date}`,
  date,
  slot: "dinner" as const,
  dish,
  canDoWithout: false,
  ...more,
});
const line = (more: Partial<ShopLine>): ShopLine => ({
  id: "a",
  productId: "p",
  label: "Sample",
  aisle: "produce",
  location: "fridge",
  storeId: null,
  source: "plan",
  state: "buy",
  needG: 100,
  boughtG: 0,
  beforeG: 0,
  packG: null,
  pieceG: null,
  densityGPerMl: null,
  note: null,
  checkedAt: null,
  checkedBy: null,
  isNeeded: true,
  amountOpen: false,
  ...more,
});
/** With plain spaces, as it reads. */
const text = (more: Partial<ShopLine>, today = THURSDAY) =>
  whatForText(line(more), today).replaceAll("\u00a0", " ");

const tonight = meal("Tacos", THURSDAY);
const saturday = meal("Chili", "2026-12-26");
const sunday = meal("Curry", "2026-12-27");

describe("the line below an item", () => {
  test("two meals by name, the others as a number", () => {
    expect(text({ meals: [saturday] })).toBe("Chili Sat");
    expect(text({ meals: [tonight, saturday] })).toBe(
      "Tacos tonight, Chili Sat",
    );
    expect(text({ meals: [tonight, saturday, sunday] })).toBe(
      "Tacos tonight, Chili Sat and 1 more",
    );
  });

  test("lunch is today, and the same weekday next week has its date", () => {
    const lunch = meal("Soup", THURSDAY, { slot: "lunch" });
    const nextWeek = meal("Pasta", "2026-12-31");
    expect(text({ meals: [lunch, nextWeek] })).toBe("Soup today, Pasta Thu 31");
    expect(text({ meals: [meal("Pasta", "2026-12-30")] })).toBe("Pasta Wed");
  });

  test("a line breaks between two meals or inside a dish, never before a day", () => {
    const four = [meal("Red Chili", "2026-12-31"), saturday, sunday, tonight];
    expect(whatForText(line({ meals: four }), THURSDAY).split(" ")).toEqual([
      "Red",
      "Chili\u00a0Thu\u00a031,",
      "Chili\u00a0Sat",
      "and\u00a02\u00a0more",
    ]);
  });

  test("fine without it, but only if that is true for all of them", () => {
    const herb = { canDoWithout: true };
    const one = meal("Tacos", THURSDAY, herb);
    const other = meal("Chili", "2026-12-26", herb);
    expect(text({ meals: [one] })).toBe("Tacos tonight, fine without it");
    expect(text({ meals: [one, other] })).toBe(
      "Tacos tonight, Chili Sat, fine without it",
    );
    expect(text({ meals: [one, saturday] })).toBe("Tacos tonight, Chili Sat");
  });

  test("always kept, and no meal needs it", () => {
    const kept = { isStaple: true, meals: [] };
    expect(text({ ...kept, source: "staple" })).toBe("Nearly used up");
    // Salt that is nearly used up, and enough for tonight.
    expect(text(kept)).toBe("Nearly used up");
    expect(text({ ...kept, source: "staple", state: "check" })).toBe(
      "Always kept",
    );
    expect(text({ isStaple: true, meals: [tonight] })).toBe("Tacos tonight");
  });

  test("typed by somebody: no line, unless a meal needs it, too", () => {
    const typed = { source: "manual" as const };
    expect(text({ ...typed, productId: null, meals: [] })).toBe("");
    expect(text({ ...typed, isStaple: true, meals: [] })).toBe("");
    expect(text({ ...typed, meals: [tonight] })).toBe("Tacos tonight");
    expect(text(typed)).toBe(""); // the moment after typing
  });

  test("a list kept overnight does not name the meals of yesterday", () => {
    const kept = line({ meals: [tonight, saturday] });
    expect(comingMeals(kept, "2026-12-25")).toEqual([saturday]);
    expect(text({ meals: [tonight, saturday] }, "2026-12-26")).toBe(
      "Chili tonight",
    );
  });
});
