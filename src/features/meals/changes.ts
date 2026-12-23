// Every change of a meal: what is sent, what the screens show at once, and how Undo takes it back.
// Everything is worked out at the tap, from the meal as the screen showed it, and sent as one request: all of it is saved or nothing.
// Only typed words are followed by a second change, without a tap: the closer guess, once they are read.
import type { Slot } from "@/domain/drafts";
import type { IntakeEntry, MealGuess, PlannedMealInput } from "@/domain/plan";
import {
  entriesJson,
  guessJson,
  type Json,
  mealJson,
  seenJson,
} from "@/domain/rpc";
import type { IsoDate } from "@/lib/dates";
import { checkOutcome, NotWritten } from "@/lib/outcome";
import type { createClient } from "@/lib/supabase/client";
import { type Ate, entryAgain, entryFor, recordFrom, recordOf } from "./eaten";
import {
  type EatenRecord,
  type EstimatedMeal,
  linkedMeals,
  type Meal,
  seen,
  tableSeen,
} from "./meal";
import { leaveMeal, withNobody } from "./planner";

/** One step of change_meal(), as the database reads it. */
type Step = { [key: string]: Json };
export type Change = {
  /** The same id again, after a lost answer, changes nothing a second time. */
  id: string;
  /** The meals it may write or disturb, as the screen showed them. If one of them is different by now, nothing is written. */
  seen: Meal[];
  steps: Step[];
  /** The same with a closer guess, which takes a moment: sent after this one, see isStillThere(). null = there is none. */
  closer?: () => Promise<Change | null>;
  show: (meals: Meal[]) => Meal[];
  /** Said once it is saved. null = nothing to say. */
  text: string | null;
  /** Nobody tapped for it, so nobody hears of it if it fails. */
  isExtra?: boolean;
  undo?: () => Change;
};

/** The latest changes of this phone: what it wrote itself, it has seen, also before the meals are loaded again. */
const mine: string[] = [];
const REMEMBERED = 50;

/** Carries out a change: all of it or nothing. */
export async function carryOut(
  change: Change,
  supabase: ReturnType<typeof createClient>,
) {
  // Before the answer, which can get lost.
  if (!mine.includes(change.id)) mine.push(change.id);
  mine.splice(0, mine.length - REMEMBERED);
  const { data, error } = await supabase.rpc("change_meal", {
    p_id: change.id,
    p_mine: mine,
    p_seen: change.seen.map((meal) => ({
      id: meal.plan.id,
      status: meal.status,
      change: meal.change,
    })),
    p_steps: change.steps,
  });
  // Somebody already has a meal at that time: the other phone planned the same day a moment earlier.
  if (error?.code === "23505") throw new NotWritten("changed_by_someone_else");
  if (error) throw error;
  checkOutcome(data);
}

// ---- the steps ------------------------------------------------------------------------------------------------------

const save = (meals: PlannedMealInput[]): Step => ({
  do: "save",
  meals: meals.map(mealJson),
});
const about = (meal: Meal) => ({
  meal_id: meal.plan.id,
  expected: seenJson(seen(meal)),
});
const cancel = (meal: Meal): Step => ({ do: "cancel", ...about(meal) });
const record = (meal: Meal, entries: IntakeEntry[]): Step => ({
  do: "record",
  ...about(meal),
  entries: entriesJson(entries),
});
/** No record at all: the meal counts as it was planned, at the table or elsewhere. */
const forget = (meal: Meal, eaterIds: string[]): Step => ({
  do: "forget",
  ...about(meal),
  entries: eaterIds.map((id) => ({ eater_id: id })),
});

/** What these people recorded stays as it is while the meal is written. */
const aside = (meal: Meal, eaterIds: string[]): Step => ({
  ...forget(meal, eaterIds),
  do: "aside",
});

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
  change: null,
  records,
});
const swap =
  (next: Meal) =>
  (meals: Meal[]): Meal[] =>
    meals.map((meal) => (meal.plan.id === next.plan.id ? next : meal));

