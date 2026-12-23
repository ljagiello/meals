import { expect, test } from "vitest";
import {
  inEffect,
  isStartingValue,
  newTarget,
  problemWith,
  STARTING_TARGET,
  type Target,
  upcoming,
} from "./targets";

const typed = (kcal: string, proteinG: string, reviewOn = "") => ({
  kcal,
  proteinG,
  reviewOn,
});
const old: Target = {
  kcalMin: 2250,
  kcalTarget: 2400,
  kcalMax: 2600,
  proteinG: 150,
  carbsG: 250,
  fatG: null,
  fiberG: 30,
  reviewOn: null,
};

test("a past day keeps the version that counted then", () => {
  const versions = [
    { ...old, from: "2026-12-22" },
    { ...STARTING_TARGET, from: "2026-12-01" },
    { ...old, proteinG: 160, from: "2027-01-01" },
  ];
  expect(inEffect(versions, "2026-11-30")).toBeNull();
  expect(inEffect(versions, "2026-12-21")?.proteinG).toBe(100);
  expect(inEffect(versions, "2026-12-22")?.proteinG).toBe(150);
  expect(upcoming(versions, "2026-12-22")?.proteinG).toBe(160);
  expect(upcoming(versions, "2027-01-01")).toBeNull();
});

test("it is a starting value until somebody changes it, and a choice of the same numbers later is a choice", () => {
  const first = { ...STARTING_TARGET, from: "2026-12-01" };
  expect(isStartingValue([])).toBe(true);
  expect(isStartingValue([first])).toBe(true);
  expect(isStartingValue([{ ...first, proteinG: 101 }])).toBe(false);
  expect(isStartingValue([first, { ...first, from: "2026-12-22" }])).toBe(
    false,
  );
});

test("an adult keeps the room around the calories, and what the page does not show", () => {
  expect(newTarget("range", typed("2,000", "120"), old)).toEqual({
    kcalMin: 1850,
    kcalTarget: 2000,
    kcalMax: 2200,
    proteinG: 120,
    carbsG: 250,
    fatG: null,
    fiberG: 30,
    reviewOn: null,
  });
  expect(newTarget("range", typed("900", "50"), null)).toMatchObject({
    kcalMin: 800,
    kcalTarget: 900,
    kcalMax: 1050,
  });
});

test("lowest amounts never have a maximum", () => {
  const first = newTarget("floor", typed("2,100", "50", "2027-06-01"), null);
  expect(first).toMatchObject({
    kcalMin: 2100,
    kcalTarget: 2100,
    kcalMax: null,
    proteinG: 50,
    reviewOn: "2027-06-01",
  });
  const aim = { ...old, kcalMin: 2200, kcalTarget: 2500, kcalMax: null };
  // Only the protein was changed: what the planner aims at stays.
  expect(newTarget("floor", typed("2,200", "60"), aim).kcalTarget).toBe(2500);
  expect(newTarget("floor", typed("2,600", "60"), aim)).toMatchObject({
    kcalMin: 2600,
    kcalTarget: 2600,
    kcalMax: null,
  });
});

test("only numbers that make sense", () => {
  for (const kcal of ["2000", "2,000", " 2000 ", "800", "6000"])
    expect(problemWith(typed(kcal, "100"))).toBeNull();
  for (const kcal of ["", "0", "799", "6001", "2.000", "2 000", "-2000", "a"])
    expect(problemWith(typed(kcal, "100"))).toMatch(/^Calories/);
  expect(problemWith(typed("2000", "92.5"))).toBeNull();
  for (const protein of ["", "9", "401", "lots"])
    expect(problemWith(typed("2000", protein))).toMatch(/^Protein/);
});
