// Grams as a pack or a scale in a US shop says them. Shopping and At home use the same words: what was "2 lb" on the list is "2 lb" in the fridge.

type Sized = {
  label: string;
  aisle: string;
  /** Null = nobody knows the pack, or it is sold by weight. */
  packG: number | null;
  densityGPerMl: number | null;
};

/** Many foods have a density, because recipes measure them in cups. Only these are sold by volume. */
const LIQUID =
  /\b(milk|buttermilk|kefir|cream|half and half|oil|vinegar|broth|stock|juice|cider)\b/i;
/** "Oat milk", "Milk 2%", but not "Milk bread" and not "Sardines in olive oil". */
const SURELY_LIQUID = new RegExp(
  `^(?!.* in ).*${LIQUID.source}( \\d+ ?%)?$`,
  "i",
);
const NOT_LIQUID =
  /\b(cream cheese|sour cream|ice cream|milk chocolate|powder|powdered)\b/i;
/** Of a food that somebody just typed in, nobody knows the density. A liquid is close to water. Cans stay cans. */
export const densityOf = (food: Sized): number | null =>
  food.densityGPerMl ??
  (food.aisle !== "canned" &&
  SURELY_LIQUID.test(food.label) &&
  !NOT_LIQUID.test(food.label)
    ? 1
    : null);
export const isSoldByVolume = (food: Sized): boolean =>
  densityOf(food) !== null &&
  (food.aisle === "drinks" ||
    (LIQUID.test(food.label) && !NOT_LIQUID.test(food.label)));

const near = (x: number, whole: number, tolerance: number) =>
  Math.abs(x - whole) <= tolerance * whole;
const PARTS: Record<number, string> = { 0: "", 0.25: "¼", 0.5: "½", 0.75: "¾" };
/** 1.5 becomes "1½": short enough for the column. For whole numbers, halves and quarters. */
export const withParts = (n: number): string =>
  `${Math.floor(n) || (n % 1 ? "" : 0)}${PARTS[n % 1] ?? ""}`;

/** `exact` = whole packs, which say their own size. Otherwise rounded up to quarter pounds, with 5 % to spare: nobody buys 1.89 lb. */
function weightText(g: number, exact: boolean, ounces: boolean): string {
  const oz = g / 28.35;
  const lb = g / 453.6;
  const quarters = exact
    ? Math.round(lb * 4) / 4
    : Math.ceil(lb * 0.95 * 4) / 4;
  const inPounds = quarters >= (ounces ? 5 : 1);
  if (inPounds && (!exact || near(lb, quarters, 0.02))) return `${quarters} lb`;
  return `${Math.max(1, exact ? Math.round(oz) : Math.ceil(oz * 0.95))} oz`;
}

export const ML = { floz: 29.57, qt: 946.3, gal: 3785 };
/** Gallons only if the pack is that big or unknown: two cartons of broth are "2 qt". */
function volumeText(
  ml: number,
  packMl: number | null,
  isWhole: boolean,
): string {
  const flOz = ml / ML.floz;
  const isBig = packMl !== null && packMl >= 1800;
  // What is left of the milk is "¼ gal" and not "41 fl oz".
  if (isBig && !isWhole && flOz >= 16)
    return `${withParts(Math.round(flOz / 32) / 4)} gal`;
  for (const [unit, size, from] of [
    ["gal", 128, 0.5],
    ["qt", 32, 1],
  ] as const) {
    if (unit === "gal" && packMl !== null && !isBig) continue;
    const half = Math.round((flOz / size) * 2) / 2;
    if (half >= from && near(flOz / size, half, 0.03))
      return `${withParts(half)} ${unit}`;
  }
  if (flOz > 99) return `${withParts(Math.ceil((flOz / 128) * 2) / 2)} gal`;
  const whole = packMl === null ? Math.ceil(flOz * 0.95) : Math.round(flOz);
  return `${Math.max(1, whole)} fl oz`;
}

/** "2 lb", "12 oz", "½ gal". At most 8 characters: the column is 60 px wide. */
export function sizeText(food: Sized, g: number): string {
  const { aisle, packG } = food;
  const density = densityOf(food);
  const isWhole =
    packG !== null && near(g / packG, Math.round(g / packG), 0.02);
  if (density !== null && isSoldByVolume(food))
    return volumeText(g / density, packG && packG / density, isWhole);
  // Tubs, jars and bottles say ounces.
  const ounces = aisle === "dairy_eggs" || aisle === "spices_sauces";
  // The rest of a big bag of rice is "4.25 lb" and not "71 oz".
  return weightText(g, isWhole, ounces);
}

/* ---------- counted, not weighed ---------- */

export type PackWord = "can" | "loaf" | "pack";
/** The word for one pack, if it is counted and not weighed. Broth stands next to the cans and comes in cartons. */
export function packWord(food: Omit<Sized, "packG">): PackWord | null {
  if (food.aisle === "canned")
    return isSoldByVolume({ ...food, packG: null }) ? null : "can";
  if (food.aisle !== "bakery") return null;
  return /\b(bread|loaf|loaves|baguettes?|challah|brioche)\b/i.test(food.label)
    ? "loaf"
    : "pack";
}
/** "2 cans", "1 loaf", "½ pack". "10 loaves" is too long for the column. */
export function countText(n: number, word: PackWord): string {
  if (n > 9 && word !== "can") return `${n} pk`;
  const many = word === "loaf" ? "loaves" : `${word}s`;
  return `${withParts(n)} ${n > 1 ? many : word}`;
}
/** "Canned black beans" beside "2 cans" is "Black beans". */
export const besideAmount = (name: string, amount: string): string =>
  / cans?$/.test(amount)
    ? name.replace(/^canned (.)/i, (_, first: string) => first.toUpperCase())
    : name;
