// "Something was different": what a person says about one meal -> the record, and a record -> the words on the screen. Pure.
import {
  GUESS_SIZE,
  type IntakeEntry,
  type MealGuess,
  type PlannedMealInput,
} from "@/domain/plan";
import {
  EATING_OUT,
  type EatenRecord,
  type EstimatedMeal,
  type Meal,
} from "./meal";

/** What was said about one person. "planned" and "out" need no record: that is how the meal was planned. A guess of null counts as an ordinary meal once the person has a target. */
export type Ate =
  | { how: "planned" | "less" | "more" | "nothing" | "out" }
  | { how: "other"; title: string; guess: EstimatedMeal | null };

export const recordOf = (meal: Meal, eaterId: string) =>
  meal.records.find((record) => record.eaterId === eaterId) ?? null;

/** Marked as eating elsewhere, or everybody was. */
export const isOut = ({ plan, status }: Meal, eaterId: string): boolean =>
  status === "cancelled" ||
  !plan.eaters.some((e) => e.eaterId === eaterId && e.status === "eating");

const plateOf = (plan: PlannedMealInput, eaterId: string) =>
  plan.portions.filter((p) => p.eaterId === eaterId);
const tenth = (grams: number) => Math.round(grams * 10) / 10;

/** The same words as for a meal elsewhere: less = x 0.7, more = x 1.5, sides included. */
const FACTOR = { less: GUESS_SIZE.small, more: GUESS_SIZE.big };

/** The entry for record_intake(). null = the parts of this meal are not loaded yet. */
export function entryFor(
  meal: Meal,
  eaterId: string,
  ate: Ate,
): IntakeEntry | null {
  const entry = (
    status: IntakeEntry["status"],
    title: string | null = null,
    items: IntakeEntry["items"] = [],
  ): IntakeEntry => ({ eaterId, status, title, note: null, items });
  switch (ate.how) {
    case "planned":
      return entry("as_planned");
    case "nothing":
      return entry("skipped");
    case "out": {
      const guess = meal.plan.eaters.find(
        (e) => e.eaterId === eaterId,
      )?.estimate;
      return entry("elsewhere", null, guess ? [guess] : []);
    }
    case "other":
      return entry(
        "elsewhere",
        ate.title.slice(0, 160),
        ate.guess ? [ate.guess] : [],
      );
    default: {
      const factor = FACTOR[ate.how];
      const parts = plateOf(meal.plan, eaterId).map((portion) => ({
        plannedComponentId: meal.partIds[portion.position],
        grams: tenth(portion.grams * factor),
      }));
      const items: IntakeEntry["items"] = [];
      for (const { plannedComponentId, grams } of parts) {
        if (!plannedComponentId) return null;
        items.push({ plannedComponentId, grams });
      }
      for (const side of meal.plan.boosters)
        if (side.eaterId === eaterId)
          items.push({
            productId: side.productId,
            grams: tenth(side.grams * factor),
          });
      return entry("changed", null, items);
    }
  }
}

/** The entry that puts a record back, for Undo. null = this record cannot be written again. */
export function entryAgain(
  meal: Meal,
  record: EatenRecord,
): IntakeEntry | null {
  const items: IntakeEntry["items"] = [];
  for (const item of record.items) {
    if (item.kind === "estimate") {
      if (item.estimate) items.push(item.estimate);
      continue;
    }
    if (item.grams === null) return null;
    if (item.kind === "extra") {
      if (!item.productId) return null;
      items.push({ productId: item.productId, grams: item.grams });
      continue;
    }
    const part = meal.plan.components.find((c) => c.name === item.name);
    const plannedComponentId = part && meal.partIds[part.position];
    if (!plannedComponentId) return null;
    items.push({ plannedComponentId, grams: item.grams });
  }
  const { eaterId, status, title, note } = record;
  return {
    eaterId,
    status,
    title,
    note,
    items: status === "as_planned" || status === "skipped" ? [] : items,
  };
}

/** What the screens say about one person, or null: nothing was different. */
export function howOf(meal: Meal, eaterId: string): Ate | null {
  const record = recordOf(meal, eaterId);
  if (!record) return null;
  switch (record.status) {
    case "as_planned":
      return null;
    case "skipped":
      return { how: "nothing" };
    case "changed": {
      const eaten = record.items
        .filter((item) => item.kind === "part")
        .reduce((sum, item) => sum + (item.grams ?? 0), 0);
      const planned = plateOf(meal.plan, eaterId).reduce(
        (sum, p) => sum + p.grams,
        0,
      );
      // Rounding to 0.1 g is not a difference.
      if (Math.abs(eaten - planned) < 1) return null;
      return { how: eaten < planned ? "less" : "more" };
    }
    default:
      return record.title
        ? {
            how: "other",
            title: record.title,
            guess: record.items[0]?.estimate ?? null,
          }
        : { how: "out" };
  }
}

/** Ate out, with or without a word about how big that meal was. */
export const ateOut = (ate: Ate): boolean =>
  ate.how === "out" || (ate.how === "other" && ate.title === EATING_OUT);

/** The record as it will be, so that the screen can show it at once. */
export const recordFrom = (meal: Meal, entry: IntakeEntry): EatenRecord => ({
  eaterId: entry.eaterId,
  status: entry.status,
  title: entry.title,
  note: entry.note,
  items: entry.items.map((item): EatenRecord["items"][number] => {
    if ("plannedComponentId" in item) {
      const part = meal.plan.components.find(
        (c) => meal.partIds[c.position] === item.plannedComponentId,
      );
      return {
        kind: "part",
        name: part?.name ?? "",
        productId: null,
        grams: item.grams,
        kcal: null,
        estimate: null,
      };
    }
    if ("productId" in item)
      return {
        kind: "extra",
        name: "",
        productId: item.productId,
        grams: item.grams,
        kcal: null,
        estimate: null,
      };
    return {
      kind: "estimate",
      name: item.name,
      productId: null,
      grams: null,
      kcal: item.kcal,
      estimate: item,
    };
  }),
});

/** Which of the three sizes a guess is, if it is one of this person's ordinary meals. */
export const sizeOf = (
  guess: { kcal: number } | null,
  sizes: Record<keyof typeof GUESS_SIZE, MealGuess | null>,
): keyof typeof GUESS_SIZE | null => {
  if (!guess) return "normal";
  for (const size of ["small", "normal", "big"] as const)
    if (sizes[size]?.kcal === guess.kcal) return size;
  return null;
};
