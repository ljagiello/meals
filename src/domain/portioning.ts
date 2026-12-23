// Portioning: one cooked meal, several eaters, each with their own target. Pure functions, no AI, no optimizer.
//
//   1. What should this meal give this eater?  (day target - the day's other meals) x this slot's share of what is still open.
//      A meal that is unknown (eaten elsewhere, no estimate) counts as an ordinary one: nobody's dinner is guessed bigger or smaller.
//   2. A dish stays that dish: its main parts (protein, carb, mixed) are scaled together to the person's calories. Vegetables and sauce
//      stay at one serving. Nothing is swapped for protein; if the calories allow it, the whole dish grows a little for it.
//   3. Stay inside sane bounds, round to 5 g or whole pieces. Where a bound stops one part, the others may go on up to MAX_BEND.
//   4. Still short of protein? Suggest one side, a serving at most, and scale the dish so that both fit; it keeps at least MIN_DISH.
//      An eater in "floor" mode never gets a plate below this meal's share of the calorie floor: the dish grows first, then sides are added.
//      `day` reports it if the whole day still ends below the floor because other meals were tiny.
import type { ComponentRole, Slot } from "./drafts.ts";

export type Macros = {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
};
export type PlanComponent = {
  id: string;
  name: string;
  role: ComponentRole;
  per100g: Macros; // cooked
  servingG: number; // cooked grams in one recipe serving
  pieceG: number | null; // set for things served whole: eggs, tortillas, burgers
};
export type DayTarget = {
  kcalMin: number;
  kcalTarget: number;
  kcalMax: number | null;
  proteinG: number;
};
export type Eater = {
  id: string;
  mode: "range" | "floor";
  day: DayTarget;
  /** This eater's other meals that day, boosters included; null = nobody knows. Build it with otherMeals(). */
  otherMeals: OtherMeal[];
};
export type MealSize = { kcal: number; proteinG: number };
export type OtherMeal = { slot: Slot; macros: MealSize | null };
/**
 * What counts for the other meals of the day: what was recorded, else the plan or the estimate made for it, else unknown.
 * A meal with food of unknown nutrition that adds up to less than half an ordinary one is unknown too: taken at its word, a dish without
 * any numbers would be an empty plate, and the next meal would grow to make up for it.
 */
export function mealForSizing(
  d: {
    state: string;
    kcal: number | null;
    proteinG: number | null;
    plannedKcal: number | null;
    plannedProteinG: number | null;
    /** Foods in this meal that have no nutrition. */
    missingCount?: number;
  },
  ordinaryKcal = 0,
): MealSize | null {
  const size = (
    kcal: number | null,
    proteinG: number | null,
  ): MealSize | null =>
    kcal === null ||
    proteinG === null ||
    ((d.missingCount ?? 0) > 0 && kcal < ordinaryKcal / 2)
      ? null
      : { kcal, proteinG };
  if (d.kcal !== null && d.proteinG !== null) return size(d.kcal, d.proteinG);
  if (d.state === "unknown" || d.state === "elsewhere") return null;
  return size(d.plannedKcal, d.plannedProteinG);
}
/** One person's day as day_slots() returns it -> the meals around the one being planned. A slot with nothing planned stays open and keeps its share. */
export const otherMeals = (
  day: ({ slot: Slot } & Parameters<typeof mealForSizing>[0])[],
  planning: Slot,
  target?: DayTarget,
): OtherMeal[] =>
  day
    .filter((d) => d.slot !== planning && d.state !== "none")
    .map((d) => ({
      slot: d.slot,
      macros: mealForSizing(d, (target?.kcalTarget ?? 0) * SLOT_SHARE[d.slot]),
    }));
