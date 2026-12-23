// What the planner knows and what it makes of it: who eats, what else that day holds, which dishes can be offered, and the finished meal. Pure.
import {
  buildMeal,
  type Diner,
  type PlanRecipe,
  type RecipePart,
} from "@/domain/build-meal";
import { SLOTS, type Slot } from "@/domain/drafts";
import {
  guessMeal,
  type MealGuess,
  PlannedMealInput,
  TypedMeal,
} from "@/domain/plan";
import {
  type Booster,
  type DayTarget,
  mealTarget,
  otherMeals,
} from "@/domain/portioning";
import {
  type Candidate,
  type Context,
  fillDays,
  options,
  type Reaction,
} from "@/domain/rotation";
import type { IsoDate } from "@/lib/dates";
import type { Eater } from "@/lib/household";
import {
  EATING_OUT,
  type EstimatedMeal,
  isEveryoneOut,
  type Meal,
  mealAt,
  tableSeen,
} from "./meal";

/** One saved recipe: what the rotation needs, what the portions need, and what a row shows. */
export type Dish = {
  candidate: Candidate;
  recipe: PlanRecipe;
  shortTitle: string | null;
  minutes: number | null;
  isArchived: boolean;
};
export type Target = DayTarget & { eaterId: string; from: IsoDate };
export type UsualMeal = {
  eaterId: string;
  /** 1 = Monday. */
  weekday: number;
  slot: Slot;
  from: IsoDate;
  isAway: boolean;
  estimate: MealGuess | null;
};
/** One row of day_slots(). A null is "nobody knows", never zero. */
export type DaySlot = {
  eaterId: string;
  date: IsoDate;
  slot: Slot;
  state: string;
  kcal: number | null;
  proteinG: number | null;
  plannedKcal: number | null;
  plannedProteinG: number | null;
  missingCount: number;
};
export type Planning = {
  dishes: Dish[];
  targets: Target[];
  usual: UsualMeal[];
  daySlots: DaySlot[];
  /** Ordinary sides: milk, yogurt, bread. */
  sides: Booster[];
  /** The kind of food each side is, for "no dairy this week". */
  sideGroups: Record<string, string>;
  reactions: Reaction[];
  home: Context["home"];
};
/** What does not come from the food tables: the people, and the meals as the screen shows them. */
export type Situation = {
  eaters: Eater[];
  cooldownDays: number;
  /** The coming meals. */
  meals: Meal[];
};

// ---- the numbers of one recipe part ---------------------------------------------------------------------------------

/** No food has more than this in 100 g; a cooked weight that says so was typed wrong. */
const MAX_KCAL = 950;
export type PartLine = {
  grams: number | null;
  quantity: number | null;
  unit: string;
  hasNutrition: boolean;
};
/** One row of component_nutrition and the lines of that part -> what buildMeal() needs. */
export function toPart(
  row: Omit<RecipePart, "unknownShare" | "pieceG" | "cookedG"> & {
    rawG: number;
    cookedG: number | null;
  },
  lines: PartLine[],
  servings: number,
): RecipePart {
  const { rawG, cookedG: weighed, ...part } = row;
  const isPossible =
    weighed !== null &&
    weighed > 0 &&
    (row.totals.kcal * 100) / weighed <= MAX_KCAL;
  const cookedG = isPossible ? weighed : rawG;
  const grams = (some: PartLine[]) =>
    some.reduce((sum, line) => sum + (line.grams ?? 0), 0);
  const total = grams(lines);
  // Eggs, tortillas, rolls: one food counted in pieces makes up the part. It is served whole if everybody gets at least one.
  const whole = lines.find(
    (line) =>
      line.unit === "piece" &&
      (line.quantity ?? 0) >= servings &&
      (line.grams ?? 0) >= 0.8 * total,
  );
  return {
    ...part,
    cookedG,
    unknownShare:
      total > 0 ? grams(lines.filter((line) => !line.hasNutrition)) / total : 0,
    pieceG:
      whole?.quantity && Number.isInteger(whole.quantity)
        ? cookedG / whole.quantity
        : null,
  };
}

// ---- the people -----------------------------------------------------------------------------------------------------

/** 1 = Monday, as in the database. */
export const weekdayOf = (date: IsoDate): number =>
  new Date(`${date}T00:00:00Z`).getUTCDay() || 7;

