// Portioning: one cooked meal, several eaters, each with their own target. Pure functions, no AI, no optimizer.
//
//   1. What should this meal give this eater?  (day target - the day's other meals) x this slot's share of what is still open.
//      A meal that is unknown (eaten elsewhere, no estimate) counts as an ordinary one: nobody's dinner is guessed bigger or smaller.
//   2. Same plate for everyone, scaled to their calories. If that is short of protein, swap carbs for the protein part.
//      Vegetables and sauce stay at one serving. The protein target is a minimum, so a protein-rich plate is never cut down.
//   3. Stay inside sane bounds, round to 5 g or whole pieces.
//   4. Still short of protein? Suggest a booster. An eater in "floor" mode never gets a plate below this meal's share of the
//      calorie floor, and `day` reports it if the whole day still ends below the floor because other meals were tiny.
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
  netProteinG: number;
  lessG: number;
  lessOf: string | null;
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
  notes: string[];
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

const limits = (c: PlanComponent): { lo: number; hi: number } => {
  const b = BOUNDS[c.role];
  return {
    lo: b.min * c.servingG,
    hi: Math.max(b.min * c.servingG, Math.min(b.max * c.servingG, b.capG)),
  };
};
/** Whole pieces, else 5 g. A spoon of dressing or a pinch of spice is finer: rounded to 5 g it would be cooked several times over. */
const step = (c: PlanComponent): number =>
  c.pieceG ?? (c.servingG >= 50 ? 5 : c.servingG >= 5 ? 1 : 0.1);
const roundTo = (c: PlanComponent, g: number, up: boolean): number => {
  const s = step(c),
    { lo, hi } = limits(c);
  let v = (up ? Math.ceil(g / s - 1e-9) : Math.round(g / s)) * s;
  if (v > hi + 1e-9 && v - s >= lo) v -= s;
  if (v < lo - 1e-9) v = Math.ceil(lo / s) * s;
  return Math.max(v, s);
};

export function portionFor(
  components: PlanComponent[],
  e: Eater,
  slot: Slot,
  boosters: Booster[],
  exact = false,
): EaterPortion {
  const t = mealTarget(e, slot),
    notes: string[] = [],
    floor = e.mode === "floor";
  const hasProtein = components.some((c) => c.role === "protein");
  const proteinPart = components.filter(
    (c) => c.role === "protein" || (c.role === "mixed" && !hasProtein),
  );
  const energyPart = components.filter(
    (c) => c.role === "carb" || (c.role === "mixed" && hasProtein),
  );
  const fixed = components.filter(
    (c) => c.role === "veg" || c.role === "sauce",
  );

  // A group scales as one thing; x = number of recipe servings.
  const perServing = (g: PlanComponent[]): Macros =>
    g.reduce((m, c) => add(m, macrosOf(c.per100g, c.servingG)), ZERO);
  const range = (g: PlanComponent[]): { lo: number; hi: number } => ({
    lo: Math.max(...g.map((c) => limits(c).lo / c.servingG)),
    hi: Math.min(...g.map((c) => limits(c).hi / c.servingG)),
  });
  const F = perServing(fixed),
    P = perServing(proteinPart),
    E = perServing(energyPart);
  const needK = t.kcalTarget - F.kcal,
    needP = t.proteinG - F.proteinG;
  let xP = 1,
    xE = 1;
  if (proteinPart.length && energyPart.length) {
    const rP = range(proteinPart),
      rE = range(energyPart);
    const same = needK / (P.kcal + E.kcal); // the recipe's own proportions
    const det = P.proteinG * E.kcal - E.proteinG * P.kcal;
    const forProtein =
      det > 1e-6 ? (needP * E.kcal - needK * E.proteinG) / det : same; // hits protein and calories exactly
    xP = clamp(exact ? forProtein : Math.max(same, forProtein), rP.lo, rP.hi);
    // Not enough room for that much protein inside kcalMax: calories win, a lean booster closes the rest.
    xP = clamp(
      xP,
      rP.lo,
      Math.max(rP.lo, (t.kcalMax - F.kcal - rE.lo * E.kcal) / P.kcal),
    );
    xE = clamp((needK - xP * P.kcal) / E.kcal, rE.lo, rE.hi);
    notes.push(
      forProtein > same + 0.02
        ? "more of the protein part, less of the carb part"
        : "same plate, scaled to calories",
    );
    if (xP >= rP.hi - 1e-9)
      notes.push("protein part at its largest sensible portion");
    if (xE <= rE.lo + 1e-9) notes.push("carb part at its smallest portion");
  } else {
    // One-pot dish: a single number to choose. Calories decide; go up to kcalMax if that brings more protein.
    const g = proteinPart.length ? proteinPart : energyPart,
      G = proteinPart.length ? P : E;
    if (g.length) {
      const r = range(g),
        byKcal = needK / G.kcal,
        byProtein = G.proteinG > 0 ? needP / G.proteinG : 0;
      const atMax = Number.isFinite(t.kcalMax)
        ? (t.kcalMax - F.kcal) / G.kcal
        : byKcal * 1.15;
      const x = clamp(Math.max(byKcal, Math.min(byProtein, atMax)), r.lo, r.hi);
      if (proteinPart.length) xP = x;
      else xE = x;
      notes.push("one part only: portion follows calories");
    }
  }

  const grams: Record<string, number> = {};
  for (const c of fixed) grams[c.id] = roundTo(c, c.servingG, false);
  for (const c of proteinPart) grams[c.id] = roundTo(c, xP * c.servingG, floor);
  for (const c of energyPart) grams[c.id] = roundTo(c, xE * c.servingG, floor);
  const sum = (): Macros =>
    components.reduce(
      (m, c) => add(m, macrosOf(c.per100g, grams[c.id] ?? 0)),
      ZERO,
    );

  // Hard floor: grow carbs, then the main part, then sides, until the floor is reached or everything is at its cap.
  if (floor)
    for (const c of [...energyPart, ...proteinPart, ...fixed])
      while (
        sum().kcal < t.kcalMin &&
        (grams[c.id] ?? 0) + step(c) <= limits(c).hi + 1e-9
      )
        grams[c.id] = (grams[c.id] ?? 0) + step(c);

  let total = sum();
  const floorAdditions: BoosterSuggestion[] = [];
  const usable = boosters.filter((b) => !(floor && b.isSupplement));
  if (floor && total.kcal < t.kcalMin) {
    notes.push(
      "this meal alone is too small: a side is added to reach the floor",
    );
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
            lessG: 0,
            lessOf: null,
            closesGap: false,
          });
        total = add(total, adds);
      }
  }

  const gap = Math.max(0, t.proteinG - total.proteinG);
  const suggestions =
    gap > PROTEIN_TOLERANCE_G
      ? suggestBoosters(
          usable,
          gap,
          total,
          t,
          [...energyPart, ...proteinPart.filter((c) => c.role === "mixed")],
          grams,
        )
      : [];
  return {
    eaterId: e.id,
    target: t,
    grams,
    total,
    proteinGapG: gap > PROTEIN_TOLERANCE_G ? gap : 0,
    suggestions,
    floorAdditions,
    floorMet: !floor || total.kcal >= t.kcalMin,
    day: dayStatus(e.day, [...e.otherMeals, { slot, macros: total }]),
    notes,
  };
}