export type Booster = {
  productId: string;
  name: string;
  servingG: number;
  per100g: Macros;
  isSupplement: boolean;
};
export type MealTarget = {
  kcalMin: number;
  kcalTarget: number;
  kcalMax: number;
  proteinG: number;
};
export type BoosterSuggestion = {
  productId: string;
  name: string;
  grams: number;
  adds: Macros;
  /** What the plate gains, after the dish made room for the side. */
  netProteinG: number;
  closesGap: boolean;
};
export type EaterPortion = {
  eaterId: string;
  target: MealTarget;
  grams: Record<string, number>;
  total: Macros;
  proteinGapG: number; // 0 when the portion alone is enough
  suggestions: BoosterSuggestion[]; // optional, one tap to accept
  floorAdditions: BoosterSuggestion[]; // floor mode only: added automatically, needed to reach the calorie floor
  floorMet: boolean; // this meal reaches its share of the calorie floor
  day: DayStatus;
};

/** Share of the day per meal; three meals cover all of it. A planning choice, not a nutrition rule. */
export const SLOT_SHARE: Record<Slot, number> = {
  breakfast: 0.25,
  lunch: 0.35,
  dinner: 0.4,
};
const MAX_MEAL = 1.4; // a light or skipped lunch makes dinner at most 40 % bigger than usual
const BOUNDS: Record<
  ComponentRole,
  { min: number; max: number; capG: number }
> = {
  protein: { min: 0.6, max: 2, capG: 350 },
  carb: { min: 0.25, max: 2.5, capG: 450 },
  mixed: { min: 0.6, max: 2.2, capG: 850 },
  veg: { min: 1, max: 1.5, capG: 350 },
  sauce: { min: 1, max: 1.5, capG: 120 },
};
export const PROTEIN_TOLERANCE_G = 5;
const ZERO: Macros = { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 };
const clamp = (x: number, lo: number, hi: number): number =>
  Math.min(Math.max(x, lo), hi);

/** Carbs as on a US label, fiber included. Storage keeps them apart. Same rule as private.total_carbs(); unknown fiber: show "fiber not stated". */
export const totalCarbs = (carbsG: number, fiberG: number | null): number =>
  carbsG + (fiberG ?? 0);
export const macrosOf = (p: Macros, g: number): Macros => ({
  kcal: (p.kcal * g) / 100,
  proteinG: (p.proteinG * g) / 100,
  carbsG: (p.carbsG * g) / 100,
  fatG: (p.fatG * g) / 100,
});
export const add = (a: Macros, b: Macros): Macros => ({
  kcal: a.kcal + b.kcal,
  proteinG: a.proteinG + b.proteinG,
  carbsG: a.carbsG + b.carbsG,
  fatG: a.fatG + b.fatG,
});

export function mealTarget(e: Eater, slot: Slot): MealTarget {
  const known = e.otherMeals.flatMap((m) =>
      m.macros ? [{ slot: m.slot, ...m.macros }] : [],
    ),
    taken = new Set(known.map((m) => m.slot));
  const open = (Object.keys(SLOT_SHARE) as Slot[])
    .filter((s) => s === slot || !taken.has(s))
    .reduce((n, s) => n + SLOT_SHARE[s], 0);
  const done = {
    kcal: known.reduce((n, m) => n + m.kcal, 0),
    proteinG: known.reduce((n, m) => n + m.proteinG, 0),
  };
  const share = SLOT_SHARE[slot];
  // Remaining day x share of open slots, but never outside 50-140 % of an ordinary meal in this slot.
  const part = (day: number, used: number, lo: number): number =>
    clamp(
      ((day - used) * share) / open,
      lo * day * share,
      MAX_MEAL * day * share,
    );
  const lo = e.mode === "floor" ? 1 : 0.5; // floor mode: a big lunch never shrinks dinner
  const kcalTarget = part(e.day.kcalTarget, done.kcal, lo);
  return {
    kcalMin: part(e.day.kcalMin, done.kcal, lo),
    kcalTarget,
    kcalMax:
      e.day.kcalMax === null
        ? Infinity
        : Math.max(kcalTarget, part(e.day.kcalMax, done.kcal, lo)),
    proteinG: part(e.day.proteinG, done.proteinG, lo),
  };
}

