"use client";

import { useIsFetching, useQuery } from "@tanstack/react-query";
import { type ReactNode, useMemo } from "react";
import { SLOTS, type Slot } from "@/domain/drafts";
import type { PlannedMealInput } from "@/domain/plan";
import { dishOf, type Planning, planMeal } from "@/features/meals/planner";
import { usePlanning, useSituation } from "@/features/meals/use-meals";
import { listOf, mealTitle, when } from "@/features/meals/words";
import type { IsoDate } from "@/lib/dates";
import { useHousehold } from "@/lib/household";
import { createClient } from "@/lib/supabase/client";
import { Row } from "@/ui/row";
import { calories, grams } from "./format";
import { loadDayOfPlates } from "./load-plates";
import {
  type Day,
  type PlannedPlates,
  type Plate,
  plateOf,
  withMeal,
} from "./plates";

const TITLE = "What each of you gets";

/** The plates of a meal nobody has saved, with the same numbers as if somebody had. */
function platesOf(
  plan: PlannedMealInput,
  sides: Planning["sides"],
  fiber: Map<string, number | null>,
): PlannedPlates {
  return {
    slot: plan.slot,
    components: plan.components,
    portions: plan.portions,
    sides: plan.boosters.flatMap(({ eaterId, productId, grams }) => {
      const side = sides.find((food) => food.productId === productId);
      if (!side) return [];
      const fiberG = fiber.get(productId) ?? null;
      const per100g = { ...side.per100g, fiberG };
      return [{ eaterId, name: side.name, grams, per100g, hasNumbers: true }];
    }),
  };
}

/** A dish that is not planned: what the planner would put on the plates today, at dinner, or at its own meal if it is none for dinner. */
function useIfPlannedToday(recipeId: string) {
  const { today, eaters } = useHousehold();
  const { planning } = usePlanning(today);
  const { situation, coming } = useSituation();
  return useMemo(() => {
    const dish = planning && coming && dishOf(planning, recipeId);
    if (!dish) return null;
    const { slots } = dish.candidate;
    const slot: Slot =
      slots.length === 0 || slots.includes("dinner")
        ? "dinner"
        : (SLOTS.find((one) => slots.includes(one)) ?? "dinner");
    const at = { date: today, slot, recipeId, meal: null };
    try {
      // It is never saved, so any id will do.
      const plan = planMeal(
        planning,
        { eaters, meals: situation.meals },
        { ...at, newId: recipeId },
      );
      return { plan, sides: planning.sides };
    } catch {
      return null; // a recipe with an impossible number: the rest of its page is still of use
    }
  }, [planning, coming, situation.meals, eaters, today, recipeId]);
}

/** Names begin with a capital, but these stand in the middle of a sentence. */
const inSentence = (name: string): string =>
  /^(Greek|Swiss|[A-Z]{2})/.test(name)
    ? name
    : name.charAt(0).toLowerCase() + name.slice(1);

function details({ atLeast, sides, ...plate }: Plate): string {
  const facts = [
    `${grams(plate.proteinG)} protein`,
    plate.carbsG === null ? null : `${grams(plate.carbsG)} carbs`,
    plate.fatG === null ? null : `${grams(plate.fatG)} fat`,
  ]
    .filter((fact) => fact !== null)
    .map((fact) => fact.replaceAll(" ", "\u00a0")); // a line never ends between a number and its word
  if (sides.length > 0)
    facts.push(`with\u00a0${listOf(sides.map(inSentence))}`);
  return `${atLeast ? "At least " : ""}${facts.join(", ")}`;
}

/**
 * The end of the page of a dish: what is on the plate of each person at the table, with the numbers of the Nutrition page.
 * It is about one meal and says which. Owner: nutrition.
 */
export function WhatEachGets({
  recipeId,
  meal,
}: {
  recipeId: string;
  /** The planned meal the page is about. null = the dish is not planned. */
  meal: { id: string; date: IsoDate; slot: Slot } | null;
}) {
  const { today, eaters } = useHousehold();
  const date = meal?.date ?? today;
  const { data, isPending, fetchStatus } = useQuery({
    queryKey: ["meals", "plates", date],
    queryFn: () => loadDayOfPlates(createClient(), date),
  });
  const ifPlanned = useIfPlannedToday(recipeId);
  const isFetching = useIsFetching({ queryKey: ["meals"] }) > 0;

  // A meal that gets another dish stays the same meal: until it is read again, its plates are those of the dish before.
  const saved = data?.meals.find(
    (one) => one.id === meal?.id && one.recipeId === recipeId,
  );
  const table = useMemo(() => {
    if (!data) return null;
    const at = (plates: PlannedPlates, of: Day) =>
      eaters.flatMap(({ id, name }) => {
        const plate = plateOf(id, plates, of, data.foods);
        return plate ? [{ id, name, plate }] : [];
      });
    if (meal)
      return saved
        ? {
            about: mealTitle(today, meal.date, saved.slot),
            people: at(saved, data),
          }
        : null;
    if (!ifPlanned) return null;
    const { plan, sides } = ifPlanned;
    const plates = platesOf(plan, sides, data.sideFiber);
    return {
      about: `If planned for ${when(today, today, plan.slot)}`,
      people: at(plates, withMeal(data, plates)),
    };
  }, [data, meal, saved, ifPlanned, eaters, today]);

  if (table) {
    // Nobody knows anything about any of its food: no numbers are better than zeros.
    if (table.people.every(({ plate }) => plate.kcal < 5)) return null;
    return (
      <section className="section" aria-label={TITLE}>
        <h2 className="pl-axis">{TITLE}</h2>
        <p className="small pl-axis">{table.about}</p>
        {table.people.map(({ id, name, plate }) => (
          <Person
            key={id}
            name={name}
            kcal={calories(plate.kcal, plate.atLeast)}
          >
            {details(plate)}
          </Person>
        ))}
      </section>
    );
  }
  // Without a signal there is nothing here. While it is read, its place is kept, so that nothing below it jumps.
  const isBehind = data !== undefined && meal !== null && !saved;
  if (!(isPending ? fetchStatus === "fetching" : isFetching || isBehind))
    return null;
  return (
    <section className="section invisible" aria-hidden>
      <h2>{TITLE}</h2>
      <p className="small">{"\u00a0"}</p>
      {eaters.map(({ id, name }) => (
        <Person key={id} name={name} kcal="">
          {"\u00a0"}
        </Person>
      ))}
    </section>
  );
}

/** Calories in the left column, their unit below them: "1,050 kcal" on one line is wider than the column. */
const Person = ({
  name,
  kcal,
  children,
}: {
  name: string;
  kcal: string;
  children: ReactNode;
}) => (
  <Row
    left={
      <>
        {kcal} <span className="small block">kcal</span>
      </>
    }
    under={children}
  >
    {name}
  </Row>
);
