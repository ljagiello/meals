// Every change of a meal: what is sent, what the screens show at once, and how Undo takes it back.
// Everything is worked out at the tap, from the meal as the screen showed it. Each step may run twice: a retry repeats all of them.
import type { Slot } from "@/domain/drafts";
import type { MealGuess, PlannedMealInput } from "@/domain/plan";
import { entriesJson, guessJson, mealJson, seenJson } from "@/domain/rpc";
import type { IsoDate } from "@/lib/dates";
import { checkOutcome, NotWritten } from "@/lib/outcome";
import type { createClient } from "@/lib/supabase/client";
import {
  type Ate,
  entryAgain,
  entryFor,
  howOf,
  isOut,
  recordFrom,
  recordOf,
} from "./eaten";
import { type EatenRecord, linkedMeals, type Meal, seen } from "./meal";

type Client = ReturnType<typeof createClient>;
type Step = (supabase: Client) => Promise<void>;
export type Change = {
  steps: Step[];
  show: (meals: Meal[]) => Meal[];
  /** Said once it is saved. null = nothing to say. */
  text: string | null;
  undo?: () => Change;
};

// ---- the database functions -----------------------------------------------------------------------------------------

async function done(
  call: PromiseLike<{
    data: string | null;
    error: (Error & { code?: string }) | null;
  }>,
  ...alsoDone: string[]
) {
  const { data, error } = await call;
  // Somebody already has a meal at that time: the other phone planned the same day a moment earlier.
  if (error?.code === "23505") throw new NotWritten("changed_by_someone_else");
  if (error) throw error;
  checkOutcome(data ?? "", ...alsoDone);
}
const savePlan =
  (meals: PlannedMealInput[]): Step =>
  (supabase) =>
    done(supabase.rpc("save_plan", { p_meals: meals.map(mealJson) }));
const cancelMeal =
  (meal: Meal): Step =>
  (supabase) =>
    done(
      supabase.rpc("cancel_meal", {
        p_meal_id: meal.plan.id,
        p_expected: seenJson(seen(meal)),
      }),
      "cancelled",
    );
/** Takes back "as planned" records. What somebody typed in for others stays, and that is fine here. */
const unconfirm =
  (id: string): Step =>
  (supabase) =>
    done(
      supabase.rpc("unconfirm_meal", { p_meal_id: id }),
      "still_eaten",
      "cancelled",
    );
/** The parts get their ids from the database, so they are read right before they are needed. */
const record =
  (meal: Meal, entries: (meal: Meal) => ReturnType<typeof entryFor>[]): Step =>
  async (supabase) => {
    const { data, error } = await supabase
      .from("planned_components")
      .select("id, position")
      .eq("planned_meal_id", meal.plan.id);
    if (error) throw error;
    const partIds = Object.fromEntries(data.map((p) => [p.position, p.id]));
    const all = entries({ ...meal, partIds }).flatMap((e) => (e ? [e] : []));
    await done(
      supabase.rpc("record_intake", {
        p_meal_id: meal.plan.id,
        p_expected: seenJson(seen(meal)),
        p_entries: entriesJson(all),
      }),
    );
  };

// ---- what the screens show meanwhile --------------------------------------------------------------------------------

type Look = Pick<Meal, "shortTitle" | "minutes">;
/** The meal as it will come back from the database. */
export const shown = (
  plan: PlannedMealInput,
  look: Look,
  before?: Meal,
): Meal => ({
  shortTitle: look.shortTitle,
  minutes: look.minutes,
  plan: { ...plan, expected: null },
  status: "planned",
  partIds: {},
  records: before?.records ?? [],
});
const swap =
  (next: Meal) =>
  (meals: Meal[]): Meal[] =>
    meals.map((meal) => (meal.plan.id === next.plan.id ? next : meal));

/** Puts these meals back exactly as they were. `now` = the changed one as it should stand in the database before. */
function backTo(before: Meal, now: Meal, linked: Meal[]): Step[] {
  const expected = (meal: Meal) =>
    seen(meal.plan.id === now.plan.id ? now : meal);
  const steps = [
    savePlan(
      linked.map((meal) => ({ ...meal.plan, expected: expected(meal) })),
    ),
  ];
  // save_plan() brings a meal back; one that was canceled before has to be canceled again.
  return before.status === "cancelled"
    ? [...steps, cancelMeal({ ...before, status: "planned" })]
    : steps;
}
/** The meals an Undo has to write: this one, and those tied to it that nobody ate yet. What was eaten does not change any more. */
const toRestore = (all: Meal[], meal: Meal) =>
  linkedMeals(all, meal).filter((m) => m === meal || m.status === "planned");