export type DayStatus = {
  openSlots: Slot[];
  unknownSlots: Slot[];
  kcal: number;
  proteinG: number;
  shortKcal: number;
  shortProteinG: number;
};
/** The whole day, whatever the plates came from (locked portions, estimates, leftovers). Shortfalls count only when every meal is known. */
export function dayStatus(day: DayTarget, meals: OtherMeal[]): DayStatus {
  const openSlots = (Object.keys(SLOT_SHARE) as Slot[]).filter(
    (s) => !meals.some((m) => m.slot === s),
  );
  const unknownSlots = meals
      .filter((m) => m.macros === null)
      .map((m) => m.slot),
    full = openSlots.length + unknownSlots.length === 0;
  const kcal = meals.reduce((n, m) => n + (m.macros?.kcal ?? 0), 0),
    proteinG = meals.reduce((n, m) => n + (m.macros?.proteinG ?? 0), 0);
  return {
    openSlots,
    unknownSlots,
    kcal,
    proteinG,
    shortKcal: full ? Math.max(0, day.kcalMin - kcal) : 0,
    shortProteinG: full ? Math.max(0, day.proteinG - proteinG) : 0,
  };
}

/**
 * The main parts of one plate keep the proportions of the recipe: the largest factor is at most this many times the smallest. Food
 * served whole may be one piece off.
 */
export const MAX_BEND = 1.5;

/** A cap in grams is for food people take too much of; it never stops a part whose ordinary serving is large, such as chili. */
const limits = (c: PlanComponent): { lo: number; hi: number } => {
  const b = BOUNDS[c.role];
  return {
    lo: b.min * c.servingG,
    hi: Math.min(b.max * c.servingG, Math.max(b.capG, MAX_BEND * c.servingG)),
  };
};
/** Whole pieces, else 5 g. A spoon of dressing or a pinch of spice is finer: rounded to 5 g it would be cooked several times over. */
const step = (c: PlanComponent): number =>
  c.pieceG ?? (c.servingG >= 50 ? 5 : c.servingG >= 5 ? 1 : 0.1);
const isMain = (c: PlanComponent): boolean =>
  c.role !== "veg" && c.role !== "sauce";

/** Whole steps for a wanted amount, inside the limits and never nothing. */
const roundTo = (
  c: PlanComponent,
  g: number,
  { lo, hi }: { lo: number; hi: number },
): number => {
  const s = step(c);
  let v = Math.round(g / s) * s;
  if (v > hi + 1e-9 && v - s >= lo) v -= s;
  if (v < lo - 1e-9) v = Math.ceil(lo / s - 1e-9) * s;
  return Math.max(v, s);
};

const totalOf = (
  components: PlanComponent[],
  grams: Record<string, number>,
): Macros =>
  components.reduce(
    (m, c) => add(m, macrosOf(c.per100g, grams[c.id] ?? 0)),
    ZERO,
  );