/**
 * The database plans no meal again that somebody recorded as eaten. So the records that still hold for the meal as it is afterwards
 * step aside while it is written; the others go, and Undo brings them back.
 */
const rewrite = (from: Meal, to: Meal, write: Step[]): Step[] => {
  const stays = from.records.filter((r) => isDish(r) && to.records.includes(r));
  const gone = from.records.filter((r) => !to.records.includes(r));
  const again = to.records.filter((r) => !from.records.includes(r));
  const who = (records: EatenRecord[]) => records.map((r) => r.eaterId);
  return [
    ...(gone.length > 0 || (from.status === "cooked" && stays.length === 0)
      ? [forget(from, who(gone))]
      : []),
    ...(stays.length > 0 ? [aside(from, who(stays))] : []),
    ...write,
    ...(again.length > 0
      ? [
          record(
            to,
            again.map((r) => entryAgain(to, r)),
          ),
        ]
      : []),
  ];
};

/** Undo: puts the meal back exactly as it was, and those tied to it that nobody ate yet. What was eaten does not change any more. */
const undoOf = (before: Meal, now: Meal, all: Meal[]) => (): Change => {
  const linked = linkedMeals(all, before).filter(
    (m) => m === before || m.status === "planned",
  );
  const back = save(
    linked.map((meal) => ({
      ...meal.plan,
      expected: tableSeen(meal === before ? now : meal),
    })),
  );
  return {
    id: crypto.randomUUID(),
    seen: linked.map((meal) => (meal === before ? now : meal)),
    // "save" brings a meal back; one that was canceled before has to be canceled again.
    steps: rewrite(
      now,
      before,
      before.status === "cancelled"
        ? [back, cancel({ ...before, status: "planned" })]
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
    id: crypto.randomUUID(),
    seen: [],
    steps: [save(meals.map(({ plan }) => plan))],
    show: (list) => [
      ...list.filter((meal) => !ids.has(meal.plan.id)),
      ...added,
    ],
    text,
    undo: () => ({
      id: crypto.randomUUID(),
      seen: [], // the step looks itself, and one that is gone already is fine
      steps: [
        {
          do: "remove",
          meals: added.map((meal) => ({
            id: meal.plan.id,
            recipe_id: meal.plan.recipeId,
            title: meal.plan.title,
            date: meal.plan.date,
            slot: meal.plan.slot,
            eating: tableSeen(meal).eating,
          })),
        },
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
  // A canceled meal is brought back; "replace" refuses that.
  const write: Step =
    meal.status === "cancelled"
      ? save([plan])
      : {
          do: "replace",
          expected: seenJson(tableSeen(meal)),
          meal: mealJson(plan),
        };
  return {
    id: crypto.randomUUID(),
    seen: linkedMeals(all, meal),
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
    id: crypto.randomUUID(),
    seen: linkedMeals(all, meal),
    steps: rewrite(meal, now, [cancel(meal)]),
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
    status: plan.eaters.every((e) => e.status === "away")
      ? "cancelled"
      : after.status,
  };
  const write: Step = {
    do: "leave",
    ...about(meal),
    eater_id: eaterId,
    estimate: guess ? guessJson(guess) : null,
  };
  return {
    id: crypto.randomUUID(),
    seen: linkedMeals(all, meal),
    steps: rewrite(meal, now, [write]),
    show: swap(now),
    text,
    undo: undoOf(meal, now, all),
  };
}

/**
 * What one person ate, null = as planned. The others may say something at the same moment, so only this person's record has to be the
 * one that was on the screen: `was` = the change that wrote it, null = there was none.
 */
const recordOne = (
  meal: Meal,
  eaterId: string,
  entry: IntakeEntry | null,
  was: string | null,
): Step => ({
  ...(entry ? record(meal, [entry]) : forget(meal, [eaterId])),
  change: meal.change,
  was,
});

/** Puts a closer guess in the place of the record that the change `was` wrote. */
function closerGuess(meal: Meal, entry: IntakeEntry, was: string): Change {
  const id = crypto.randomUUID();
  const record = recordFrom(meal, entry, id);
  return {
    id,
    seen: [],
    steps: [recordOne(meal, entry.eaterId, entry, was)],
    show: (meals) =>
      meals.map((one) => ({
        ...one,
        records: one.records.map((r) => (r.change === was ? record : r)),
      })),
    text: null,
    isExtra: true,
  };
}
/** The record this change wrote is still the one on the screen: nobody took it back or said something else since. */
export const isStillThere = (change: Change, meals: Meal[]): boolean =>
  meals.some((meal) => meal.records.some((r) => r.change === change.id));

/**
 * One person ate less, more, nothing or something else, or as planned after all. `better` = a closer guess for typed words, which
 * takes a moment. The one in `ate` is saved at once and counts until then, also if the page is closed meanwhile.
 */
export function recordEaten(
  meal: Meal,
  eaterId: string,
  ate: Ate,
  text: string,
  better?: () => Promise<EstimatedMeal | null>,
): Change {
  const id = crypto.randomUUID();
  const before = recordOf(meal, eaterId);
  const entry =
    ate.how === "planned" || ate.how === "out"
      ? null
      : entryFor(meal, eaterId, ate);
  const others = meal.records.filter((r) => r.eaterId !== eaterId);
  const records = entry ? [...others, recordFrom(meal, entry, id)] : others;
  const now: Meal = {
    ...meal,
    records,
    status:
      meal.status === "cancelled"
        ? "cancelled"
        : records.some(isDish)
          ? "cooked"
          : "planned",
  };
  return {
    id,
    seen: [],
    steps: [recordOne(meal, eaterId, entry, before?.change ?? null)],
    closer:
      better && ate.how === "other"
        ? async () => {
            const guess = await better().catch(() => null);
            return (
              guess &&
              closerGuess(
                meal,
                entryFor(meal, eaterId, { ...ate, title: guess.name, guess }),
                id,
              )
            );
          }
        : undefined,
    show: swap(now),
    text,
    undo: () => ({
      id: crypto.randomUUID(),
      seen: [],
      steps: [
        recordOne(
          meal,
          eaterId,
          before && entryAgain(meal, before),
          entry ? id : null,
        ),
      ],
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
  const cooked = (of: PlannedMealInput, part: string | null) =>
    of.components.find((c) => part && c.recipeComponentId === part)?.cookedG ??
    0;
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
  const now = shown(plan, meal, records);
  const pot = potFor(meal, plan, all);
  return {
    id: crypto.randomUUID(),
    seen: linkedMeals(all, meal),
    steps: rewrite(meal, now, [save(pot ? [pot, plan] : [plan])]),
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
    undo: undoOf(meal, now, all),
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
    id: crypto.randomUUID(),
    seen: [],
    steps: [
      {
        do: "dislike",
        id: dislike.id,
        eater_id: dislike.eaterId,
        recipe_id: dislike.recipeId,
        from_date: dislike.from,
        until_date: dislike.until,
      },
    ],
    show: (meals) => meals,
    text,
    undo: () => ({
      id: crypto.randomUUID(),
      seen: [],
      steps: [{ do: "undislike", id: dislike.id }],
      show: (meals) => meals,
      text: null,
    }),
  };
}

/** One change made of two, saved together. Undo takes them back from the last to the first. */
export const both = (first: Change, second: Change): Change => ({
  id: second.id,
  seen: [
    ...first.seen,
    // The first one may touch the same meal, and it is the one that starts from what is stored.
    ...second.seen.filter(
      (m) => !first.seen.some((other) => other.plan.id === m.plan.id),
    ),
  ],
  steps: [...first.steps, ...second.steps],
  show: (meals) => second.show(first.show(meals)),
  text: second.text,
  undo: () => {
    const [later, earlier] = [second.undo?.(), first.undo?.()];
    if (later && earlier) return both(later, earlier);
    return (
      later ??
      earlier ?? {
        id: crypto.randomUUID(),
        seen: [],
        steps: [],
        show: (meals) => meals,
        text: null,
      }
    );
  },
});
export type MealTime = { date: IsoDate; slot: Slot };
