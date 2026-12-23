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
const NOT_LIQUID =
  /\b(cream cheese|sour cream|ice cream|milk chocolate|powder|powdered)\b/i;
export const isSoldByVolume = (food: Sized): boolean =>
  food.densityGPerMl !== null &&
  (food.aisle === "drinks" ||
    (LIQUID.test(food.label) && !NOT_LIQUID.test(food.label)));

const near = (x: number, whole: number, tolerance: number) =>
  Math.abs(x - whole) <= tolerance * whole;
/** 1.5 becomes "1½": short enough for the column. */
const halves = (n: number) =>
  `${Math.floor(n) || (n % 1 ? "" : 0)}${n % 1 ? "½" : ""}`;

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

/** Gallons only if the pack is that big or unknown: two cartons of broth are "2 qt". */
function volumeText(ml: number, packMl: number | null): string {
  const flOz = ml / 29.57;
  for (const [unit, size, from] of [
    ["gal", 128, 0.5],
    ["qt", 32, 1],
  ] as const) {
    if (unit === "gal" && packMl !== null && packMl < 1800) continue;
    const half = Math.round((flOz / size) * 2) / 2;
    if (half >= from && near(flOz / size, half, 0.03))
      return `${halves(half)} ${unit}`;
  }
  if (flOz > 99) return `${halves(Math.ceil((flOz / 128) * 2) / 2)} gal`;
  const whole = packMl === null ? Math.ceil(flOz * 0.95) : Math.round(flOz);
  return `${Math.max(1, whole)} fl oz`;
}

/** "2 lb", "12 oz", "½ gal". At most 8 characters: the column is 60 px wide. */
export function sizeText(food: Sized, g: number): string {
  const { aisle, packG, densityGPerMl } = food;
  if (densityGPerMl !== null && isSoldByVolume(food))
    return volumeText(g / densityGPerMl, packG && packG / densityGPerMl);
  // Tubs, jars and bottles say ounces.
  const ounces = aisle === "dairy_eggs" || aisle === "spices_sauces";
  // The rest of a big bag of rice is "4.25 lb" and not "71 oz".
  const isWhole =
    packG !== null && near(g / packG, Math.round(g / packG), 0.02);
  return weightText(g, isWhole, ounces);
}
