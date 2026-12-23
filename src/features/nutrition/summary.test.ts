import { expect, test } from "vitest";
import {
  averages,
  coverage,
  coverageLine,
  type Day,
  daysMissingFood,
  type Slot,
  type Source,
  shares,
  usualRange,
} from "./summary";

const day = (more: Partial<Day> = {}): Day => ({
  date: "2026-12-01",
  kcal: 2000,
  proteinG: 100,
  carbsG: 200,
  fatG: 70,
  proteinLow: 100,
  proteinHigh: 100,
  estimated: false,
  atLeast: false,
  fiberPartial: false,
  ...more,
});
const EMPTY = day({
  kcal: null,
  proteinG: null,
  carbsG: null,
  fatG: null,
  atLeast: false,
});

test("a day nobody knows anything about is left out; a day without food is a real zero", () => {
  expect(averages([day({ proteinG: 90 }), EMPTY, day()]).proteinG).toBe(95);
  expect(averages([day({ proteinG: 0, kcal: 0 }), day()])).toMatchObject({
    days: 2,
    proteinG: 50,
    kcal: 1000,
  });
  expect(averages([EMPTY, EMPTY])).toMatchObject({
    days: 0,
    proteinG: null,
    kcal: null,
  });
});

test("carbs and fat need four days that have them", () => {
  const guessed = day({ carbsG: null, fatG: null, estimated: true });
  const three = [day(), day(), day(), guessed, guessed];
  expect(averages(three)).toMatchObject({ carbsG: null, fatG: null });
  // The days without them are not counted as zero either.
  expect(averages([...three, day({ carbsG: 240, fatG: 74 })])).toMatchObject({
    carbsG: 210,
    fatG: 71,
  });
});

test("one day with food without nutrition makes the average at least", () => {
  expect(averages([day(), day({ atLeast: true })]).atLeast).toBe(true);
  expect(averages([day(), day()]).atLeast).toBe(false);
  expect(averages([day(), { ...EMPTY, atLeast: true }]).atLeast).toBe(false);
});

test("food without nutrition counts from 15 g a day, all of it together", () => {
  const rows = (...grams: (number | null)[]) =>
    grams.map((g) => ({ date: "2026-12-01", grams: g }));
  const counts = (...grams: (number | null)[]) =>
    daysMissingFood(rows(...grams)).has("2026-12-01");
  expect(counts()).toBe(false);
  expect(counts(14.9)).toBe(false);
  expect(counts(15)).toBe(true);
  expect(counts(200)).toBe(true);
  // Several small ones: every one is under the limit, together they are not.
  expect(counts(5, 5, 4.9)).toBe(false);
  expect(counts(5, 5, 5)).toBe(true);
  expect(counts(null)).toBe(true);
  // Two days are not added up.
  expect(
    daysMissingFood([...rows(10), { date: "2026-12-02", grams: 10 }]).size,
  ).toBe(0);
});

test("no usual range with fewer than 14 past days", () => {
  const days = Array.from({ length: 13 }, () => day());
  expect(usualRange([...days, EMPTY, EMPTY])).toBeNull();
  expect(usualRange([...days, day()])).toEqual({ low: 100, high: 100 });
});

test("two of three past days are inside the usual range, whatever their order", () => {
  // 101, 102 ... 118: three on each side stay outside, 104 to 115 remain.
  const days = Array.from({ length: 18 }, (_, i) =>
    day({ proteinG: 101 + ((i * 7) % 18) }),
  );
  expect(usualRange(days)).toEqual({ low: 100, high: 115 });
});

test("every meal is counted once", () => {
  const slot = (state: string, more: Partial<Slot> = {}): Slot => ({
    state,
    estimated: false,
    kcal: 500,
    ...more,
  });
  expect(
    coverage([
      slot("assumed"),
      slot("as_planned"),
      slot("assumed", { estimated: true }), // planned without a recipe
      slot("changed"),
      slot("changed", { estimated: true }),
      slot("skipped", { kcal: 0 }),
      slot("elsewhere"),
      slot("away", { estimated: true }),
      slot("away", { kcal: null }),
      slot("unknown", { kcal: null }),
      slot("none", { kcal: null }),
      slot("planned", { kcal: null }),
    ]),
  ).toEqual({ meals: 10, planned: 2, changed: 3, estimated: 3, unknown: 2 });
});

test("the line about the meals is short when all went as planned", () => {
  const none = { changed: 0, estimated: 0, unknown: 0 };
  expect(coverageLine({ meals: 21, planned: 21, ...none })).toBe(
    "21 meals, all as planned.",
  );
  expect(coverageLine({ meals: 1, planned: 1, ...none })).toBe(
    "1 meal, as planned.",
  );
  expect(
    coverageLine({
      meals: 21,
      planned: 15,
      changed: 4,
      estimated: 2,
      unknown: 0,
    }),
  ).toBe("21 meals: 15 as planned, 4 changed, 2 estimated.");
  expect(coverageLine({ meals: 1, planned: 0, ...none, unknown: 1 })).toBe(
    "1 meal: 1 unknown.",
  );
});

const food = (name: string, proteinG: number): Source => ({
  kind: "food",
  name,
  proteinG,
});

test("the five largest foods and the rest add up to 100", () => {
  const parts = shares([
    food("F", 1),
    food("A", 30),
    food("B", 20),
    food("C", 10),
    food("D", 5),
    food("E", 4),
    food("G", 2),
  ]);
  // of 72: 41.67, 27.78, 13.89, 6.94, 5.56 and 4.17. Rounded down that is 96, so the four largest remainders go up.
  expect(parts).toEqual([
    { name: "A", percent: 42 },
    { name: "B", percent: 28 },
    { name: "C", percent: 14 },
    { name: "D", percent: 7 },
    { name: "E", percent: 5 },
    { name: "Everything else", percent: 4 },
  ]);
  expect(parts.reduce((sum, { percent }) => sum + percent, 0)).toBe(100);
});

test("three equal foods, the same food from two shops, guesses, and nothing at all", () => {
  expect(
    shares([food("A", 1), food("B", 1), food("C", 1)]).map((p) => p.percent),
  ).toEqual([34, 33, 33]);
  expect(
    shares([
      food("Eggs", 10),
      { kind: "elsewhere", name: null, proteinG: 15 },
      food("Eggs", 15),
    ]),
  ).toEqual([
    { name: "Eggs", percent: 63 },
    { name: "Meals elsewhere", percent: 37 },
  ]);
  expect(shares([])).toEqual([]);
});