const latest = <T extends { from: IsoDate }>(rows: T[], date: IsoDate) =>
  rows
    .filter((row) => row.from <= date)
    .reduce<T | null>((a, b) => (a && a.from > b.from ? a : b), null);

export const targetOn = (
  targets: Target[],
  eaterId: string,
  date: IsoDate,
): DayTarget | null =>
  latest(
    targets.filter((t) => t.eaterId === eaterId),
    date,
  );

/** The usual meal elsewhere of that weekday, or null: eats at home. */
export function usuallyAway(
  usual: UsualMeal[],
  eaterId: string,
  date: IsoDate,
  slot: Slot,
): UsualMeal | null {
  const row = latest(
    usual.filter(
      (u) =>
        u.eaterId === eaterId &&
        u.slot === slot &&
        u.weekday === weekdayOf(date),
    ),
    date,
  );
  return row?.isAway ? row : null;
}

/** An ordinary meal of this person at that time of day; null without a target. */
export function sizedMeal(
  planning: Pick<Planning, "targets">,
  eaterId: string,
  date: IsoDate,
  slot: Slot,
  size: "small" | "normal" | "big",
  name: string,
): MealGuess | null {
  const target = targetOn(planning.targets, eaterId, date);
  return target && guessMeal(size, target, slot, name.slice(0, 160));
}

type Seat = { eaterId: string; away: boolean; estimate: MealGuess | null };
/** Who eats a new meal: everybody except those who usually eat elsewhere. */
export const usualSeats = (
  usual: UsualMeal[],
  eaters: Eater[],
  date: IsoDate,
  slot: Slot,
): Seat[] =>
  eaters.map(({ id }) => {
    const away = usuallyAway(usual, id, date, slot);
    return {
      eaterId: id,
      away: away !== null,
      estimate: away?.estimate ?? null,
    };
  });

/**
 * Who eats when a dish is chosen: the people of the meal on the screen. If everybody was out, the dish brings back those who
 * usually eat at home, and if nobody usually does, everyone.
 */
export function seatsFor(
  planning: Pick<Planning, "usual">,
  eaters: Eater[],
  date: IsoDate,
  slot: Slot,
  meal: Meal | null,
): Seat[] {
  if (meal && !isEveryoneOut(meal))
    return meal.plan.eaters.map((e) => ({
      eaterId: e.eaterId,
      away: e.status === "away",
      estimate: e.estimate,
    }));
  const seats = usualSeats(planning.usual, eaters, date, slot);
  return seats.every((seat) => seat.away)
    ? seats.map((seat) => ({ ...seat, away: false, estimate: null }))
    : seats;
}

/** What a finished plan puts on one plate. */
function plateOf(
  plan: PlannedMealInput,
  eaterId: string,
  sides: Booster[],
): Pick<DaySlot, "plannedKcal" | "plannedProteinG" | "missingCount"> {
  let kcal = 0;
  let protein = 0;
  let missing = 0;
  for (const { position, grams, eaterId: who } of plan.portions) {
    const part = plan.components.find((c) => c.position === position);
    if (who !== eaterId || !part) continue;
    kcal += (part.kcal * grams) / 100;
    protein += (part.proteinG * grams) / 100;
    missing += part.missingCount;
  }
  for (const { productId, grams, eaterId: who } of plan.boosters) {
    const side = sides.find((s) => s.productId === productId);
    if (who !== eaterId || !side) continue;
    kcal += (side.per100g.kcal * grams) / 100;
    protein += (side.per100g.proteinG * grams) / 100;
  }
  return {
    plannedKcal: kcal,
    plannedProteinG: protein,
    missingCount: missing,
  };
}

