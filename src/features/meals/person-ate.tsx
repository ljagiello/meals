"use client";

import { type RefObject, useState } from "react";
import {
  estimateTypedMeal,
  readTypedMeal,
} from "@/features/imports/typed-meal";
import { useHousehold } from "@/lib/household";
import { AddField } from "@/ui/field";
import { CheckRow, Choices } from "@/ui/row";
import { join, recordEaten } from "./changes";
import { type Ate, ateOut, howOf, isOut, sizeOf } from "./eaten";
import { EATING_OUT, type EstimatedMeal, type Meal } from "./meal";
import {
  type Dish,
  findDishes,
  joinMeal,
  plateOfDish,
  sizedMeal,
} from "./planner";
import { useChange, usePlannedChange } from "./use-change";
import { usePlanning, useSituation } from "./use-meals";

const SIZES = ["small", "normal", "big"] as const;

/** "What did Teen eat?" A tap applies at once and goes back to the meal. */
export function PersonAte({
  meal,
  linked,
  eater,
  field,
  onDone,
}: {
  meal: Meal;
  linked: Meal[];
  eater: { id: string; name: string };
  /** For the button of the sheet: it saves what is typed, too. */
  field: RefObject<HTMLFormElement | null>;
  onDone: () => void;
}) {
  const { eaters } = useHousehold();
  const { situation } = useSituation();
  const { date, slot } = meal.plan;
  const { planning, load } = usePlanning(date);
  const change = useChange();
  const plannedChange = usePlannedChange(load);
  const [text, setText] = useState("");

  const isAway = isOut(meal, eater.id);
  const ate = howOf(meal, eater.id) ?? { how: isAway ? "out" : "planned" };
  /** `words` = what follows the name in the message: "ate less". */
  const say = (next: Ate, words: string) => {
    onDone();
    if (next.how !== ate.how || next.how === "other")
      change(recordEaten(meal, eater.id, next, `${eater.name} ${words}`));
  };
  const known = { eaters, meals: [...linked, ...situation.meals] };
  const here = () => {
    onDone();
    void plannedChange((planning) =>
      join(
        meal,
        eater.id,
        joinMeal(planning, known, meal, eater.id),
        linked,
        `${eater.name} ate here`,
      ),
    );
  };

  const typed = text.trim();
  const dishes = typed && planning ? findDishes(planning, typed) : [];
  const dish = ({ recipe, shortTitle }: Dish) => {
    onDone();
    const title = shortTitle ?? recipe.title;
    void plannedChange((planning) =>
      recordEaten(
        meal,
        eater.id,
        {
          how: "other",
          title,
          guess: plateOfDish(planning, known, {
            date,
            slot,
            recipeId: recipe.id,
            eaterId: eater.id,
          }),
        },
        `${eater.name}: ${title}`,
      ),
    );
  };
  const words = (title: string) => {
    onDone();
    void plannedChange((planning) =>
      recordEaten(
        meal,
        eater.id,
        {
          how: "other",
          title,
          guess: sizedMeal(planning, eater.id, date, slot, "normal", title),
        },
        `${eater.name}: ${title}`,
        async () =>
          estimateTypedMeal({
            text: title,
            foods: await readTypedMeal(title),
            eaterId: eater.id,
            date,
            slot,
          }),
      ),
    );
  };

  // How big a meal elsewhere was. Without a target nobody knows what a normal one is.
  const title =
    ate.how === "other" ? ate.title : ate.how === "out" ? EATING_OUT : null;
  const sizes =
    planning && title
      ? {
          small: sizedMeal(planning, eater.id, date, slot, "small", title),
          normal: sizedMeal(planning, eater.id, date, slot, "normal", title),
          big: sizedMeal(planning, eater.id, date, slot, "big", title),
        }
      : null;
  const guess: EstimatedMeal | null =
    ate.how === "other"
      ? ate.guess
      : (meal.plan.eaters.find((e) => e.eaterId === eater.id)?.estimate ??
        null);

  const options: { ate: Ate; label: string; words: string }[] = isAway
    ? [
        { ate: { how: "out" }, label: "Ate out", words: "ate out" },
        { ate: { how: "nothing" }, label: "Nothing", words: "ate nothing" },
      ]
    : [
        {
          ate: { how: "planned" },
          label: "As planned",
          words: "ate as planned",
        },
        { ate: { how: "less" }, label: "Less", words: "ate less" },
        { ate: { how: "more" }, label: "More", words: "ate more" },
        { ate: { how: "nothing" }, label: "Nothing", words: "ate nothing" },
      ];
  return (
    <>
      <Choices label={`What did ${eater.name} eat?`}>
        {typed ? (
          dishes.map((one) => (
            <CheckRow
              key={one.recipe.id}
              role="radio"
              checked={false}
              onToggle={() => dish(one)}
            >
              {one.shortTitle ?? one.recipe.title}
            </CheckRow>
          ))
        ) : (
          <>
            {options.map((option) => (
              <CheckRow
                key={option.label}
                role="radio"
                checked={
                  option.ate.how === "out"
                    ? ateOut(ate)
                    : option.ate.how === ate.how
                }
                onToggle={() => say(option.ate, option.words)}
              >
                {option.label}
              </CheckRow>
            ))}
            {isAway && meal.plan.title !== EATING_OUT ? (
              <CheckRow role="radio" checked={false} onToggle={here}>
                Ate here
              </CheckRow>
            ) : null}
            {ate.how === "other" && !ateOut(ate) ? (
              <CheckRow role="radio" checked onToggle={onDone}>
                {ate.title}
              </CheckRow>
            ) : null}
          </>
        )}
      </Choices>
      <AddField
        ref={field}
        label="Something else"
        placeholder="Something else"
        onText={setText}
        onSubmit={words}
      />
      {sizes?.normal && title && !typed ? (
        <section className="section">
          <h2 className="pl-axis">How big was the meal?</h2>
          <Choices label="How big was the meal?">
            {SIZES.map((size) => (
              <CheckRow
                key={size}
                role="radio"
                checked={sizeOf(guess, sizes) === size}
                onToggle={() =>
                  say(
                    { how: "other", title, guess: sizes[size] },
                    `ate a ${size} meal`,
                  )
                }
              >
                <span className="capitalize">{size}</span>
              </CheckRow>
            ))}
          </Choices>
        </section>
      ) : null}
    </>
  );
}
