// Deterministic checks on one printed column. Warnings for the review screen, never silent corrections.
// Factors: EU 1169/2011 Annex XIV (carbohydrate 4, protein 4, fat 9, fibre 2 kcal/g) and Annex I (salt = sodium x 2.5).
export type Column = {
  format: "us" | "eu";
  per: { amount: number; unit: "g" | "ml" }; // 100 g, 100 ml, or the serving
  kcal: number | null;
  kj: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  satFat: number | null;
  sugars: number | null;
  fiber: number | null;
  sodiumMg: number | null;
  saltG: number | null;
};
export type CheckCode =
  | "kj_kcal_mismatch"
  | "energy_macro_mismatch"
  | "macros_exceed_weight"
  | "energy_too_high"
  | "sugars_gt_carbs"
  | "satfat_gt_fat"
  | "fiber_gt_carbs"
  | "salt_sodium_mismatch";
export type Finding = { code: CheckCode; fields: (keyof Column)[] };

const HALF = 0.5; // labels round to 1 g at worst, so a printed value is +/- 0.5 g

export function checkColumn(c: Column): Finding[] {
  const out: Finding[] = [];
  const add = (code: CheckCode, ...fields: (keyof Column)[]) =>
    out.push({ code, fields });
  const { kcal, kj, protein, carbs, fat } = c;
  const fiber = c.fiber ?? 0;

  // 37/9 = 4.11 (pure fat) to 17/4 = 4.25 (protein, carbs), plus rounding of small numbers.
  if (
    kcal !== null &&
    kj !== null &&
    (kj < 4.05 * (kcal - 1) - 1 || kj > 4.3 * (kcal + 1) + 1)
  )
    add("kj_kcal_mismatch", "kcal", "kj");

  if (kcal !== null && protein !== null && carbs !== null && fat !== null) {
    // EU carbs exclude fibre (fibre adds 2 kcal/g). US total carbohydrate includes it (counts 0 to 4 kcal/g).
    const lowCarb = c.format === "us" ? Math.max(0, carbs - fiber) : carbs;
    const highExtra = c.format === "eu" ? 2 * fiber : 0;
    const low =
      4 * Math.max(0, protein - HALF) +
      4 * Math.max(0, lowCarb - HALF) +
      9 * Math.max(0, fat - HALF);
    const high =
      4 * (protein + HALF) + 4 * (carbs + HALF) + 9 * (fat + HALF) + highExtra;
    if (kcal < low * 0.95 - 5 || kcal > high * 1.05 + 5)
      add("energy_macro_mismatch", "kcal", "protein", "carbs", "fat");
  }
  const mass =
    (protein ?? 0) +
    (carbs ?? 0) +
    (fat ?? 0) +
    (c.format === "eu" ? fiber : 0) +
    (c.saltG ?? 0);
  // Syrup weighs about 1.4 g per ml, so ml columns get more room.
  if (mass > c.per.amount * (c.per.unit === "ml" ? 1.4 : 1) + 2)
    add("macros_exceed_weight", "protein", "carbs", "fat");
  if (
    kcal !== null &&
    kcal > c.per.amount * 9 * (c.per.unit === "ml" ? 1.4 : 1) + 10
  )
    add("energy_too_high", "kcal");
  if (c.sugars !== null && carbs !== null && c.sugars > carbs + HALF)
    add("sugars_gt_carbs", "sugars", "carbs");
  if (c.satFat !== null && fat !== null && c.satFat > fat + HALF)
    add("satfat_gt_fat", "satFat", "fat");
  if (
    c.format === "us" &&
    c.fiber !== null &&
    carbs !== null &&
    c.fiber > carbs + HALF
  )
    add("fiber_gt_carbs", "fiber", "carbs");
  if (
    c.saltG !== null &&
    c.sodiumMg !== null &&
    Math.abs(c.saltG - c.sodiumMg * 0.0025) > 0.05 + c.saltG * 0.1
  )
    add("salt_sodium_mismatch", "saltG", "sodiumMg");
  return out;
}

/** "12,5 g" -> 12.5, "<0,5 g" -> 0.5, "1 046 kJ" -> 1046, "1,046 kJ" -> null (ambiguous). */
export function parsePrintedNumber(text: string): number | null {
  const m = /\d[\d\s\u00a0.,]*/
    .exec(text)?.[0]
    .replace(/[\s\u00a0]/g, "")
    .replace(/[.,]$/, "");
  if (m === undefined || (m.match(/[.,]/g) ?? []).length > 1) return null;
  if (/^[1-9]\d{0,2}[.,]\d{3}$/.test(m)) return null;
  return Number(m.replace(",", "."));
}

/** GS1 mod-10 check digit for EAN-8, UPC-A, EAN-13, GTIN-14. */
export function isValidGtin(code: string): boolean {
  if (!/^(\d{8}|\d{12}|\d{13}|\d{14})$/.test(code)) return false;
  const digits = [...code].map(Number);
  const check = digits.pop();
  const sum = digits
    .reverse()
    .reduce((s, d, i) => s + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}