/** The people of one meal with what they need: their target of that day and their other meals. `also` = meals planned in the same go. */
export function dinersFor(
  planning: Planning,
  eaters: Eater[],
  date: IsoDate,
  slot: Slot,
  seats: Seat[],
  known: PlannedMealInput[],
): Diner[] {
  return seats.map((seat) => {
    const target = targetOn(planning.targets, seat.eaterId, date);
    if (!target) return { ...seat, sizing: null };
    const day = SLOTS.flatMap((s): DaySlot[] => {
      const row = planning.daySlots.find(
        (d) => d.eaterId === seat.eaterId && d.date === date && d.slot === s,
      );
      const plan = known.find((k) => k.date === date && k.slot === s);
      const isEating = plan?.eaters.some(
        (e) => e.eaterId === seat.eaterId && e.status === "eating",
      );
      // The database counts food without nutrition only for past days, so a coming meal is read from its plan.
      if (plan && isEating && (!row || row.kcal === null))
        return [
          {
            eaterId: seat.eaterId,
            date,
            slot: s,
            state: "planned",
            kcal: null,
            proteinG: null,
            ...(plan.components.length > 0
              ? plateOf(plan, seat.eaterId, planning.sides)
              : {
                  plannedKcal: null,
                  plannedProteinG: null,
                  missingCount: 0,
                }),
          },
        ];
      return row ? [row] : [];
    });
    return {
      ...seat,
      sizing: {
        mode: eaters.find((e) => e.id === seat.eaterId)?.targetMode ?? "range",
        day: target,
        otherMeals: otherMeals(day, slot, target),
      },
    };
  });
}

/** Protein the adults need in this meal, in g per 100 kcal. 0 = nobody has a target. */
function neededDensity(diners: Diner[], slot: Slot): number {
  const adults = diners.flatMap((d) =>
    !d.away && d.sizing?.mode === "range"
      ? [mealTarget({ id: d.eaterId, ...d.sizing }, slot)]
      : [],
  );
  const kcal = adults.reduce((sum, t) => sum + t.kcalTarget, 0);
  const protein = adults.reduce((sum, t) => sum + t.proteinG, 0);
  return kcal > 0 ? (100 * protein) / kcal : 0;
}

/** Sides somebody at the table does not want these days are left out. */
export const sidesFor = (
  { sides, sideGroups, reactions }: Planning,
  seats: Seat[],
  date: IsoDate,
): Booster[] =>
  sides.filter(
    ({ productId }) =>
      !reactions.some(
        (r) =>
          r.reaction === "dislike" &&
          r.from <= date &&
          date <= r.until &&
          seats.some((s) => !s.away && s.eaterId === r.eaterId) &&
          (r.productId === productId ||
            (r.foodGroup !== undefined &&
              r.foodGroup === sideGroups[productId])),
      ),
  );

// ---- dishes ---------------------------------------------------------------------------------------------------------

export const dishOf = (planning: Planning, recipeId: string | null) =>
  planning.dishes.find((d) => d.recipe.id === recipeId);

/** The coming dishes, without the meal that is being changed. */
function planned(
  planning: Planning,
  meals: Meal[],
  exceptId: string | null,
): Context["plan"] {
  const others = meals.filter(
    (m) =>
      m.plan.id !== exceptId && m.plan.recipeId !== null && !isEveryoneOut(m),
  );
  return {
    recipeIds: others.map((m) => m.plan.recipeId ?? ""),
    dates: others.map((m) => m.plan.date),
    mainProteinIds: others.flatMap(
      (m) => dishOf(planning, m.plan.recipeId)?.candidate.mainProteinId ?? [],
    ),
  };
}

const candidates = (planning: Planning): Candidate[] =>
  planning.dishes.filter((d) => !d.isArchived).map((d) => d.candidate);

/** Other dishes for one meal, best first. */
export function suggestions(
  planning: Planning,
  { eaters, cooldownDays, meals }: Situation,
  at: { date: IsoDate; slot: Slot; meal: Meal | null },
): Dish[] {
  const { date, slot, meal } = at;
  const seats = seatsFor(planning, eaters, date, slot, meal);
  const known = meals
    .filter((m) => m.plan.date === date && !isEveryoneOut(m))
    .map((m) => m.plan);
  const diners = dinersFor(planning, eaters, date, slot, seats, known);
  return options(candidates(planning), {
    date,
    slot,
    cooldownDays,
    eaterIds: seats.filter((s) => !s.away).map((s) => s.eaterId),
    neededDensity: neededDensity(diners, slot),
    plan: planned(planning, meals, meal?.plan.id ?? null),
    home: planning.home,
    reactions: planning.reactions,
  }).flatMap((scored) => dishOf(planning, scored.id) ?? []);
}

const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replaceAll("ł", "l")
    .replaceAll("Ł", "l")
    .toLowerCase();
