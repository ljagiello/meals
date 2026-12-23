import { expect, test } from "vitest";
import { hourIn, planDates, todayIn } from "./dates";

const zone = "America/Los_Angeles";

test.each([
  [
    "21:30 on a winter evening, already tomorrow in UTC",
    "2026-12-22T05:30:00Z",
    "2026-12-21",
  ],
  [
    "23:30 the evening before clocks go forward",
    "2027-03-14T07:30:00Z",
    "2027-03-13",
  ],
  [
    "00:30 the night after clocks went forward",
    "2027-03-15T07:30:00Z",
    "2027-03-15",
  ],
  ["00:30 on the day clocks go back", "2027-11-07T07:30:00Z", "2027-11-07"],
  ["23:30 on the day clocks went back", "2027-11-08T07:30:00Z", "2027-11-07"],
])("today at %s", (_name, instant, expected) => {
  expect(todayIn(zone, new Date(instant))).toBe(expected);
});

test("a plan has every date once across both clock changes and the year end", () => {
  expect(planDates("2027-03-13", 3)).toEqual([
    "2027-03-13",
    "2027-03-14",
    "2027-03-15",
  ]);
  expect(planDates("2027-11-06", 3)).toEqual([
    "2027-11-06",
    "2027-11-07",
    "2027-11-08",
  ]);
  expect(planDates("2026-12-31", 2)).toEqual(["2026-12-31", "2027-01-01"]);
});

test("the hour at home, whatever zone the phone is in, on both sides of midnight and of a clock change", () => {
  const hour = (instant: string) => hourIn(zone, new Date(instant));
  expect(hour("2026-12-22T17:59:59Z")).toBe(9);
  expect(hour("2026-12-22T18:00:00Z")).toBe(10);
  expect(hour("2026-12-22T07:59:59Z")).toBe(23);
  expect(hour("2026-12-22T08:00:00Z")).toBe(0);
  expect(hour("2027-03-14T09:59:59Z")).toBe(1);
  expect(hour("2027-03-14T10:00:00Z")).toBe(3);
});
