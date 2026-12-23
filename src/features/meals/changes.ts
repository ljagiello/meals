// Every change of a meal: what is sent, what the screens show at once, and how Undo takes it back.
// Everything is worked out at the tap, from the meal as the screen showed it. Each step may run twice: its answer can get lost.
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
  isOut,
  recordFrom,
  recordOf,
} from "./eaten";
import {
  type EatenRecord,
  type EstimatedMeal,
  linkedMeals,
  type Meal,
  seen,
  tableSeen,
} from "./meal";
import { leaveMeal, withNobody } from "./planner";

type Client = ReturnType<typeof createClient>;
type Step = (supabase: Client) => Promise<void>;
export type Change = {
  steps: Step[];
  show: (meals: Meal[]) => Meal[];
  /** Said once it is saved. null = nothing to say. */
  text: string | null;
  undo?: () => Change;
};

const finished = new WeakMap<Change, number>();
/** Carries out a change. After a failure it goes on with the step that failed: the ones before it already changed the meal. */
export async function carryOut(change: Change, supabase: Client) {
  for (const [i, step] of change.steps.entries()) {
    if (i < (finished.get(change) ?? 0)) continue;
    await step(supabase);
    finished.set(change, i + 1);
  }
}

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
const isDish = ({ status }: EatenRecord) =>
  status === "as_planned" || status === "changed";
/** The meal as it will come back from the database. Somebody's record of eating the dish makes it a cooked one. */
const shown = (
  plan: PlannedMealInput,
  look: Look,
  records: EatenRecord[] = [],
): Meal => ({
  shortTitle: look.shortTitle,
  minutes: look.minutes,
  plan: { ...plan, expected: null },
  status: records.some(isDish) ? "cooked" : "planned",
  partIds: {},
  records,
});
const swap =
  (next: Meal) =>
  (meals: Meal[]): Meal[] =>
    meals.map((meal) => (meal.plan.id === next.plan.id ? next : meal));

/**
 * The database plans no meal again that somebody recorded as eaten. So those records go first, and those that still hold for the
 * meal as it is afterwards are written again.
 */
const rewrite = (from: Meal, to: Meal, write: Step[]): Step[] => {
  const before = from.records.filter(isDish);
  const after = to.records.filter(isDish);
  return [
    ...(before.length > 0
      ? [
          record(from, (m) =>
            before.map((r) => entryFor(m, r.eaterId, { how: "planned" })),
          ),
        ]
      : []),
    ...(from.status === "cooked" ? [unconfirm(from.plan.id)] : []),
    ...write,
    ...(after.length > 0
      ? [record(to, (m) => after.map((r) => entryAgain(m, r)))]
      : []),
  ];
};

/** Undo: puts the meal back exactly as it was, and those tied to it that nobody ate yet. What was eaten does not change any more. */
const undoOf = (before: Meal, now: Meal, all: Meal[]) => (): Change => {
  const linked = linkedMeals(all, before).filter(
    (m) => m === before || m.status === "planned",
  );
  const back = savePlan(
    linked.map((meal) => ({
      ...meal.plan,
      expected: tableSeen(meal === before ? now : meal),
    })),
  );
  return {
    // save_plan() brings a meal back; one that was canceled before has to be canceled again.
    steps: rewrite(
      now,
      before,
      before.status === "cancelled"
        ? [back, cancelMeal({ ...before, status: "planned" })]
        : [back],
    ),
    show: (meals) => linked.reduce((list, meal) => swap(meal)(list), meals),
    text: null,
  };
};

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
                eating: tableSeen(meal).eating,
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
 * Another dish for a meal that is there. `all` = the meals tied to it as leftovers, as they are now. What somebody recorded about
 * the old dish does not hold for the new one.
 */
export function replaceDish(
  meal: Meal,
  plan: PlannedMealInput,
  look: Look,
  all: Meal[],
  text: string,
): Change {
  const now = shown(
    plan,
    look,
    meal.records.filter((r) => !isDish(r)),
  );
  // A canceled meal is brought back; replace_meal() refuses that.
  const write: Step =
    meal.status === "cancelled"
      ? savePlan([plan])
      : (supabase) =>
          done(
            supabase.rpc("replace_meal", {
              p_expected: seenJson(tableSeen(meal)),
              p_meal: mealJson(plan),
            }),
          );
  return {
    steps: rewrite(meal, now, [write]),
    show: swap(now),
    text,
    undo: undoOf(meal, now, all),
  };
}