/** Saved recipes whose name has every typed word. */
export function findDishes(planning: Planning, text: string): Dish[] {
  const words = plain(text).split(/\s+/).filter(Boolean);
  return planning.dishes.filter((dish) => {
    const name = plain(`${dish.recipe.title} ${dish.shortTitle ?? ""}`);
    return !dish.isArchived && words.every((word) => name.includes(word));
  });
}

// ---- finished meals -------------------------------------------------------------------------------------------------

/** One meal, ready for save_plan() or replace_meal(). `meal` = what is there now, as the screen shows it. */
export function planMeal(
  planning: Planning,
  { eaters, meals }: Pick<Situation, "eaters" | "meals">,
  at: {
    /** For a new meal; a meal that is there keeps its id. */
    newId: string;
    date: IsoDate;
    slot: Slot;
    recipeId: string;
    meal: Meal | null;
  },
  /** Meals planned in the same go, not in `meals` yet. */
  also: PlannedMealInput[] = [],
): PlannedMealInput {
  const { date, slot, meal } = at;
  const dish = dishOf(planning, at.recipeId);
  if (!dish) throw new Error("This recipe is not loaded");
  const seats = seatsFor(planning, eaters, date, slot, meal);
  const known = [
    ...also,
    ...meals.filter((m) => !isEveryoneOut(m)).map((m) => m.plan),
  ];
  return PlannedMealInput.parse(
    buildMeal({
      id: meal?.plan.id ?? at.newId,
      date,
      slot,
      recipe: dish.recipe,
      diners: dinersFor(planning, eaters, date, slot, seats, known),
      boosters: sidesFor(planning, seats, date),
      expected: meal && tableSeen(meal),
      isPinned: meal?.plan.isPinned,
    }),
  );
}

/** A meal without a recipe: "Eating out", or a dish somebody only typed. It counts as an ordinary meal. */
export function planWithoutRecipe(
  planning: Pick<Planning, "usual">,
  eaters: Eater[],
  at: {
    newId: string;
    date: IsoDate;
    slot: Slot;
    title: string;
    meal: Meal | null;
  },
): PlannedMealInput {
  const { date, slot, meal, title } = at;
  const seats =
    title === EATING_OUT
      ? usualSeats(planning.usual, eaters, date, slot).map((seat) => ({
          ...seat,
          away: true,
        }))
      : seatsFor(planning, eaters, date, slot, meal);
  return PlannedMealInput.parse({
    id: meal?.plan.id ?? at.newId,
    date,
    slot,
    recipeId: null,
    title: title.slice(0, 160),
    leftoverOf: null,
    isPinned: meal?.plan.isPinned ?? false,
    extraServings: 0,
    expected: meal && tableSeen(meal),
    eaters: seats.map((seat) => ({
      eaterId: seat.eaterId,
      status: seat.away ? "away" : "eating",
      estimate: seat.away ? seat.estimate : null,
    })),
    components: [],
    portions: [],
    boosters: [],
  });
}

/**
 * One person ate a dish from the recipes while the others had something else: an ordinary plate of it. Where food has no nutrition,
 * a normal meal counts if it is more than what is known. null = no numbers and no target.
 */
export function plateOfDish(
  planning: Planning,
  { eaters, meals }: Pick<Situation, "eaters" | "meals">,
  at: { date: IsoDate; slot: Slot; recipeId: string; eaterId: string },
): EstimatedMeal | null {
  const { date, slot, eaterId } = at;
  const dish = dishOf(planning, at.recipeId);
  if (!dish) return null;
  const seats = [{ eaterId, away: false, estimate: null }];
  const known = meals.filter((m) => !isEveryoneOut(m)).map((m) => m.plan);
  const plan = buildMeal({
    id: at.recipeId,
    date,
    slot,
    recipe: dish.recipe,
    diners: dinersFor(planning, eaters, date, slot, seats, known),
    boosters: [],
    expected: null,
  });
  const sum = { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 };
  for (const { position, grams } of plan.portions) {
    const part = plan.components.find((c) => c.position === position);
    if (!part) continue;
    sum.kcal += (part.kcal * grams) / 100;
    sum.proteinG += (part.proteinG * grams) / 100;
    sum.carbsG += ((part.carbsG + part.fiberG) * grams) / 100; // as printed on a label
    sum.fatG += (part.fatG * grams) / 100;
  }
  const name = dish.recipe.title.slice(0, 160);
  const normal = sizedMeal(planning, eaterId, date, slot, "normal", name);
  const isPartial = plan.components.some((c) => c.missingCount > 0);
  if (sum.kcal <= 0 || (isPartial && normal && normal.kcal > sum.kcal))
    return normal;
  return TypedMeal.parse({ name, source: "typed", ...sum });
}