const undoOf =
  (before: Meal, now: Meal, linked: Meal[], more: Step[] = []) =>
  (): Change => ({
    steps: [...backTo(before, now, linked), ...more],
    show: (meals) => linked.reduce((list, meal) => swap(meal)(list), meals),
    text: null,
  });

// ---- the changes ----------------------------------------------------------------------------------------------------

/** New meals: "Plan more days", or a dish for an empty evening. */
export function addMeals(
  meals: { plan: PlannedMealInput; look: Look }[],
  text: string,
): Change {
  const added = meals.map(({ plan, look }) => shown(plan, look));
  const ids = new Set(added.map((meal) => meal.plan.id));
  return {
    steps: [savePlan(meals.map(({ plan }) => plan))],
    show: (list) => [
      ...list.filter((meal) => !ids.has(meal.plan.id)),
      ...added,
    ],
    text,
    undo: () => ({
      steps: [
        (supabase) =>
          done(
            supabase.rpc("remove_meals", {
              p_meals: added.map((meal) => ({
                id: meal.plan.id,
                recipe_id: meal.plan.recipeId,
                title: meal.plan.title,
                date: meal.plan.date,
                slot: meal.plan.slot,
              })),
            }),
            "removed",
          ),
      ],
      show: (list) => list.filter((meal) => !ids.has(meal.plan.id)),
      text: null,
    }),
  };
}

/**
 * Another dish for a meal that is there. `all` = the meals tied to it as leftovers, as they are now.
 * If somebody recorded what they ate of the old dish, that has to go first; Undo writes it again.
 */
export function replaceDish(
  meal: Meal,
  plan: PlannedMealInput,
  look: Look,
  all: Meal[],
  text: string,
): Change {
  const linked = toRestore(all, meal);
  const eaten = meal.records.filter(
    (r) => r.status === "as_planned" || r.status === "changed",
  );
  const now = shown(plan, look, {
    ...meal,
    records: meal.records.filter((r) => !eaten.includes(r)),
  });
  const clear: Step[] =
    meal.status === "cooked"
      ? [
          ...(eaten.length > 0
            ? [
                record(meal, (m) =>
                  eaten.map((r) => entryFor(m, r.eaterId, { how: "planned" })),
                ),
              ]
            : []),
          unconfirm(meal.plan.id),
        ]
      : [];
  // A canceled meal is brought back; replace_meal() refuses that.
  const write: Step =
    meal.status === "cancelled"
      ? savePlan([plan])
      : (supabase) =>
          done(
            supabase.rpc("replace_meal", {
              p_expected: seenJson({ ...seen(meal), status: "planned" }),
              p_meal: mealJson(plan),
            }),
          );
  const again =
    eaten.length > 0
      ? [record(meal, (m) => eaten.map((r) => entryAgain(m, r)))]
      : [];
  return {
    steps: [...clear, write],
    show: swap(now),
    text,
    undo: undoOf(meal, now, linked, again),
  };
}

/** Everybody eats out. */
export function cancelForAll(meal: Meal, all: Meal[], text: string): Change {
  const now: Meal = { ...meal, status: "cancelled" };
  return {
    steps: [cancelMeal(meal)],
    show: swap(now),
    text,
    undo: undoOf(meal, now, toRestore(all, meal)),
  };
}

/** One person eats out. The last one to leave cancels the meal. */
export function leave(
  meal: Meal,
  eaterId: string,
  guess: MealGuess | null,
  all: Meal[],
  text: string,
): Change {
  const eaters = meal.plan.eaters.map((e) =>
    e.eaterId === eaterId
      ? { ...e, status: "away" as const, estimate: guess }
      : e,
  );
  const now: Meal = {
    ...meal,
    plan: { ...meal.plan, eaters },
    status: eaters.every((e) => e.status === "away")
      ? "cancelled"
      : meal.status,
  };
  return {
    steps: [
      (supabase) =>
        done(
          supabase.rpc("cancel_for_eater", {
            p_meal_id: meal.plan.id,
            p_expected: seenJson(seen(meal)),
            p_eater_id: eaterId,
            p_estimate: guess ? guessJson(guess) : null,
          }),
          "cancelled",
        ),
    ],
    show: swap(now),
    text,
    undo: undoOf(meal, now, toRestore(all, meal)),
  };
}

