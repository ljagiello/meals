// Which fields of a label deserve a second look. Code compares the numbers with each other and with the printed text; it warns and never corrects.
import type {
  LabelDraft,
  Nutrient,
  PrintedNutrient,
  ProductDraft,
  ProductDraftField,
} from "../../../domain/drafts.ts";
import { roundingHalfStep } from "../../../domain/normalize.ts";
import {
  type Column,
  checkColumn,
  type Finding,
  parsePrintedNumber,
} from "./checks.ts";

type Basis = Pick<LabelDraft, "basis" | "servingSize" | "servingUnit">;

/** What the printed numbers refer to. null = the serving size is missing. */
const perOf = (d: Basis): Column["per"] | null =>
  d.basis === "per_100g"
    ? { amount: 100, unit: "g" }
    : d.basis === "per_100ml"
      ? { amount: 100, unit: "ml" }
      : d.servingSize !== null && d.servingSize > 0 && d.servingUnit !== "none"
        ? { amount: d.servingSize, unit: d.servingUnit }
        : null;

/** The printed column as numbers in kcal, kJ, g and mg. Not scaled. null when there is no table or nothing it refers to. */
export function labelColumn(d: LabelDraft): Column | null {
  if (d.labelFormat === "none") return null;
  const per = perOf(d);
  if (per === null) return null;
  const find = (n: Nutrient, unit?: PrintedNutrient["unit"]) =>
    d.nutrients.find(
      (row) => row.nutrient === n && (unit === undefined || row.unit === unit),
    );
  const value = (row: PrintedNutrient | undefined) =>
    row === undefined || row.amount === null
      ? null
      : row.qualifier === "less_than"
        ? row.amount / 2
        : row.amount;
  const grams = (n: Nutrient) => {
    const row = find(n);
    const amount = value(row);
    return amount === null ? null : row?.unit === "mg" ? amount / 1000 : amount;
  };
  const sodiumG = grams("sodium");
  return {
    format: d.labelFormat,
    per,
    kcal: value(find("energy", "kcal")),
    kj: value(find("energy", "kJ")),
    protein: grams("protein"),
    carbs: grams("carbs"),
    fat: grams("fat"),
    satFat: grams("saturated_fat"),
    sugars: grams("sugars"),
    fiber: grams("fiber"),
    sodiumMg: sodiumG === null ? null : sodiumG * 1000,
    saltG: grams("salt"),
  };
}

const FIELD: Partial<Record<keyof Column, Nutrient>> = {
  kcal: "energy",
  kj: "energy",
  protein: "protein",
  carbs: "carbs",
  fat: "fat",
  satFat: "saturated_fat",
  sugars: "sugars",
  fiber: "fiber",
  sodiumMg: "sodium",
  saltG: "salt",
};

/** The number does not agree with the text the model copied next to it: "12 g" and 72. */
export function printedMismatches(rows: PrintedNutrient[]): Nutrient[] {
  return rows
    .filter((row) => {
      if (row.amount === null || row.printed.trim() === "") return false;
      const printed = parsePrintedNumber(row.printed);
      if (printed !== null && Math.abs(printed - row.amount) > 0.001)
        return true;
      const unit = /\d\s*(kcal|kj|mg|g)\b/i.exec(row.printed)?.[1];
      if (unit && unit.toLowerCase() !== row.unit.toLowerCase()) return true;
      const isLess = /^\s*(<|less than|mniej niż|poniżej)/i.test(row.printed);
      return isLess !== (row.qualifier === "less_than");
    })
    .map((row) => row.nutrient);
}

/** Two printed columns must say the same thing once both are per gram. Each value may be off by its own rounding. */
export function columnMismatches(d: LabelDraft): Nutrient[] {
  const { otherColumn, labelFormat } = d;
  if (labelFormat === "none" || otherColumn.basis === "none") return [];
  const main = perOf(d);
  const other = perOf({ ...d, basis: otherColumn.basis });
  if (!main || !other || main.unit !== other.unit) return [];
  if (main.amount === other.amount) return [];
  return d.nutrients
    .filter((a) => {
      const b = otherColumn.nutrients.find(
        (row) => row.nutrient === a.nutrient && row.unit === a.unit,
      );
      if (
        !b ||
        a.amount === null ||
        b.amount === null ||
        a.qualifier === "less_than" ||
        b.qualifier === "less_than"
      )
        return false;
      const room =
        roundingHalfStep(a, labelFormat) / main.amount +
        roundingHalfStep(b, labelFormat) / other.amount;
      const difference = Math.abs(
        a.amount / main.amount - b.amount / other.amount,
      );
      // Half a percent more, because the serving size itself is rounded.
      return difference > room + (0.02 * a.amount) / main.amount;
    })
    .map((row) => row.nutrient);
}

/** Findings of the plausibility checks on a whole label. Empty = nothing looks wrong. */
export function labelFindings(d: LabelDraft): Finding[] {
  const column = labelColumn(d);
  return column ? checkColumn(column) : [];
}

const NEEDED = ["energy", "protein", "carbs", "fat"] as const;

/** Everything that should be looked at first, each field once, in the order of the form. */
export function markedFields(d: ProductDraft): ProductDraftField[] {
  const marked = new Set<ProductDraftField>(d.needsCheck);
  if (!d.name.trim()) marked.add("name");
  if (d.nutritionFor === "drained" && d.netAmount) {
    // Tuna is two thirds of its can, olives are half. Without the drained weight the whole can would count.
    const share = (d.drainedAmount ?? 0) / d.netAmount;
    if (share < 0.2 || share > 1) marked.add("drainedAmount");
  }
  if (d.labelFormat !== "none") {
    if (perOf(d) === null) marked.add("servingSize");
    for (const nutrient of NEEDED)
      if (
        !d.nutrients.some(
          (row) => row.nutrient === nutrient && row.amount !== null,
        )
      )
        marked.add(nutrient);
    for (const row of d.nutrients)
      if (row.amount === null) marked.add(row.nutrient);
    for (const { fields } of labelFindings(d))
      for (const field of fields) {
        const nutrient = FIELD[field];
        if (nutrient) marked.add(nutrient);
      }
    for (const nutrient of [
      ...printedMismatches(d.nutrients),
      ...columnMismatches(d),
    ])
      marked.add(nutrient);
  }
  return [...marked];
}

/** A label that may be used without anybody looking at it, as in a scan of the kitchen. */
export const labelIsSound = (d: LabelDraft): boolean =>
  labelColumn(d) !== null &&
  d.nutritionFor === "as_sold" &&
  NEEDED.every((nutrient) =>
    d.nutrients.some((row) => row.nutrient === nutrient && row.amount !== null),
  ) &&
  labelFindings(d).length === 0 &&
  printedMismatches(d.nutrients).length === 0 &&
  columnMismatches(d).length === 0;