/** The grams of one plate: the whole dish at one size. The same target always gives the same plate. */
function sizeDish(
  components: PlanComponent[],
  t: MealTarget,
  isFloor: boolean,
): Record<string, number> {
  const main = components.filter(isMain),
    rest = components.filter((c) => !isMain(c)),
    grams: Record<string, number> = {};
  for (const c of rest) grams[c.id] = roundTo(c, c.servingG, limits(c));

  // Where a limit stops one part, the others may go on, but only as far as the dish keeps its shape.
  const lowest =
    Math.max(...main.map((c) => limits(c).lo / c.servingG)) / MAX_BEND;
  const highest =
    Math.min(...main.map((c) => limits(c).hi / c.servingG)) * MAX_BEND;
  const room = (c: PlanComponent): { lo: number; hi: number } => ({
    lo: Math.max(limits(c).lo, lowest * c.servingG),
    hi: Math.min(limits(c).hi, highest * c.servingG),
  });
  const gramsAt = (c: PlanComponent, servings: number): number =>
    clamp(servings * c.servingG, room(c).lo, room(c).hi);

  // One number for the whole dish: how many servings of the recipe.
  const servingsFor = (goal: number, macro: "kcal" | "proteinG"): number => {
    let lo = 0,
      hi = 10; // more than any limit allows
    for (let i = 0; i < 30; i++) {
      const x = (lo + hi) / 2;
      const plate = main.reduce(
        (m, c) => add(m, macrosOf(c.per100g, gramsAt(c, x))),
        totalOf(rest, grams),
      );
      if (plate[macro] < goal) lo = x;
      else hi = x;
    }
    return hi;
  };
  const byKcal = servingsFor(t.kcalTarget, "kcal");
  const atMost = Number.isFinite(t.kcalMax)
    ? servingsFor(t.kcalMax, "kcal")
    : byKcal * 1.15;
  const servings = Math.max(
    byKcal,
    Math.min(servingsFor(t.proteinG, "proteinG"), atMost),
  );
  for (const c of main) grams[c.id] = roundTo(c, gramsAt(c, servings), room(c));

  // Rounded to whole pieces, a plate can miss its calories: then the smallest part grows or the largest shrinks, step by step.
  const after = (c: PlanComponent, steps: number): number =>
    (grams[c.id] ?? 0) + steps * step(c);
  const move = (c: PlanComponent, steps: number): void => {
    grams[c.id] = after(c, steps);
  };
  const isInShape = (moved?: PlanComponent, steps = 0): boolean => {
    const sizes = main.map((c) => ({
      size: after(c, c === moved ? steps : 0) / c.servingG,
      piece: (c.pieceG ?? 0) / c.servingG,
    }));
    return (
      Math.max(...sizes.map(({ size, piece }) => size - piece)) <=
      MAX_BEND * Math.min(...sizes.map(({ size, piece }) => size + piece)) +
        1e-9
    );
  };
  const bySize = (steps: number) => (a: PlanComponent, b: PlanComponent) =>
    after(a, steps) / a.servingG - after(b, steps) / b.servingG;
  const kcal = (): number => totalOf(components, grams).kcal;

  // Rounding alone can push two parts apart.
  const inGrams = main.filter((c) => c.pieceG === null);
  const largest = Math.max(...inGrams.map((c) => after(c, 0) / c.servingG));
  for (const c of inGrams)
    while ((after(c, 0) / c.servingG) * MAX_BEND < largest - 1e-9) move(c, 1);
  while (kcal() > t.kcalMax + 1e-6) {
    const free = main
      .filter((c) => after(c, -1) >= room(c).lo - 1e-9 && isInShape(c, -1))
      .sort(bySize(0));
    // A whole tortilla less would leave too little where a spoon of the filling is enough.
    const c =
      free.findLast(
        (c) => kcal() - macrosOf(c.per100g, step(c)).kcal >= t.kcalMin - 1e-6,
      ) ?? free.at(-1);
    if (!c) break;
    move(c, -1);
  }
  while (kcal() < t.kcalMin - 1e-6) {
    const isFree = (c: PlanComponent): boolean =>
      after(c, 1) <= room(c).hi + 1e-9 &&
      kcal() + macrosOf(c.per100g, step(c)).kcal <= t.kcalMax + 1e-6 &&
      isInShape(c, 1);
    // Only somebody who must reach a floor gets more salad or sauce for it.
    const c =
      main.filter(isFree).sort(bySize(1))[0] ??
      (isFloor ? rest.find(isFree) : undefined);
    if (!c) break;
    move(c, 1);
  }
  return grams;
}

/** What is left for the dish when there are sides on the plate. */
const besideSides = (t: MealTarget, sides: Macros): MealTarget => ({
  kcalMin: t.kcalMin - sides.kcal,
  kcalTarget: Math.min(t.kcalTarget, t.kcalMax - sides.kcal),
  kcalMax: t.kcalMax - sides.kcal,
  proteinG: t.proteinG - sides.proteinG,
});

/** The dish beside sides that are chosen already. */
export const dishBeside = (
  components: PlanComponent[],
  e: Eater,
  slot: Slot,
  sides: Macros,
): Record<string, number> =>
  sizeDish(
    components,
    besideSides(mealTarget(e, slot), sides),
    e.mode === "floor",
  );

