// Suggestions and replacements: a plain weighted score with visible reasons. No AI, no randomness.
import type { FoodGroup, Slot } from "./drafts.ts";
import { SLOT_SHARE } from "./portioning.ts";

export type Ingredient = {
  productId: string;
  foodGroup: FoodGroup;
  isFresh: boolean;
}; // isFresh: not a staple, worth using up
export type Candidate = {
  id: string;
  title: string;
  slots: Slot[];
  kcal: number;
  proteinG: number; // per serving
  mainProteinId: string | null; // product that brings the most protein
  ingredients: Ingredient[];
  lastCookedOn: string | null; // ISO date
  ratings: Record<string, number>; // eaterId -> -1 | 0 | 1 | 2, the lasting opinion
};
/** An opinion for a few days about one recipe, one product or a whole food group ("no fish until Friday"). Separate from the rating. */
export type Reaction = {
  eaterId: string;
  reaction: "like" | "dislike";
  from: string;
  until: string;
  recipeId?: string;
  productId?: string;
  foodGroup?: FoodGroup;
};
export type Context = {
  date: string;
  slot: Slot;
  cooldownDays: number;
  eaterIds: string[]; // who eats this meal; people who are away have no say, except about a dish put aside
  neededDensity: number; // protein the adults need in this slot, in g per 100 kcal; 0 = nobody has targets yet
  // the other planned days, without the meal being replaced; dates[i] is the day of recipeIds[i]
  plan: {
    recipeIds: string[];
    mainProteinIds: string[];
    dates?: (string | null)[];
  };
  home: Record<string, "have" | "check" | "list">; // productId -> from home_check(): at home, maybe at home, already on the list
  reactions: Reaction[];
};
export const WEIGHTS = {
  protein: 30,
  freshness: 20,
  taste: 20,
  home: 20,
  variety: 10,
} as const;
export type Scored = {
  id: string;
  title: string;
  score: number;
  parts: Record<
    keyof typeof WEIGHTS,
    number
  > /** Shown to people, so food only: protein counts in the score but is never a reason on the screen. */;
  reasons: string[];
};

const days = (a: string, b: string): number =>
  Math.round((Date.parse(a) - Date.parse(b)) / 86400000);
const TASTE: Record<string, number> = { "-1": 0, "0": 0.5, "1": 0.8, "2": 1 };
const AT_HOME = { have: 1, check: 0.5, list: 0.5 } as const;
/** "Not for a while" about a dish holds for the whole household, whoever tapped it. Everything else counts for the people at the table. */
const active = (x: Context): Reaction[] =>
  x.reactions.filter(
    (r) =>
      ((r.reaction === "dislike" && r.recipeId !== undefined) ||
        x.eaterIds.includes(r.eaterId)) &&
      r.from <= x.date &&
      x.date <= r.until,
  );

/** Why a recipe is not offered at all, or null. Pinned meals are never sent here. */
export function excluded(c: Candidate, x: Context): string | null {
  if (!c.slots.includes(x.slot)) return "other meal type";
  if (x.plan.recipeIds.includes(c.id)) return "already planned";
  for (const r of active(x))
    if (r.reaction === "dislike") {
      if (r.recipeId === c.id) return "not wanted right now";
      const hit = c.ingredients.find(
        (i) => i.productId === r.productId || i.foodGroup === r.foodGroup,
      );
      if (hit)
        return `someone does not want ${r.foodGroup ?? hit.productId} right now`;
    }
  if (x.eaterIds.length > 0 && x.eaterIds.every((e) => c.ratings[e] === -1))
    return "nobody here likes it";
  return null;
}

/** Protein in g per 100 kcal. */
const densityOf = (c: Candidate): number =>
  c.kcal > 0 ? (100 * c.proteinG) / c.kcal : 0;

export function score(c: Candidate, x: Context): Scored {
  const density = densityOf(c);
  const since = c.lastCookedOn === null ? null : days(x.date, c.lastCookedOn);
  const tastes = x.eaterIds.map((e) => TASTE[String(c.ratings[e] ?? 0)] ?? 0.5);
  const liked = active(x).some(
    (r) => r.recipeId === c.id && r.reaction === "like",
  );
  const same = x.plan.mainProteinIds.filter(
    (id) => id === c.mainProteinId,
  ).length;
  const fresh = c.ingredients.filter((i) => i.isFresh),
    at = fresh.map((i) => x.home[i.productId]);
  const parts = {
    // Without targets, or without numbers for the dish, protein says nothing: neither good nor bad.
    protein:
      x.neededDensity > 0 && c.kcal > 0
        ? Math.min(1, density / x.neededDensity)
        : 0.5,
    freshness:
      since === null
        ? 0.8
        : Math.max(0, Math.min(1, since / Math.max(1, x.cooldownDays))),
    taste: liked
      ? 1
      : tastes.length
        ? tastes.reduce((a, b) => a + b, 0) / tastes.length
        : 0.5,
    home: fresh.length
      ? at.reduce((n, s) => n + (s ? AT_HOME[s] : 0), 0) / fresh.length
      : 0,
    variety: c.mainProteinId === null ? 0.5 : Math.max(0, 1 - 0.5 * same),
  };
  const reasons: string[] = [],
    have = at.filter((s) => s === "have").length;
  if (have > 0)
    reasons.push(`${have} of ${fresh.length} fresh ingredients at home`);
  if (liked) reasons.push("someone asked for it");
  if (since === null) reasons.push("not cooked yet");
  else if (since < x.cooldownDays) reasons.push(`cooked ${since} days ago`);
  if (same > 0) reasons.push("same main food again");
  const total = (Object.keys(WEIGHTS) as (keyof typeof WEIGHTS)[]).reduce(
    (n, k) => n + WEIGHTS[k] * parts[k],
    0,
  );
  return {
    id: c.id,
    title: c.title,
    score: Math.round(total * 10) / 10,
    parts,
    reasons,
  };
}