/** Everybody eats out. */
export function cancelForAll(meal: Meal, all: Meal[], text: string): Change {
  const now: Meal = {
    ...meal,
    plan: withNobody(meal.plan),
    status: "cancelled",
    records: meal.records.filter((r) => !isDish(r)),
  };
  return {
    steps: rewrite(meal, now, [cancelMeal(meal)]),
    show: swap(now),
    text,
    undo: undoOf(meal, now, all),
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
  const plan = leaveMeal(meal.plan, eaterId, guess);
  const after = shown(
    plan,
    meal,
    meal.records.filter((r) => r.eaterId !== eaterId || !isDish(r)),
  );
  const now: Meal = {
    ...after,
    partIds: meal.partIds,
    status: plan.eaters.every((e) => e.status === "away")
      ? "cancelled"
      : after.status,
  };
  const write: Step = (supabase) =>
    done(
      supabase.rpc("cancel_for_eater", {
        p_meal_id: meal.plan.id,
        p_expected: seenJson(seen(meal)),
        p_eater_id: eaterId,
        p_estimate: guess ? guessJson(guess) : null,
      }),
      "cancelled",
    );
  return {
    steps: rewrite(meal, now, [write]),
    show: swap(now),
    text,
    undo: undoOf(meal, now, all),
  };
}

/** The record of one person. If nobody ate of the dish any more, it counts as planned again, not as cooked. */
const write = (
  meal: Meal,
  entry: (meal: Meal) => ReturnType<typeof entryFor>,
  status: EatenRecord["status"],
): Step[] => [
  record(meal, (m) => [entry(m)]),
  ...(status === "changed" ? [] : [unconfirm(meal.plan.id)]),
];
/** No record at all: the meal counts as it was planned, at the table or elsewhere. */
function forget(meal: Meal, eaterId: string): Step[] {
  if (!isOut(meal, eaterId))
    return write(
      meal,
      (m) => entryFor(m, eaterId, { how: "planned" }),
      "as_planned",
    );
  return [
    // First without anything eaten, so that food from the kitchen goes back there.
    ...write(meal, (m) => entryFor(m, eaterId, { how: "nothing" }), "skipped"),
    async (supabase) => {
      const { error } = await supabase
        .from("intake_meals")
        .delete()
        .eq("planned_meal_id", meal.plan.id)
        .eq("eater_id", eaterId);
      if (error) throw error;
    },
  ];
}

/**
 * One person ate less, more, nothing or something else, or as planned after all. `better` = a closer guess for typed words, which
 * takes a moment; without an answer the one in `ate` counts.
 */
export function recordEaten(
  meal: Meal,
  eaterId: string,
  ate: Ate,
  text: string,
  better?: () => Promise<EstimatedMeal | null>,
): Change {
  const before = recordOf(meal, eaterId);
  const isForgotten = ate.how === "planned" || ate.how === "out";
  const entry = isForgotten ? null : entryFor(meal, eaterId, ate);
  const others = meal.records.filter((r) => r.eaterId !== eaterId);
  const records = entry ? [...others, recordFrom(meal, entry)] : others;
  const now: Meal = {
    ...meal,
    records,
    status:
      meal.status === "cancelled"
        ? "cancelled"
        : records.some((r) => r.status === "changed")
          ? "cooked"
          : "planned",
  };
  let guess: EstimatedMeal | null = null;
  const steps = isForgotten
    ? forget(meal, eaterId)
    : write(
        meal,
        (m) =>
          entryFor(
            m,
            eaterId,
            ate.how === "other" && guess ? { ...ate, guess } : ate,
          ),
        ate.how === "less" || ate.how === "more" ? "changed" : "skipped",
      );
  if (better)
    steps.unshift(async () => {
      guess = await better().catch(() => null);
    });
  return {
    steps,
    show: swap(now),
    text,
    undo: () => ({
      steps: before
        ? write(meal, (m) => entryAgain(m, before), before.status)
        : forget(meal, eaterId),
      show: swap(meal),
      text: null,
    }),
  };
}

/** The dinner whose leftovers this meal eats, with as much more in the pot as the meal needs now. null = there is none, or it is cooked. */
function potFor(
  meal: Meal,
  plan: PlannedMealInput,
  all: Meal[],
): PlannedMealInput | null {
  const source = all.find((m) => m.plan.id === plan.leftoverOf);
  if (source?.status !== "planned") return null;
  const cooked = (of: PlannedMealInput, part: string) =>
    of.components.find((c) => c.recipeComponentId === part)?.cookedG ?? 0;
  return {
    ...source.plan,
    expected: tableSeen(source),
    components: source.plan.components.map((part) => {
      const id = part.recipeComponentId;
      const cookedG = part.cookedG + cooked(plan, id) - cooked(meal.plan, id);
      return part.cookedGMeasured
        ? part
        : {
            ...part,
            cookedG,
            batchFactor: (part.batchFactor * cookedG) / part.cookedG,
          };
    }),
  };
}

/** Somebody eats at home after all, or ate here: `plan` comes from joinMeal(). What was recorded about them no longer holds. */
export function join(
  meal: Meal,
  eaterId: string,
  plan: PlannedMealInput,
  all: Meal[],
  text: string,
): Change {
  const own = recordOf(meal, eaterId);
  const records = meal.records.filter((r) => r !== own);
  const now = { ...shown(plan, meal, records), partIds: meal.partIds };
  const undo = undoOf(meal, now, all);
  const pot = potFor(meal, plan, all);
  return {
    steps: [
      ...rewrite(meal, now, [savePlan(pot ? [pot, plan] : [plan])]),
      ...(own ? forget(now, eaterId) : []),
    ],
    show: (meals) =>
      swap(now)(
        pot
          ? meals.map((m) =>
              m.plan.id === pot.id
                ? { ...m, plan: { ...pot, expected: null } }
                : m,
            )
          : meals,
      ),
    text,
    undo: () => ({
      ...undo(),
      steps: [
        ...undo().steps,
        ...(own ? [record(meal, (m) => [entryAgain(m, own)])] : []),
      ],
    }),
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