export function portionFor(
  components: PlanComponent[],
  e: Eater,
  slot: Slot,
  boosters: Booster[],
): EaterPortion {
  const t = mealTarget(e, slot),
    floor = e.mode === "floor";
  const grams = sizeDish(components, t, floor);
  let total = totalOf(components, grams);

  const floorAdditions: BoosterSuggestion[] = [];
  const usable = boosters.filter((b) => !(floor && b.isSupplement));
  if (floor && total.kcal < t.kcalMin) {
    const byEnergy = [...usable].sort(
      (a, b) =>
        macrosOf(b.per100g, b.servingG).kcal -
        macrosOf(a.per100g, a.servingG).kcal,
    );
    for (let round = 0; round < 3 && total.kcal < t.kcalMin; round++)
      for (const b of byEnergy) {
        if (total.kcal >= t.kcalMin) break;
        const adds = macrosOf(b.per100g, b.servingG);
        const seen = floorAdditions.find((f) => f.productId === b.productId);
        if (seen) {
          seen.grams += b.servingG;
          seen.adds = add(seen.adds, adds);
          seen.netProteinG = seen.adds.proteinG;
        } else
          floorAdditions.push({
            productId: b.productId,
            name: b.name,
            grams: b.servingG,
            adds,
            netProteinG: adds.proteinG,
            closesGap: false,
          });
        total = add(total, adds);
      }
  }

  const gap = Math.max(0, t.proteinG - total.proteinG);
  return {
    eaterId: e.id,
    target: t,
    grams,
    total,
    proteinGapG: gap > PROTEIN_TOLERANCE_G ? gap : 0,
    suggestions:
      gap > PROTEIN_TOLERANCE_G && floorAdditions.length === 0
        ? suggestBoosters(usable, components, t, floor, total)
        : [],
    floorAdditions,
    floorMet: !floor || total.kcal >= t.kcalMin,
    day: dayStatus(e.day, [...e.otherMeals, { slot, macros: total }]),
  };
}

/** Beside a side, the main parts keep at least this share of the size they would have without it. */
export const MIN_DISH = 0.9;

/**
 * One side: an ordinary serving, or half of it where a whole one would leave too little of the dish. Nobody eats a bowl of cottage cheese
 * next to a small dinner for the protein; what is missing then comes from the other meals of the day, or stays missing.
 * Order: closes the gap with the fewest calories; otherwise brings the most protein.
 */
function suggestBoosters(
  list: Booster[],
  components: PlanComponent[],
  t: MealTarget,
  isFloor: boolean,
  total: Macros,
): BoosterSuggestion[] {
  const main = components.filter(isMain);
  const dish = sizeDish(components, { ...t, proteinG: 0 }, isFloor);
  const ordinary = totalOf(main, dish).kcal;
  return list
    .flatMap((b): BoosterSuggestion[] => {
      for (const servings of [1, 0.5]) {
        const adds = macrosOf(b.per100g, servings * b.servingG);
        const grams = sizeDish(components, besideSides(t, adds), isFloor);
        const plate = add(totalOf(components, grams), adds);
        if (
          plate.kcal > Math.max(t.kcalMax, total.kcal) + 1e-6 ||
          totalOf(main, grams).kcal < MIN_DISH * ordinary - 1e-6
        )
          continue;
        const net = plate.proteinG - total.proteinG;
        return net <= 2
          ? []
          : [
              {
                productId: b.productId,
                name: b.name,
                grams: servings * b.servingG,
                adds,
                netProteinG: net,
                closesGap: plate.proteinG >= t.proteinG - PROTEIN_TOLERANCE_G,
              },
            ];
      }
      return [];
    })
    .sort(
      (a, b) =>
        Number(b.closesGap) - Number(a.closesGap) ||
        (a.closesGap
          ? a.adds.kcal - b.adds.kcal
          : b.netProteinG - a.netProteinG),
    )
    .slice(0, 3);
}