/**
 * One or two servings of one product. If it does not fit under kcalMax, part of `swap` (rice, or the one-pot dish) comes off the plate.
 * Order: closes the gap with the fewest calories; otherwise brings the most protein.
 */
export function suggestBoosters(
  list: Booster[],
  gap: number,
  total: Macros,
  t: MealTarget,
  swap: PlanComponent[],
  grams: Record<string, number>,
): BoosterSuggestion[] {
  const from = swap[0],
    out: BoosterSuggestion[] = [];
  for (const b of list) {
    let best: BoosterSuggestion | null = null;
    for (const n of [1, 2]) {
      const g = n * b.servingG,
        adds = macrosOf(b.per100g, g),
        over = Math.max(0, total.kcal + adds.kcal - t.kcalMax);
      let lessG = 0;
      if (over > 0) {
        if (!from) break;
        const s = step(from);
        lessG = Math.ceil((over / from.per100g.kcal) * (100 / s)) * s;
        if ((grams[from.id] ?? 0) - lessG < limits(from).lo) break;
      }
      const net =
        adds.proteinG - (from ? (from.per100g.proteinG * lessG) / 100 : 0);
      if (net <= (best?.netProteinG ?? 2)) break;
      best = {
        productId: b.productId,
        name: b.name,
        grams: g,
        adds,
        netProteinG: net,
        lessG,
        lessOf: lessG > 0 && from ? from.id : null,
        closesGap: net >= gap - PROTEIN_TOLERANCE_G,
      };
      if (best.closesGap) break;
    }
    if (best) out.push(best);
  }
  return out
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
  if (side === null) return { ...p, side };
  const from = components.find((c) => c.id === side.lessOf),
    grams = { ...p.grams },
    less = from ? macrosOf(from.per100g, -side.lessG) : ZERO;
  if (from) grams[from.id] = (grams[from.id] ?? 0) - side.lessG;
  const total = add(add(p.total, side.adds), less),
    gap = Math.max(0, p.target.proteinG - total.proteinG);
  return {
    ...p,
    side,
    grams,
    total,
    suggestions: [],
    proteinGapG: gap > PROTEIN_TOLERANCE_G ? gap : 0,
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
