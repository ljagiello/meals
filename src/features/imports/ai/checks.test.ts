// @vitest-environment node
import { describe, expect, test } from "vitest";
import type { PrintedNutrient, ProductDraft } from "@/domain/drafts";
import { barcodeToSave, lookupCodes } from "./barcodes";
import {
  type Column,
  checkColumn,
  isValidGtin,
  parsePrintedNumber,
} from "./checks";
import {
  columnMismatches,
  labelIsSound,
  markedFields,
  printedMismatches,
} from "./label-checks";

const column = (over: Partial<Column>): Column => ({
  format: "eu",
  per: { amount: 100, unit: "g" },
  kcal: null,
  kj: null,
  protein: null,
  carbs: null,
  fat: null,
  satFat: null,
  sugars: null,
  fiber: null,
  sodiumMg: null,
  saltG: null,
  ...over,
});
const codes = (over: Partial<Column>) =>
  checkColumn(column(over)).map((f) => f.code);

describe("one printed column", () => {
  test("good labels are quiet", () => {
    const butter = { kcal: 746, kj: 3068, fat: 82, satFat: 54, carbs: 1 };
    expect(codes({ ...butter, sugars: 1, protein: 1, saltG: 0.02 })).toEqual(
      [],
    );
    // The sample label of the FDA
    expect(
      codes({
        format: "us",
        per: { amount: 55, unit: "g" },
        kcal: 230,
        fat: 8,
        satFat: 1,
        carbs: 37,
        fiber: 4,
        sugars: 12,
        protein: 3,
        sodiumMg: 160,
      }),
    ).toEqual([]);
    expect(
      codes({ kcal: 370, fat: 7, carbs: 59, fiber: 10, protein: 13.5 }),
    ).toEqual([]); // oats
  });
  test("misreads are caught", () => {
    expect(codes({ kcal: 3068, fat: 82, carbs: 1, protein: 1 })).toEqual([
      "energy_macro_mismatch",
      "energy_too_high",
    ]); // kJ read as kcal
    expect(codes({ kcal: 64, kj: 268, protein: 72, carbs: 4, fat: 0 })).toEqual(
      ["energy_macro_mismatch"],
    ); // 7,2 read as 72
    expect(
      codes({ kcal: 64, kj: 628, protein: 12, carbs: 4, fat: 0 }),
    ).toContain("kj_kcal_mismatch"); // digits swapped
    expect(codes({ saltG: 1.2, sodiumMg: 1200 })).toContain(
      "salt_sodium_mismatch",
    );
  });
});

const row = (
  nutrient: PrintedNutrient["nutrient"],
  amount: number | null,
  unit: PrintedNutrient["unit"],
  over: Partial<PrintedNutrient> = {},
): PrintedNutrient => ({
  nutrient,
  amount,
  unit,
  printed: amount === null ? "" : `${amount} ${unit}`,
  qualifier: "exact",
  ...over,
});
const label = (over: Partial<ProductDraft> = {}): ProductDraft => ({
  name: "Skyr",
  brand: null,
  aisle: "dairy_eggs",
  labelFormat: "eu",
  basis: "per_100g",
  servingSize: null,
  servingUnit: "none",
  servingText: null,
  nutritionFor: "as_sold",
  nutrients: [
    row("energy", 268, "kJ"),
    row("energy", 63, "kcal"),
    row("fat", 0.5, "g", { printed: "<0,5 g", qualifier: "less_than" }),
    row("carbs", 4, "g"),
    row("protein", 12, "g"),
    row("salt", 0.1, "g"),
  ],
  otherColumn: { basis: "none", nutrients: [] },
  netAmount: 450,
  netUnit: "g",
  drainedAmount: null,
  piecesPerPack: null,
  barcode: null,
  needsCheck: [],
  ...over,
});
const changed = (n: string, amount: number | null, keepText = false) =>
  label({
    nutrients: label().nutrients.map((r) =>
      r.nutrient === n && r.unit !== "kJ"
        ? {
            ...r,
            amount,
            printed: keepText ? r.printed : `${amount} ${r.unit}`,
            qualifier: "exact" as const,
          }
        : r,
    ),
  });