/** What cancel_meal() leaves of a meal: the dish and its parts, but no plates. */
export const withNobody = (plan: PlannedMealInput): PlannedMealInput => ({
  ...plan,
  leftoverOf: null,
  eaters: plan.eaters.map((e) => ({ ...e, status: "away" })),
  portions: [],
  boosters: [],
});

/** What cancel_for_eater() leaves: the other plates as they are and that much less in the pot, unless it was weighed already. */
export function leaveMeal(
  plan: PlannedMealInput,
  eaterId: string,
  estimate: MealGuess | null,
): PlannedMealInput {
  const isSeated = (e: PlannedMealInput["eaters"][number]) =>
    e.status === "eating";
  const seat = plan.eaters.find((e) => e.eaterId === eaterId);
  const isLast =
    seat !== undefined &&
    isSeated(seat) &&
    plan.eaters.filter(isSeated).length === 1;
  const base = isLast ? withNobody(plan) : plan;
  const components = isLast
    ? plan.components
    : plan.components.flatMap((part) => {
        const own = plan.portions.find(
          (p) => p.eaterId === eaterId && p.position === part.position,
        );
        if (!own || part.cookedGMeasured) return [part];
        const others = plan.portions
          .filter((p) => p.position === part.position && p !== own)
          .reduce((sum, p) => sum + p.grams, 0);
        const cookedG = Math.max(part.cookedG - own.grams, others);
        // Nothing left: only this person was having it.
        return cookedG > 0
          ? [
              {
                ...part,
                cookedG,
                batchFactor: (part.batchFactor * cookedG) / part.cookedG,
              },
            ]
          : [];
      });
  return {
    ...base,
    components,
    eaters: base.eaters.map((e) =>
      e.eaterId === eaterId ? { ...e, status: "away", estimate } : e,
    ),
    portions: base.portions.filter((p) => p.eaterId !== eaterId),
    boosters: base.boosters.filter((b) => b.eaterId !== eaterId),
  };
}

/**
 * Somebody who was marked as eating out sits down after all. They get a plate of their own; the other plates stay as they are, also
 * where somebody changed a portion by hand. More is cooked, unless the pot was weighed already and still holds enough.
 */
export function joinMeal(
  planning: Planning,
  situation: Pick<Situation, "eaters" | "meals">,
  meal: Meal,
  eaterId: string,
): PlannedMealInput {
  const { plan } = meal;
  const isBack = isEveryoneOut(meal);
  const eatersNow = (
    plan.eaters.some((e) => e.eaterId === eaterId)
      ? plan.eaters
      : [...plan.eaters, { eaterId, status: "away" as const, estimate: null }]
  ).map((e) =>
    e.eaterId === eaterId
      ? { ...e, status: "eating" as const, estimate: null }
      : e,
  );
  const dish = dishOf(planning, plan.recipeId);
  if (!dish)
    return PlannedMealInput.parse({
      ...plan,
      expected: tableSeen(meal),
      eaters: eatersNow,
    });
  const { date, slot } = plan;
  const seats = eatersNow.map((e) => ({
    eaterId: e.eaterId,
    away: e.eaterId !== eaterId,
    estimate: e.estimate,
  }));
  const known = situation.meals
    .filter((m) => !isEveryoneOut(m))
    .map((m) => m.plan);
  const alone = buildMeal({
    id: plan.id,
    date,
    slot,
    recipe: dish.recipe,
    diners: dinersFor(planning, situation.eaters, date, slot, seats, known),
    boosters: sidesFor(planning, seats, date),
    expected: tableSeen(meal),
    isPinned: plan.isPinned,
  });
  if (isBack) return PlannedMealInput.parse(alone);

  const free = (taken: number[]) => {
    let position = 0;
    while (taken.includes(position)) position++;
    return position;
  };
  const components = plan.components.map((c) => ({ ...c }));
  const portions = plan.portions.filter((p) => p.eaterId !== eaterId);
  for (const part of alone.components) {
    const grams =
      alone.portions.find((p) => p.position === part.position)?.grams ?? 0;
    const same = components.find(
      (c) => c.recipeComponentId === part.recipeComponentId,
    );
    if (!same) {
      // Only this person had it, so it left the plan together with them.
      const position = free(components.map((c) => c.position));
      components.push({ ...part, position });
      portions.push({ position, eaterId, grams, isLocked: false });
      continue;
    }
    const served = portions
      .filter((p) => p.position === same.position)
      .reduce((sum, p) => sum + p.grams, 0);
    const cookedG = same.cookedGMeasured
      ? Math.max(same.cookedG, served + grams)
      : same.cookedG + grams;
    same.batchFactor = (same.batchFactor * cookedG) / same.cookedG;
    same.cookedG = cookedG;
    portions.push({ position: same.position, eaterId, grams, isLocked: false });
  }
  return PlannedMealInput.parse({
    ...plan,
    expected: tableSeen(meal),
    eaters: eatersNow,
    components,
    portions,
    boosters: [
      ...plan.boosters.filter((b) => b.eaterId !== eaterId),
      ...alone.boosters,
    ],
  });
}