/** The planner adds an ordinary side by itself when a plate is short of protein; the app shows it as food, without numbers. Supplements are never added unasked. */
export function withSide(
  components: PlanComponent[],
  e: Eater,
  slot: Slot,
  boosters: Booster[],
): EaterPortion & { side: BoosterSuggestion | null } {
  const p = portionFor(
      components,
      e,
      slot,
      boosters.filter((b) => !b.isSupplement),
    ),
    side = p.suggestions[0] ?? null;
  // Sized once more with all sides on the plate, so that dishBeside() gives the same dish when the plan is worked out again.
  const sides = [...p.floorAdditions, ...(side ? [side] : [])].reduce(
    (m, s) => add(m, s.adds),
    ZERO,
  );
  const grams = dishBeside(components, e, slot, sides),
    total = add(totalOf(components, grams), sides),
    gap = Math.max(0, p.target.proteinG - total.proteinG);
  return {
    ...p,
    side,
    grams,
    total,
    suggestions: [],
    proteinGapG: gap > PROTEIN_TOLERANCE_G ? gap : 0,
    floorMet: e.mode !== "floor" || total.kcal >= p.target.kcalMin,
    day: dayStatus(e.day, [...e.otherMeals, { slot, macros: total }]),
  };
}

/** How much to cook: sum of portions plus deliberate leftovers. batchFactor scales the recipe's raw ingredients. */
export function cookAmount(
  c: PlanComponent,
  recipeCookedG: number,
  portions: Pick<EaterPortion, "grams">[],
  extraServings: number,
): { cookedG: number; batchFactor: number } {
  const cookedG =
    portions.reduce((n, p) => n + (p.grams[c.id] ?? 0), 0) +
    extraServings * c.servingG;
  return { cookedG, batchFactor: cookedG / recipeCookedG };
}

/** The pot weighs something else than planned: same shares, same macros, new grams on the scale. */
export function reweigh(
  c: { cookedG: number; per100g: Macros },
  measuredG: number,
  portionG: Record<string, number>,
): { per100g: Macros; portionG: Record<string, number> } {
  const f = measuredG / c.cookedG;
  return {
    per100g: macrosOf(c.per100g, 100 / f),
    portionG: Object.fromEntries(
      Object.entries(portionG).map(([k, g]) => [k, Math.round(g * f)]),
    ),
  };
}

// ---- alternatives, for comparison only ------------------------------------------------------------------------------
/** Option A: everybody gets the same plate, scaled by calories. */
export function scaleWholePlate(
  components: PlanComponent[],
  e: Eater,
  slot: Slot,
): Record<string, number> {
  const t = mealTarget(e, slot),
    k = components.reduce(
      (n, c) => n + macrosOf(c.per100g, c.servingG).kcal,
      0,
    );
  const x = clamp(t.kcalTarget / k, 0.5, 2.2);
  return Object.fromEntries(
    components.map((c) => [c.id, Math.round((x * c.servingG) / 5) * 5]),
  );
}
/** Option C: exhaustive search on a 10 g grid for the smallest squared error. The best any optimizer could do. */
export function gridSearch(
  components: PlanComponent[],
  e: Eater,
  slot: Slot,
): Record<string, number> {
  const t = mealTarget(e, slot);
  let best: Record<string, number> = {},
    bestCost = Infinity;
  const rec = (i: number, g: Record<string, number>, m: Macros): void => {
    const c = components[i];
    if (!c) {
      const dev = components.reduce(
        (n, x) => n + ((g[x.id] ?? 0) / x.servingG - 1) ** 2,
        0,
      );
      const cost =
        3 * (Math.min(0, m.proteinG - t.proteinG) / t.proteinG) ** 2 +
        2 * ((m.kcal - t.kcalTarget) / t.kcalTarget) ** 2 +
        0.002 * dev;
      if (cost < bestCost) {
        bestCost = cost;
        best = { ...g };
      }
      return;
    }
    const { lo, hi } = limits(c);
    for (let q = Math.ceil(lo / 10) * 10; q <= hi; q += 10)
      rec(i + 1, { ...g, [c.id]: q }, add(m, macrosOf(c.per100g, q)));
  };
  rec(0, {}, ZERO);
  return best;
}
