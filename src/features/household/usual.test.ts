import { expect, test } from "vitest";
import {
  ALWAYS_HERE,
  isAway,
  summary,
  toggled,
  type UsualRow,
  usualJson,
  usualOf,
} from "./usual";

const lunches = (...days: number[]) => ({
  away: days.map((weekday) => ({ weekday, slot: "lunch" as const })),
  size: "normal" as const,
});

test.each([
  ["", []],
  ["Lunch, Mon to Fri", [1, 2, 3, 4, 5]],
  ["Lunch, Mon to Fri", [5, 3, 1, 2, 4]],
  ["Lunch, Tue", [2]],
  ["Lunch, Tue, Wed", [2, 3]],
  ["Lunch, Mon, Wed, Fri", [1, 3, 5]],
  ["Lunch, 4 days", [1, 2, 4, 5]],
  ["Lunch, Sat, Sun", [6, 7]],
  ["Lunch, every day", [1, 2, 3, 4, 5, 6, 7]],
])("summary %j", (text, days) => {
  expect(summary(lunches(...days))).toBe(text);
});

test("more than one kind of meal is only counted", () => {
  const usual = toggled(lunches(1, 2), { weekday: 2, slot: "dinner" });
  expect(summary(usual)).toBe("3 meals");
});

test("a tap adds a meal and a second tap takes it away", () => {
  const meal = { weekday: 3, slot: "dinner" } as const;
  const once = toggled(ALWAYS_HERE, meal);
  expect(isAway(once, meal)).toBe(true);
  expect(isAway(once, { weekday: 3, slot: "lunch" })).toBe(false);
  expect(toggled(once, meal)).toEqual(ALWAYS_HERE);
});

test("the size goes to the database with every meal", () => {
  expect(usualJson({ ...lunches(1, 2), size: "small" })).toEqual([
    { weekday: 1, slot: "lunch", size: "small" },
    { weekday: 2, slot: "lunch", size: "small" },
  ]);
});

test("the latest version up to today counts, for this person only", () => {
  const row = (change: Partial<UsualRow>): UsualRow => ({
    eater_id: "teen",
    weekday: 1,
    slot: "lunch",
    effective_from: "2026-01-01",
    is_away: true,
    size: "big",
    ...change,
  });
  const rows = [
    row({}),
    row({ weekday: 2, effective_from: "2026-01-05", is_away: false }),
    row({ weekday: 2 }),
    row({ weekday: 3, effective_from: "2026-02-01" }),
    row({ weekday: 4, eater_id: "adult" }),
  ];
  expect(usualOf(rows, "teen", "2026-01-10")).toEqual({
    away: [{ weekday: 1, slot: "lunch" }],
    size: "big",
  });
  expect(usualOf([], "teen", "2026-01-10")).toEqual(ALWAYS_HERE);
});
