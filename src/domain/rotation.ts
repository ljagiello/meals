// Suggestions and replacements: a plain weighted score with visible reasons. No AI, no randomness.
import type { FoodGroup, Slot } from "./drafts.ts";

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
  eaterIds: string[]; // who eats this meal; people who are away have no say
  neededDensity: number; // protein the adults need in this slot, in g per 100 kcal
  plan: { recipeIds: string[]; mainProteinIds: string[] }; // the other planned days, without the meal being replaced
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
const active = (x: Context): Reaction[] =>
  x.reactions.filter(
    (r) =>
      x.eaterIds.includes(r.eaterId) && r.from <= x.date && x.date <= r.until,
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

export function score(c: Candidate, x: Context): Scored {
  const density = c.kcal > 0 ? (100 * c.proteinG) / c.kcal : 0;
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
    protein: Math.min(1, density / x.neededDensity),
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

/** Fill open slots of the next days in date order. Planned and pinned meals are already in x.plan, so they only influence the choice. */
export function fillDays(
  open: { date: string; slot: Slot }[],
  list: Candidate[],
  x: Omit<Context, "date" | "slot">,
): { date: string; slot: Slot; pick: Scored | null }[] {
  const plan = structuredClone(x.plan);
  return open.map((o) => {
    const pick = rank(list, { ...x, ...o, plan })[0] ?? null,
      c = pick ? list.find((l) => l.id === pick.id) : undefined;
    if (c) {
      plan.recipeIds.push(c.id);
      if (c.mainProteinId) plan.mainProteinIds.push(c.mainProteinId);
    }
    return { ...o, pick };
  });
}