describe("a whole label", () => {
  test("nothing to look at on a good one", () => {
    expect(markedFields(label())).toEqual([]);
    expect(labelIsSound(label())).toBe(true);
  });
  test("a wrong, missing or doubtful value is marked", () => {
    expect(markedFields(changed("protein", 72))).toEqual(
      expect.arrayContaining(["energy", "protein"]),
    );
    expect(markedFields(changed("protein", null))).toEqual(["protein"]);
    expect(markedFields(label({ needsCheck: ["netAmount"] }))).toEqual([
      "netAmount",
    ]);
    // Numbers per serving, but the size of the serving is not printed
    expect(markedFields(label({ basis: "per_serving" }))).toEqual([
      "servingSize",
    ]);
    expect(labelIsSound(changed("protein", 72))).toBe(false);
    expect(labelIsSound(label({ nutritionFor: "as_prepared" }))).toBe(false);
  });
  test("the copied text of a cell has to agree with its number", () => {
    // 13 instead of 12 is too small a slip for the energy check
    const slip = changed("protein", 13, true);
    expect(checkColumn(column({ kcal: 63, protein: 13, carbs: 4 }))).toEqual(
      [],
    );
    expect(markedFields(slip)).toEqual(["protein"]);
    expect(
      printedMismatches([row("sodium", 160, "g", { printed: "160 mg" })]),
    ).toEqual(["sodium"]);
    expect(
      printedMismatches([row("fat", 0.5, "g", { printed: "<0,5 g" })]),
    ).toEqual(["fat"]);
    expect(
      printedMismatches([row("protein", 1.5, "g", { printed: "" })]),
    ).toEqual([]);
    expect(
      printedMismatches([row("energy", 1046, "kJ", { printed: "1,046 kJ" })]),
    ).toEqual([]); // could be 1.046: no opinion
  });
  test("two printed columns have to agree with each other", () => {
    const two = (protein: number) =>
      label({
        servingSize: 150,
        servingUnit: "g",
        otherColumn: {
          basis: "per_serving",
          nutrients: [
            row("energy", 95, "kcal"),
            row("protein", protein, "g"),
            row("carbs", 6, "g"),
          ],
        },
      });
    expect(columnMismatches(two(18))).toEqual([]);
    expect(columnMismatches(two(19))).toEqual([]); // rounding
    expect(columnMismatches(two(13))).toEqual(["protein"]);
    expect(markedFields(two(13))).toEqual(["protein"]);
  });
});

test("printed numbers", () => {
  expect(parsePrintedNumber("12,5 g")).toBe(12.5);
  expect(parsePrintedNumber("<0,5 g")).toBe(0.5);
  expect(parsePrintedNumber("1 046 kJ")).toBe(1046);
  expect(parsePrintedNumber("1,046 kJ")).toBeNull();
  expect(parsePrintedNumber("brak")).toBeNull();
  expect(parsePrintedNumber("0,125 g")).toBe(0.125);
});

test("barcodes: UPC-A, EAN-8, UPC-E, codes a store makes itself", () => {
  expect(isValidGtin("5900512300108")).toBe(true);
  expect(isValidGtin("5900512300109")).toBe(false);
  expect(lookupCodes("0 99482 47647 2")).toEqual(["0099482476472"]);
  expect(lookupCodes("00629058")).toEqual(["00629058", "0006290000058"]); // EAN-8 first, UPC-E only as a second try
  expect(lookupCodes("04252614")).toEqual(["0042100005264"]);
  expect(lookupCodes("201234500004")).toEqual([]); // weighed meat
  expect(lookupCodes("099482476473")).toEqual([]); // wrong check digit
  expect(
    [
      "0 99482 47647 2",
      "00629058",
      "201234500004",
      "0201234500004",
      "099482476473",
      null,
    ].map(barcodeToSave),
  ).toEqual(["099482476472", "00629058", null, null, null, null]);
});
