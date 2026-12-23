"use client";

import type { Route } from "next";
import { useState } from "react";
import type { Slot } from "@/domain/drafts";
import { useAtHome } from "@/features/recipes/use-recipe-list";
import { addDays, type IsoDate } from "@/lib/dates";
import { useHousehold } from "@/lib/household";
import { AddField } from "@/ui/field";
import { CheckName, CheckRow, Choices, Row } from "@/ui/row";
import { Sheet } from "@/ui/sheet";
import {
  addMeals,
  type Change,
  cancelForAll,
  join,
  leave,
  notForAWhile,
  replaceDish,
} from "./changes";
import { isOut } from "./eaten";
import { EATING_OUT, isEveryoneOut, type Meal, mealAt, nameOf } from "./meal";
import {
  type Dish,
  findDishes,
  joinMeal,
  type Planning,
  planMeal,
  planWithoutRecipe,
  suggestions,
  usuallyAway,
} from "./planner";
import { usePlannedChange } from "./use-change";
import { useKept } from "./use-kept";
import { useMeal, usePlanning, useSituation } from "./use-meals";
import { mealTitle, monthDay, when } from "./words";

/** Today's choice and four others. */
const OFFERED = 5;
/** "Not for a while", in days. */
const A_WHILE = 30;

export type MealAt = {
  date: IsoDate;
  slot: Slot;
  /** null = nothing is planned there. */
  mealId: string | null;
};

/** Another dish, everybody out, or somebody out. */
export function ChangeMealSheet({
  at,
  onClose,
  past,
}: {
  /** null = closed. */
  at: MealAt | null;
  onClose: () => void;
  /** The day is over: the earlier meals as the page shows them. */
  past?: Meal[];
}) {
  const { today } = useHousehold();
  const kept = useKept(at);
  const { isOutdated } = useMeal(kept?.mealId ?? null);
  return (
    <Sheet
      open={at !== null}
      onClose={onClose}
      title={kept && mealTitle(today, kept.date, kept.slot)}
    >
      {kept && !isOutdated ? (
        <ChangeMeal {...kept} past={past} wasEaten={past !== undefined} />
      ) : null}
    </Sheet>
  );
}

const nameOfDish = (dish: Dish) => dish.shortTitle ?? dish.recipe.title;
const lookOf = ({ shortTitle, minutes }: Dish) => ({ shortTitle, minutes });
const isUnwanted = (
  { reactions }: Planning,
  recipeId: string,
  date: IsoDate,
): boolean =>
  reactions.some(
    (r) =>
      r.reaction === "dislike" &&
      r.recipeId === recipeId &&
      r.from <= date &&
      date <= r.until,
  );

