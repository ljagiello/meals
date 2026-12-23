"use client";

import { useState } from "react";
import { SLOTS } from "@/domain/drafts";
import type { IsoDate } from "@/lib/dates";
import { useHousehold } from "@/lib/household";
import { CheckRow, Choices } from "@/ui/row";
import { Sheet } from "@/ui/sheet";
import { addMeals, both, type Change, replaceDish } from "./changes";
import { placesFor } from "./days";
import { EATING_OUT, isEveryoneOut, type Meal, mealAt, nameOf } from "./meal";
import { openSlots, planMeal, planOpen } from "./planner";
import { usePlannedChange } from "./use-change";
import { useLiveMeals, usePlanning, useSituation } from "./use-meals";
import { shortDay, when } from "./words";

/** "Plan it" on a recipe: the coming dinners, one tap puts the dish there. Owner: meals. */
export function WhichDinnerSheet({
  recipeId,
  open,
  onClose,
}: {
  recipeId: string;
  open: boolean;
  onClose: () => void;
}) {
  const { today } = useHousehold();
  const { planning } = usePlanning(today);
  const dish = planning?.dishes.find((d) => d.recipe.id === recipeId);
  const slots = dish?.candidate.slots ?? [];
  // A dish for breakfast only goes to a breakfast.
  const slot =
    slots.length === 0 || slots.includes("dinner")
      ? "dinner"
      : (SLOTS.find((one) => slots.includes(one)) ?? "dinner");
  return (
    <Sheet open={open} onClose={onClose} title={`Which ${slot}?`}>
      <WhichMeal key={`${today} ${slot}`} recipeId={recipeId} slot={slot} />
    </Sheet>
  );
}

function WhichMeal({
  recipeId,
  slot,
}: {
  recipeId: string;
  slot: (typeof SLOTS)[number];
}) {
  const { today, eaters } = useHousehold();
  useLiveMeals(); // whatever the page around it listens to
  const { situation, coming, isFetching } = useSituation();
  const { load } = usePlanning(today);
  const change = usePlannedChange(load);
  /** What the last tap in this sheet did. The next one takes it back first: the dish moves, it is not planned twice. */
  const [last, setLast] = useState<{ date: IsoDate; change: Change } | null>(
    null,
  );
  /** The days in the sheet, fixed once they are read and at the first tap at the latest: nothing may move under the finger. */
  const [fixed, setFixed] = useState<IsoDate[] | null>(null);
  if (!coming) return null;
  const known = { ...situation, usual: coming.usual };
  const dates = fixed ?? placesFor(known, today, slot).map(({ date }) => date);
  if (!fixed && !isFetching) setFixed(dates);
  const isThere = (date: IsoDate) => {
    const meal = mealAt(situation.meals, date, slot);
    return meal?.plan.recipeId === recipeId && !isEveryoneOut(meal);
  };
  const put = (date: IsoDate) => {
    setFixed(dates);
    void change((planning) => {
      // Only if it is still there: it may have been refused or taken back.
      const back = (last && isThere(last.date) && last.change.undo?.()) || null;
      const meals = back ? back.show(situation.meals) : situation.meals;
      const now = { ...situation, meals };
      const meal: Meal | null = mealAt(meals, date, slot) ?? null;
      if (meal?.status === "cooked")
        return "Someone already recorded this meal.";
      const dish = planning.dishes.find((d) => d.recipe.id === recipeId);
      if (!dish) return "This recipe is no longer saved.";
      const look = { shortTitle: dish.shortTitle, minutes: dish.minutes };
      const text = `${look.shortTitle ?? dish.recipe.title} ${when(today, date, slot)}`;
      const chosen = { date, slot, recipeId };
      let made: Change;
      if (meal) {
        const plan = planMeal(planning, now, {
          ...chosen,
          newId: crypto.randomUUID(),
          meal,
        });
        made = replaceDish(meal, plan, look, meals, text);
      } else {
        // The rest of an empty day is filled too.
        const isEmptyDay = !meals.some((m) => m.plan.date === date);
        const open =
          isEmptyDay && date !== today
            ? openSlots(coming.usual, { eaters, meals }, date).map((one) => ({
                date,
                slot: one,
              }))
            : [];
        const plans = planOpen(planning, now, open, [chosen]);
        made = addMeals(
          plans.map((plan) => {
            const one = planning.dishes.find(
              (d) => d.recipe.id === plan.recipeId,
            );
            return {
              plan,
              look: {
                shortTitle: one?.shortTitle ?? null,
                minutes: one?.minutes ?? null,
              },
            };
          }),
          text,
        );
      }
      setLast({ date, change: made });
      return back ? both(back, made) : made;
    });
  };
  return (
    <Choices label={`Which ${slot}?`}>
      {dates.map((date) => {
        const meal = mealAt(situation.meals, date, slot);
        const isOut = meal !== undefined && isEveryoneOut(meal);
        return (
          <CheckRow
            key={date}
            role="radio"
            checked={isThere(date)}
            left={
              date !== today
                ? shortDay(date)
                : slot === "dinner"
                  ? "Tonight"
                  : "Today"
            }
            onToggle={() => {
              if (!isThere(date)) put(date);
            }}
          >
            {!meal ? "Nothing planned" : isOut ? EATING_OUT : nameOf(meal)}
          </CheckRow>
        );
      })}
    </Choices>
  );
}