/** Somebody eats at home after all: `plan` comes from joinMeal(). */
export function join(
  meal: Meal,
  plan: PlannedMealInput,
  all: Meal[],
  text: string,
): Change {
  const now = { ...shown(plan, meal, meal), partIds: meal.partIds };
  return {
    steps: [savePlan([plan])],
    show: swap(now),
    text,
    undo: undoOf(meal, now, toRestore(all, meal)),
  };
}

/** The steps that make the record of one person say `ate`. */
function say(meal: Meal, eaterId: string, ate: Ate): Step[] {
  const write = record(meal, (m) => [entryFor(m, eaterId, ate)]);
  // Nothing was different: the record goes, and the meal counts as planned like any other.
  return ate.how === "planned" ? [write, unconfirm(meal.plan.id)] : [write];
}
function withRecord(meal: Meal, eaterId: string, ate: Ate): Meal {
  const others = meal.records.filter((r) => r.eaterId !== eaterId);
  const entry = ate.how === "planned" ? null : entryFor(meal, eaterId, ate);
  const records = entry ? [...others, recordFrom(meal, entry)] : others;
  const isEaten = records.some((r) => r.status === "changed");
  return {
    ...meal,
    records,
    status:
      meal.status === "cancelled"
        ? "cancelled"
        : isEaten
          ? "cooked"
          : "planned",
  };
}

/** One person ate less, more, nothing or something else, or as planned after all. */
export function recordEaten(
  meal: Meal,
  eaterId: string,
  ate: Ate,
  text: string,
): Change {
  const before: EatenRecord | null = recordOf(meal, eaterId);
  const nothingSaid: Ate = { how: isOut(meal, eaterId) ? "out" : "planned" };
  return {
    steps: say(meal, eaterId, ate),
    show: swap(withRecord(meal, eaterId, ate)),
    text,
    undo: () => ({
      steps:
        before && howOf(meal, eaterId)
          ? [record(meal, (m) => [entryAgain(m, before)])]
          : say(meal, eaterId, nothingSaid),
      show: swap(meal),
      text: null,
    }),
  };
}

/** Somebody who was marked as eating out ate here after all. */
export function ateHere(
  meal: Meal,
  eaterId: string,
  plan: PlannedMealInput,
  all: Meal[],
  text: string,
): Change {
  const change = join(meal, plan, all, text);
  const before = recordOf(meal, eaterId);
  if (!before) return change;
  const now: Meal = { ...meal, plan, status: "planned" };
  return {
    ...change,
    steps: [...change.steps, ...say(now, eaterId, { how: "planned" })],
    show: (meals) =>
      change.show(meals).map((m) =>
        m.plan.id === meal.plan.id
          ? {
              ...m,
              records: m.records.filter((r) => r.eaterId !== eaterId),
            }
          : m,
      ),
    undo: () => {
      const undo = change.undo?.();
      return {
        steps: [
          ...(undo?.steps ?? []),
          record(meal, (m) => [entryAgain(m, before)]),
        ],
        show: swap(meal),
        text: null,
      };
    },
  };
}

/** "Not for a while": the dish is not offered for 30 days. */
export function notForAWhile(
  dislike: {
    id: string;
    eaterId: string;
    recipeId: string;
    from: IsoDate;
    until: IsoDate;
  },
  text: string,
): Change {
  return {
    steps: [
      async (supabase) => {
        const { error } = await supabase.from("reactions").upsert({
          id: dislike.id,
          eater_id: dislike.eaterId,
          recipe_id: dislike.recipeId,
          reaction: "dislike",
          from_date: dislike.from,
          until_date: dislike.until,
        });
        if (error) throw error;
      },
    ],
    show: (meals) => meals,
    text,
    undo: () => ({
      steps: [
        async (supabase) => {
          const { error } = await supabase
            .from("reactions")
            .delete()
            .eq("id", dislike.id);
          if (error) throw error;
        },
      ],
      show: (meals) => meals,
      text: null,
    }),
  };
}

/** One change made of several, one after the other. Undo takes them back from the last to the first. */
export const both = (first: Change, second: Change): Change => ({
  steps: [...first.steps, ...second.steps],
  show: (meals) => second.show(first.show(meals)),
  text: second.text,
  undo: () => {
    const later = second.undo?.();
    const earlier = first.undo?.();
    return {
      steps: [...(later?.steps ?? []), ...(earlier?.steps ?? [])],
      show: (meals) => {
        const back = later ? later.show(meals) : meals;
        return earlier ? earlier.show(back) : back;
      },
      text: null,
    };
  },
});
export type MealTime = { date: IsoDate; slot: Slot };