export function rank(list: Candidate[], x: Context): Scored[] {
  return list
    .filter((c) => excluded(c, x) === null)
    .map((c) => score(c, x))
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
}

/** Days between this date and the nearest other day that has or had the dish. */
function daysApart(c: Candidate, x: Context): number {
  const planned = x.plan.recipeIds.flatMap((id, i) =>
    id === c.id ? [x.plan.dates?.[i] ?? null] : [],
  );
  const apart = [...planned, c.lastCookedOn].flatMap((date) =>
    date === null ? [] : [Math.abs(days(x.date, date))],
  );
  return Math.min(Infinity, ...apart);
}

/**
 * Everything that can be offered for one meal, best first: rank(), then the dishes that are planned on another day, the one farthest away
 * first. A household with few recipes eats some of them twice a week; that beats an empty day. Never twice on the same day.
 */
export function options(list: Candidate[], x: Context): Scored[] {
  const again = { ...x, plan: { ...x.plan, recipeIds: [] } };
  const repeats = list
    .filter(
      (c) =>
        x.plan.recipeIds.includes(c.id) &&
        excluded(c, again) === null &&
        daysApart(c, x) > 0,
    )
    .map((c) => ({ apart: daysApart(c, x), scored: score(c, x) }))
    .sort(
      (a, b) =>
        // subtracting would give NaN when neither has a date
        Number(b.apart > a.apart) - Number(b.apart < a.apart) ||
        b.scored.score - a.scored.score ||
        a.scored.title.localeCompare(b.scored.title),
    );
  return [...rank(list, x), ...repeats.map((r) => r.scored)];
}

type OpenMeal = { date: string; slot: Slot } & Partial<
  Pick<Context, "eaterIds" | "neededDensity">
>;
/** With few recipes, dinner gets the best one. */
const FIRST: Record<Slot, number> = { dinner: 0, lunch: 1, breakfast: 2 };

/**
 * A plate is never bent to reach the protein of the day, so the dishes of one day have to make up for each other: after a lean dinner the
 * open meals need more of it, after a rich one less. `chosen` = the dishes picked for this day, `open` = the meals still to be picked.
 */
function stillNeeded(
  needed: number,
  chosen: { slot: Slot; dish: Candidate }[],
  open: Slot[],
): number {
  const share = (slots: Slot[]): number =>
    slots.reduce((sum, slot) => sum + SLOT_SHARE[slot], 0);
  // Nobody has targets, or the dish has no numbers: nothing to make up for.
  if (needed <= 0) return needed;
  const missing = chosen
    .filter(({ dish }) => dish.kcal > 0)
    .reduce(
      (sum, { slot, dish }) =>
        sum + SLOT_SHARE[slot] * (needed - densityOf(dish)),
      0,
    );
  return Math.max(0.1, needed + missing / share(open));
}

/**
 * Fill open slots of the next days, day by day. Planned and pinned meals are already in x.plan, so they only influence the choice.
 * The answer has the order of `open`. pick = null: no dish suits, for example because the household has no breakfast yet.
 */
export function fillDays<T extends OpenMeal>(
  open: T[],
  list: Candidate[],
  x: Omit<Context, "date" | "slot">,
): (T & { pick: Scored | null })[] {
  const plan = {
    recipeIds: [...x.plan.recipeIds],
    mainProteinIds: [...x.plan.mainProteinIds],
    dates: x.plan.recipeIds.map((_, i) => x.plan.dates?.[i] ?? null),
  };
  const picks = new Map<T, Scored | null>();
  const chosen: { date: string; slot: Slot; dish: Candidate }[] = [];
  const order = [...open].sort(
    (a, b) => a.date.localeCompare(b.date) || FIRST[a.slot] - FIRST[b.slot],
  );
  for (const o of order) {
    const neededDensity = stillNeeded(
      o.neededDensity ?? x.neededDensity,
      chosen.filter((c) => c.date === o.date),
      order
        .filter((other) => other.date === o.date && !picks.has(other))
        .map((other) => other.slot),
    );
    const pick = options(list, { ...x, ...o, neededDensity, plan })[0] ?? null;
    picks.set(o, pick);
    const c = pick ? list.find((l) => l.id === pick.id) : undefined;
    if (!c) continue;
    chosen.push({ date: o.date, slot: o.slot, dish: c });
    plan.recipeIds.push(c.id);
    plan.dates.push(o.date);
    if (c.mainProteinId) plan.mainProteinIds.push(c.mainProteinId);
  }
  return open.map((o) => ({ ...o, pick: picks.get(o) ?? null }));
}
