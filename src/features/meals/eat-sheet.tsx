"use client";

import { useRef, useState } from "react";
import { useHousehold } from "@/lib/household";
import { Row } from "@/ui/row";
import { Sheet } from "@/ui/sheet";
import { ChangeMeal } from "./change-meal";
import { EATING_OUT, isEveryoneOut, type Meal, nameOf } from "./meal";
import { PersonAte } from "./person-ate";
import { SeeRecipe } from "./see-recipe";
import { useKept } from "./use-kept";
import { useLiveMeals, useMeal } from "./use-meals";
import { ateWords, mealTitle } from "./words";

/** "Something was different": what each person really ate at one meal. Opens from Plates, Earlier meals and a day in Nutrition. Owner: meals. */
export function EatSheet({
  mealId,
  onClose,
}: {
  /** null = closed. */
  mealId: string | null;
  onClose: () => void;
}) {
  const { today, eaters } = useHousehold();
  const { linked, isOutdated, ...one } = useMeal(useKept(mealId));
  // Plates saves a weight at the tap that opens this sheet.
  const meal = isOutdated ? undefined : one.meal;
  /** One person, or another dish for everybody. It starts with the whole meal each time the sheet opens. */
  const [view, setView] = useState<{ of: string; what: string } | null>(null);
  const field = useRef<HTMLFormElement>(null);
  const what = view && view.of === mealId ? view.what : null;
  const show = (next: string | null) =>
    setView(next && mealId ? { of: mealId, what: next } : null);
  const eater = eaters.find(({ id }) => id === what);
  const title = !meal
    ? null
    : eater
      ? `What did ${eater.name} eat?`
      : what === "dish"
        ? mealTitle(today, meal.plan.date, meal.plan.slot)
        : isEveryoneOut(meal)
          ? EATING_OUT
          : nameOf(meal);
  return (
    <Sheet
      open={mealId !== null}
      onClose={() => {
        show(null);
        onClose();
      }}
      onDone={() => field.current?.requestSubmit()}
      title={title}
    >
      <Live />
      {meal === null ? (
        <p className="pl-axis">This meal is no longer planned.</p>
      ) : !meal ? null : eater ? (
        <PersonAte
          key={eater.id}
          meal={meal}
          linked={linked}
          eater={eater}
          field={field}
          onDone={() => show(null)}
        />
      ) : what === "dish" ? (
        <ChangeMeal
          date={meal.plan.date}
          slot={meal.plan.slot}
          mealId={meal.plan.id}
          field={field}
          onClose={onClose}
          wasEaten
        />
      ) : (
        <>
          {meal.plan.recipeId && !isEveryoneOut(meal) ? (
            <SeeRecipe meal={meal} onFollow={onClose} />
          ) : null}
          <Everybody meal={meal} onOpen={show} />
        </>
      )}
    </Sheet>
  );
}

/** Listens while the sheet is open: Plates and Nutrition listen to other things. */
function Live() {
  useLiveMeals();
  return null;
}

function Everybody({
  meal,
  onOpen,
}: {
  meal: Meal;
  onOpen: (what: string) => void;
}) {
  const { eaters } = useHousehold();
  return (
    <>
      {eaters.map(({ id, name }) => (
        <Row
          key={id}
          action={
            <span className="block max-w-40 text-right wrap-break-word">
              {ateWords(meal, id)}
            </span>
          }
          onClick={() => onOpen(id)}
        >
          {name}
        </Row>
      ))}
      <div className="pl-axis">
        <button type="button" className="link" onClick={() => onOpen("dish")}>
          We had another dish
        </button>
      </div>
    </>
  );
}
