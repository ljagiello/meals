import { expect, test } from "vitest";
import { around, dayHref, isDate, nutritionHref, periodOf } from "./period";

const TODAY = "2026-12-22";
const LATEST_WEEK = { range: "week", from: "2026-12-15", to: "2026-12-21" };

test("the latest week and month end yesterday", () => {
  expect(periodOf({}, TODAY)).toEqual(LATEST_WEEK);
  expect(periodOf({ range: "month" }, TODAY)).toEqual({
    range: "month",
    from: "2026-11-24",
    to: "2026-12-21",
  });
});

test("no address can bring today or later days in", () => {
  for (const from of ["2026-12-16", "2026-12-22", "2030-01-01"])
    expect(periodOf({ from }, TODAY)).toEqual(LATEST_WEEK);
});

test("an address that makes no sense shows the latest week", () => {
  for (const from of ["", "yesterday", "2026-13-01", "2026-02-30", "2026-1-1"])
    expect(periodOf({ range: "year", from }, TODAY)).toEqual(LATEST_WEEK);
  expect(isDate("2028-02-29")).toBe(true);
  expect(isDate("2027-02-29")).toBe(false);
});

test("earlier stops at the first known day, later stops at yesterday", () => {
  const latest = periodOf({}, TODAY);
  const { earlier, later } = around(latest, TODAY, "2026-12-12");
  expect(earlier).toEqual({
    range: "week",
    from: "2026-12-08",
    to: "2026-12-14",
  });
  expect(later).toBeNull();
  if (!earlier) throw new Error("no earlier week");
  expect(around(earlier, TODAY, "2026-12-12")).toEqual({
    earlier: null,
    later: latest,
  });
  expect(around(latest, TODAY, "2026-12-15").earlier).toBeNull();
  expect(around(latest, TODAY, null).earlier).toBeNull();
});

test("one step later from an odd date ends yesterday, not in the future", () => {
  const odd = periodOf({ from: "2026-12-10" }, TODAY);
  expect(around(odd, TODAY, null).later).toEqual(LATEST_WEEK);
});

test("the address of the latest period has no date, so tomorrow it shows tomorrow's", () => {
  const place = { person: "p", range: "week", from: "2026-12-15" } as const;
  expect(nutritionHref(place, TODAY)).toBe("/nutrition?person=p&range=week");
  expect(nutritionHref({ ...place, from: "2026-12-08" }, TODAY)).toBe(
    "/nutrition?person=p&range=week&from=2026-12-08",
  );
  expect(dayHref("2026-12-16", place)).toBe(
    "/nutrition/2026-12-16?person=p&range=week&from=2026-12-15",
  );
});