/** What is in the sheet. `wasEaten` = the meal is over: "We had another dish". */
export function ChangeMeal({
  date,
  slot,
  mealId,
  wasEaten = false,
  past = [],
}: MealAt & { wasEaten?: boolean; past?: Meal[] }) {
  const { today, eaters, userId } = useHousehold();
  const { situation: coming } = useSituation();
  const one = useMeal(mealId);
  const meal =
    one.meal ?? mealAt([...coming.meals, ...past], date, slot) ?? null;
  const all = [...one.linked, ...coming.meals];
  const situation = { ...coming, meals: all };
  const { planning, load } = usePlanning(date);
  const change = usePlannedChange(load);
  const atHome = useAtHome();

  const [text, setText] = useState("");
  /** The dish the sheet opened with. It keeps its place, so that a second tap brings it back. */
  const [first] = useState(meal?.plan.recipeId ?? null);
  /** Found by searching. */
  const [found, setFound] = useState<string[]>([]);
  /** Worked out once: the list must not change under the finger. */
  const [offered, setOffered] = useState<string[] | null>(null);
  if (planning && !offered)
    setOffered(
      suggestions(planning, situation, { date, slot, meal }).map(
        (dish) => dish.recipe.id,
      ),
    );

  const isOutForAll = meal !== null && isEveryoneOut(meal);
  const current = isOutForAll ? null : (meal?.plan.recipeId ?? null);
  const ids = [...new Set([first, ...found, ...(offered ?? [])])];
  const listed = ids
    .flatMap(
      (id) => planning?.dishes.find((dish) => dish.recipe.id === id) ?? [],
    )
    .filter(
      ({ recipe }) =>
        recipe.id === current ||
        !planning ||
        !isUnwanted(planning, recipe.id, date),
    )
    .slice(0, OFFERED);
  const typed = text.trim();
  const dishes = typed && planning ? findDishes(planning, typed) : listed;

  const at = when(today, date, slot);
  const put = (
    plan: Meal["plan"],
    look: Pick<Meal, "shortTitle" | "minutes">,
  ) => {
    const said = `${look.shortTitle ?? plan.title} ${at}`;
    return meal
      ? replaceDish(meal, plan, look, all, said)
      : addMeals([{ plan, look }], said);
  };
  const choose = (dish: Dish) => {
    if (dish.recipe.id === current) return;
    setText("");
    setFound((ids) => [dish.recipe.id, ...ids]);
    void change((planning) =>
      put(
        planMeal(planning, situation, {
          newId: crypto.randomUUID(),
          date,
          slot,
          recipeId: dish.recipe.id,
          meal,
        }),
        lookOf(dish),
      ),
    );
  };
  const eatOut = () => {
    if (isOutForAll) return;
    const said = `${EATING_OUT} ${at}`;
    void change((planning): Change => {
      if (meal) return cancelForAll(meal, all, said);
      const plan = planWithoutRecipe(planning, eaters, {
        newId: crypto.randomUUID(),
        date,
        slot,
        title: EATING_OUT,
        meal,
      });
      return addMeals(
        [{ plan, look: { shortTitle: null, minutes: null } }],
        said,
      );
    });
  };
  const hadSomethingElse = (title: string) =>
    void change((planning) =>
      put(
        planWithoutRecipe(planning, eaters, {
          newId: crypto.randomUUID(),
          date,
          slot,
          title,
          meal,
        }),
        { shortTitle: null, minutes: null },
      ),
    );
  const search = (words: string) => {
    const hits = planning ? findDishes(planning, words) : [];
    const [only] = hits;
    if (only && hits.length === 1) choose(only);
    else if (wasEaten) hadSomethingElse(words);
    else setText(words);
  };
  const seat = (id: string, name: string) => {
    if (!meal) return;
    void change((planning) =>
      isOut(meal, id)
        ? join(
            meal,
            id,
            joinMeal(planning, situation, meal, id),
            all,
            `${name} ${wasEaten ? "ate" : "eats"} at home ${at}`,
          )
        : leave(
            meal,
            id,
            usuallyAway(planning.usual, id, date, slot)?.estimate ?? null,
            all,
            `${name} ${wasEaten ? "ate" : "eats"} out ${at}`,
          ),
    );
  };

  // The dish that was just taken off this meal, unless it was put aside already.
  const replaced =
    !wasEaten && first !== null && current !== null && current !== first
      ? planning?.dishes.find((dish) => dish.recipe.id === first)
      : undefined;
  const isAside =
    planning && replaced && isUnwanted(planning, replaced.recipe.id, today);
  const putAside = (dish: Dish) => {
    if (!meal) return;
    const home = eaters.filter(({ id }) => !isOut(meal, id));
    const who = home.find((e) => e.userId === userId) ?? home[0];
    if (!who) return;
    const until = addDays(today, A_WHILE);
    void change(() =>
      notForAWhile(
        {
          id: crypto.randomUUID(),
          eaterId: who.id,
          recipeId: dish.recipe.id,
          from: today,
          until,
        },
        `${nameOfDish(dish)}: not until ${monthDay(until)}`,
      ),
    );
  };

  const hasOtherName =
    meal !== null &&
    !isOutForAll &&
    !dishes.some((dish) => dish.recipe.id === current);
  const minutes = (n: number | null) => (n ? `${n} min` : "");
  return (
    <>
      <Choices label="Dish">
        {!typed && hasOtherName ? (
          <CheckRow
            role="radio"
            checked
            left={minutes(meal.minutes)}
            onToggle={() => {}}
          >
            {nameOf(meal)}
          </CheckRow>
        ) : null}
        {dishes.map((dish) => (
          <CheckRow
            key={dish.recipe.id}
            role="radio"
            checked={dish.recipe.id === current}
            left={minutes(dish.minutes)}
            note={
              !wasEaten && atHome.has(dish.recipe.id)
                ? "all at home"
                : undefined
            }
            onToggle={() => choose(dish)}
          >
            {nameOfDish(dish)}
          </CheckRow>
        ))}
        {typed ? null : (
          <CheckRow role="radio" checked={isOutForAll} onToggle={eatOut}>
            {wasEaten ? "Ate somewhere else" : EATING_OUT}
          </CheckRow>
        )}
      </Choices>
      {typed && !wasEaten ? (
        <Row
          href={`/recipes/new?q=${encodeURIComponent(typed)}` as Route}
          action="Search"
        >
          {typed}
        </Row>
      ) : null}
      {!typed && replaced && !isAside ? (
        <Row
          action="Not for a while"
          onClick={() => putAside(replaced)}
          aria-label={`${nameOfDish(replaced)}: not for a while`}
        >
          {nameOfDish(replaced)}
        </Row>
      ) : null}
      <AddField
        label={wasEaten ? "Something else" : "Search or ask for something new"}
        placeholder={
          wasEaten ? "Something else" : "Search or ask for something new"
        }
        enterKeyHint={wasEaten ? "done" : "search"}
        onText={setText}
        onSubmit={search}
      />
      {meal && meal.plan.title !== EATING_OUT ? (
        <section className="section">
          <h2 className="pl-axis">
            {wasEaten ? "Who ate it?" : "Who eats at home?"}
          </h2>
          <div className="flex flex-wrap justify-between gap-x-3 whitespace-nowrap pl-axis">
            {eaters.map(({ id, name }) => (
              <CheckName
                key={id}
                checked={!isOut(meal, id)}
                onToggle={() => seat(id, name)}
              >
                {name}
              </CheckName>
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}