// ---- several days ---------------------------------------------------------------------------------------------------

/** Meals of a day that nobody planned and that somebody eats at home. */
export function openSlots(
  usual: UsualMeal[],
  { eaters, meals }: Pick<Situation, "eaters" | "meals">,
  date: IsoDate,
  slots: readonly Slot[] = SLOTS,
): Slot[] {
  return slots.filter(
    (slot) =>
      !mealAt(meals, date, slot) &&
      !usualSeats(usual, eaters, date, slot).every((seat) => seat.away),
  );
}

/**
 * Fills the open meals. The dishes are chosen first, for all days; then every plate is sized with the meals before it in mind, so
 * that a light lunch makes a bigger dinner. A meal no dish suits stays open.
 */
export function planOpen(
  planning: Planning,
  { eaters, cooldownDays, meals }: Situation,
  open: { date: IsoDate; slot: Slot }[],
  /** Already chosen for one of them. */
  fixed: { date: IsoDate; slot: Slot; recipeId: string }[] = [],
  makeId: () => string = () => crypto.randomUUID(),
): PlannedMealInput[] {
  const base = planned(planning, meals, null);
  const fixedDishes = fixed.flatMap((f) => dishOf(planning, f.recipeId) ?? []);
  const isFixed = (o: { date: IsoDate; slot: Slot }) =>
    fixed.find((f) => f.date === o.date && f.slot === o.slot);
  const picks = fillDays(
    open
      .filter((o) => !isFixed(o))
      .map((o) => {
        const seats = usualSeats(planning.usual, eaters, o.date, o.slot);
        const diners = dinersFor(
          planning,
          eaters,
          o.date,
          o.slot,
          seats,
          meals.filter((m) => !isEveryoneOut(m)).map((m) => m.plan),
        );
        return {
          ...o,
          eaterIds: seats.filter((s) => !s.away).map((s) => s.eaterId),
          neededDensity: neededDensity(diners, o.slot),
        };
      }),
    candidates(planning),
    {
      cooldownDays,
      eaterIds: [],
      neededDensity: 0,
      plan: {
        recipeIds: [...base.recipeIds, ...fixed.map((f) => f.recipeId)],
        dates: [...(base.dates ?? []), ...fixed.map((f) => f.date)],
        mainProteinIds: [
          ...base.mainProteinIds,
          ...fixedDishes.flatMap((d) => d.candidate.mainProteinId ?? []),
        ],
      },
      home: planning.home,
      reactions: planning.reactions,
    },
  );
  const chosen = [
    ...fixed,
    ...picks.flatMap(({ date, slot, pick }) =>
      pick ? [{ date, slot, recipeId: pick.id }] : [],
    ),
  ].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot),
  );
  const made: PlannedMealInput[] = [];
  for (const choice of chosen)
    made.push(
      planMeal(
        planning,
        { eaters, meals },
        { ...choice, newId: makeId(), meal: null },
        made,
      ),
    );
  return made;
}
