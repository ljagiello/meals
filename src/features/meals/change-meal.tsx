"use client";

import type { Route } from "next";
import { type RefObject, useRef, useState } from "react";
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
  const field = useRef<HTMLFormElement>(null);
  return (
    <Sheet
      open={at !== null}
      onClose={onClose}
      onDone={() => field.current?.requestSubmit()}
      title={kept && mealTitle(today, kept.date, kept.slot)}
    >
      {kept && !isOutdated ? (
        <ChangeMeal
          {...kept}
          past={past}
          field={field}
          wasEaten={past !== undefined}
        />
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
  field,
}: MealAt & {
  wasEaten?: boolean;
  past?: Meal[];
  /** For the button of the sheet: it saves what somebody ate, too. A search is nothing to save. */
  field: RefObject<HTMLFormElement | null>;
}) {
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
  /** Worked out once, with what was at home then: neither the list nor the height of a row may change under the finger. */
  const [offered, setOffered] = useState<{
    ids: string[];
    atHome: Set<string>;
  } | null>(null);
  if (planning && !offered)
    setOffered({
      ids: suggestions(planning, situation, { date, slot, meal }).map(
        (dish) => dish.recipe.id,
      ),
      atHome,
    });

  const isOutForAll = meal !== null && isEveryoneOut(meal);
  const current = isOutForAll ? null : (meal?.plan.recipeId ?? null);
  const ids = [...new Set([first, ...found, ...(offered?.ids ?? [])])];
  const listed = ids
    .flatMap(
      (id) => planning?.dishes.find((dish) => dish.recipe.id === id) ?? [],
    )
    .filter(
      ({ recipe }) =>
        recipe.id === current ||
        recipe.id === first ||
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
    // One that is in the list stays where it is: nothing may move under the finger.
    if (!listed.some(({ recipe }) => recipe.id === dish.recipe.id))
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

  // The dish that was just taken off this meal.
  const replaced =
    !wasEaten && first !== null && current !== null && current !== first
      ? planning?.dishes.find((dish) => dish.recipe.id === first)
      : undefined;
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
  const remark = ({ recipe }: Dish) =>
    !wasEaten && offered?.atHome.has(recipe.id) ? "all at home" : undefined;
  const hasPlates = meal !== null && meal.plan.title !== EATING_OUT;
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
        {dishes.map((dish) =>
          planning && !typed && dish === replaced ? (
            <ReplacedRow
              key={dish.recipe.id}
              name={nameOfDish(dish)}
              left={minutes(dish.minutes)}
              note={remark(dish)}
              isAside={isUnwanted(planning, dish.recipe.id, today)}
              onBack={() => choose(dish)}
              onAside={() => putAside(dish)}
            />
          ) : (
            <CheckRow
              key={dish.recipe.id}
              role="radio"
              checked={dish.recipe.id === current}
              left={minutes(dish.minutes)}
              note={remark(dish)}
              onToggle={() => choose(dish)}
            >
              {nameOfDish(dish)}
            </CheckRow>
          ),
        )}
        {typed ? null : (
          <CheckRow role="radio" checked={isOutForAll} onToggle={eatOut}>
            {wasEaten ? "Ate out" : EATING_OUT}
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
      <AddField
        ref={wasEaten ? field : undefined}
        label={wasEaten ? "Something else" : "Search or ask for something new"}
        placeholder={
          wasEaten ? "Something else" : "Search or ask for something new"
        }
        enterKeyHint={wasEaten ? "done" : "search"}
        onText={setText}
        onSubmit={search}
      />
      {/* Before there is a dish its room is kept free, so that the first one moves nothing. */}
      <section className={`section ${hasPlates ? "" : "invisible"}`}>
        <h2 className="pl-axis">
          {wasEaten ? "Who ate it?" : "Who eats at home?"}
        </h2>
        <div className="flex flex-wrap justify-between gap-x-3 whitespace-nowrap pl-axis">
          {eaters.map(({ id, name }) => (
            <CheckName
              key={id}
              checked={meal !== null && !isOut(meal, id)}
              onToggle={() => seat(id, name)}
            >
              {name}
            </CheckName>
          ))}
        </div>
      </section>
    </>
  );
}

/**
 * The dish that was just replaced, in its old place: a tap on it takes it back, and "Not for a while" stands where its circle was. The row
 * it was before lies invisible below it and keeps the height.
 */
function ReplacedRow({
  name,
  left,
  note,
  isAside,
  onBack,
  onAside,
}: {
  name: string;
  left: string;
  note: string | undefined;
  isAside: boolean;
  onBack: () => void;
  onAside: () => void;
}) {
  return (
    <div className="grid grid-cols-1">
      <div className="invisible col-start-1 row-start-1">
        <CheckRow checked={false} left={left} note={note} onToggle={onBack}>
          {name}
        </CheckRow>
      </div>
      <div className="row col-start-1 row-start-1">
        {/* biome-ignore lint/a11y/useSemanticElements: see CheckRow */}
        <button
          type="button"
          className="row min-w-0 self-stretch"
          role="radio"
          aria-checked={false}
          onClick={onBack}
        >
          <span className="left">{left}</span>
          <span className="what whitespace-normal wrap-break-word">{name}</span>
        </button>
        {isAside ? (
          <span className="note">not for a while</span>
        ) : (
          <button
            type="button"
            className="do self-stretch"
            onClick={onAside}
            aria-label={`${name}: not for a while`}
          >
            Not for a while
          </button>
        )}
      </div>
    </div>
  );
}
