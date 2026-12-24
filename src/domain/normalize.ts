// Printed label -> per 100 g, and kitchen units -> grams. Pure functions, no AI.
import type {
  LabelDraft,
  Measure,
  Per100g,
  PrintedNutrient,
  Unit,
} from "./drafts.ts";

export const MASS: Partial<Record<Unit, number>> = {
  g: 1,
  kg: 1000,
  oz: 28.35,
  lb: 453.6,
};
// US label definitions (21 CFR 101.9(b)(5)(viii)); glass = Polish szklanka.
export const VOLUME_ML: Partial<Record<Unit, number>> = {
  ml: 1,
  l: 1000,
  tsp: 5,
  tbsp: 15,
  fl_oz: 30,
  cup: 240,
  glass: 250,
};

export type Grams = {
  grams: number;
  source: "exact" | "measure" | "density" | "estimate";
};

/** Order: weight unit, saved measure ("1 egg = 50 g"), density for volumes, one-off estimate. null = ask the user. */
export function toGrams(
  quantity: number,
  unit: Unit,
  p: { measures: Measure[]; densityGPerMl: number | null },
  gramsPerUnitEstimate: number | null = null,
): Grams | null {
  const mass = MASS[unit];
  if (mass !== undefined) return { grams: quantity * mass, source: "exact" };
  const direct = p.measures.find((m) => m.unit === unit);
  if (direct) return { grams: quantity * direct.grams, source: "measure" };
  const ml = VOLUME_ML[unit];
  if (ml !== undefined) {
    // "1 cup = 185 g" also answers "2 tbsp"
    for (const m of p.measures) {
      const mMl = VOLUME_ML[m.unit];
      if (mMl !== undefined)
        return { grams: (quantity * ml * m.grams) / mMl, source: "measure" };
    }
    if (p.densityGPerMl !== null)
      return { grams: quantity * ml * p.densityGPerMl, source: "density" };
  }
  if (gramsPerUnitEstimate !== null)
    return { grams: quantity * gramsPerUnitEstimate, source: "estimate" };
  return null;
}

/** Half of one rounding step of the printed value. US: 21 CFR 101.9(c). EU: Commission guidance on tolerances, section 6. */
export function roundingHalfStep(
  n: PrintedNutrient,
  format: "us" | "eu",
): number {
  const v = n.amount ?? 0;
  if (n.nutrient === "energy")
    return format === "us" ? (v > 50 ? 5 : 2.5) : 0.5;
  if (n.nutrient === "sodium") return format === "us" ? (v > 140 ? 5 : 2.5) : 5;
  if (format === "eu") return v >= 10 ? 0.5 : 0.05;
  if (n.nutrient === "fat" || n.nutrient === "saturated_fat")
    return v >= 5 ? 0.5 : 0.25;
  return 0.5; // protein, carbs, fiber, sugars: nearest gram
}

export type LabelResult = {
  per100g: Per100g | null;
  /** +- grams of protein and kcal per 100 g caused by label rounding alone */
  roundingError: { kcal: number; proteinG: number } | null;
  warnings: string[];
};

const r1 = (x: number): number => Math.round(x * 100) / 100;

export function labelToPer100g(
  d: LabelDraft,
  densityGPerMl: number | null,
): LabelResult {
  const warnings: string[] = [];
  if (d.labelFormat === "none")
    return {
      per100g: null,
      roundingError: null,
      warnings: ["No nutrition table found"],
    };
  const format = d.labelFormat;

  // 1. factor from the printed basis to 100 g
  let perG: number; // printed amounts refer to this many grams
  const density = densityGPerMl ?? 1;
  const usesMl =
    d.basis === "per_100ml" ||
    (d.basis === "per_serving" && d.servingUnit === "ml");
  if (usesMl && densityGPerMl === null)
    warnings.push("Label is per ml: assuming 1 ml = 1 g");
  if (d.basis === "per_100g") perG = 100;
  else if (d.basis === "per_100ml") perG = 100 * density;
  else if (
    d.servingSize !== null &&
    d.servingSize > 0 &&
    d.servingUnit !== "none"
  )
    perG = d.servingUnit === "ml" ? d.servingSize * density : d.servingSize;
  else
    return {
      per100g: null,
      roundingError: null,
      warnings: ["Serving size in grams is missing"],
    };
  const k = 100 / perG;

  // 2. read rows; "<1 g" counts as half of the limit
  // A label often prints energy twice; kcal wins, kJ is only a fallback.
  const row = (n: PrintedNutrient["nutrient"]): PrintedNutrient | undefined =>
    d.nutrients.find((x) => x.nutrient === n && x.unit !== "kJ") ??
    d.nutrients.find((x) => x.nutrient === n);
  const val = (n: PrintedNutrient["nutrient"]): number | null => {
    const r = row(n);
    if (!r || r.amount === null) return null;
    let a = r.qualifier === "less_than" ? r.amount / 2 : r.amount;
    if (r.unit === "kJ") a /= 4.184;
    if (r.unit === "mg" && n !== "sodium") a /= 1000;
    if (r.unit === "g" && n === "sodium") a *= 1000;
    return a;
  };
  const kcal = val("energy"),
    protein = val("protein"),
    carbsPrinted = val("carbs"),
    fat = val("fat");
  if (
    kcal === null ||
    protein === null ||
    carbsPrinted === null ||
    fat === null
  )
    return {
      per100g: null,
      roundingError: null,
      warnings: ["Calories, protein, carbs or fat could not be read"],
    };

  // 3. carbs: US total includes fiber. A US label may leave fiber out only when it is below 1 g, so missing = 0.
  let fiber = val("fiber");
  if (format === "us") fiber ??= 0;
  const carbs =
    format === "us" ? Math.max(0, carbsPrinted - (fiber ?? 0)) : carbsPrinted;

  // 4. salt or sodium
  const sodium = val("sodium");
  const saltG = val("salt");
  const sodiumMg = sodium ?? (saltG === null ? null : (saltG / 2.5) * 1000);

  // Plausibility checks (energy against macros, kJ against kcal, mass) live in one place: checks.ts of the AI import.
  if (d.nutritionFor === "as_prepared")
    warnings.push(
      "Label is for the prepared product: weigh it cooked in recipes",
    );

  const energyRow = row("energy"),
    proteinRow = row("protein");
  const nz = (x: number | null): number | null =>
    x === null ? null : r1(x * k);
  const per100g: Per100g = {
    kcal: r1(kcal * k),
    proteinG: r1(protein * k),
    carbsG: r1(carbs * k),
    fatG: r1(fat * k),
    fiberG: nz(fiber),
    satFatG: nz(val("saturated_fat")),
    sugarsG: nz(val("sugars")),
    sodiumMg: nz(sodiumMg),
  };
  if (proteinRow && roundingHalfStep(proteinRow, format) * k > 3)
    warnings.push(
      "Tiny serving: protein per 100 g can be off by more than 3 g. Prefer a per 100 g source",
    );
  return {
    per100g,
    warnings,
    roundingError:
      energyRow && proteinRow
        ? {
            kcal: r1(roundingHalfStep(energyRow, format) * k),
            proteinG: r1(roundingHalfStep(proteinRow, format) * k),
          }
        : null,
  };
}
