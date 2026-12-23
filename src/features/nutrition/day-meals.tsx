"use client";

import { useState } from "react";
import { EatSheet } from "@/features/meals/eat-sheet";
import { Row } from "@/ui/row";
import { calories, grams } from "./format";
import type { DayMeal } from "./load-nutrition";

function details(meal: DayMeal): string | null {
  if (meal.state === "skipped") return "Ate nothing";
  if (meal.kcal === null) return "Unknown";
  if (meal.estimated && meal.kcalLow !== null && meal.kcalHigh !== null)
    return `${Math.round(meal.proteinLow ?? 0)} to ${Math.round(meal.proteinHigh ?? 0)} g protein, ${calories(meal.kcalLow)} to ${calories(meal.kcalHigh)} kcal`;
  const facts = [
    meal.proteinG === null ? null : `${grams(meal.proteinG)} protein`,
    `${calories(meal.kcal)} kcal`,
    meal.carbsG === null ? null : `${grams(meal.carbsG)} carbs`,
    meal.fatG === null ? null : `${grams(meal.fatG)} fat`,
  ]
    .filter((fact) => fact !== null)
    .map((fact) => fact.replaceAll(" ", "\u00a0")) // a line never ends between a number and its word
    .join(", ");
  return meal.atLeast ? `At least ${facts}` : facts;
}

/** The meals of one day for one person. A tap opens what each person really ate. */
export function DayMeals({ meals }: { meals: DayMeal[] }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      {meals.map((meal) => {
        const { mealId } = meal;
        return (
          <Row
            key={meal.slot}
            wrap
            strong={meal.slot === "dinner"}
            dim={meal.estimated}
            note={
              meal.estimated
                ? "Estimate"
                : meal.state === "changed"
                  ? "Changed"
                  : undefined
            }
            onClick={mealId ? () => setOpen(mealId) : undefined}
          >
            {meal.title}
            <span className="small block font-normal">{details(meal)}</span>
          </Row>
        );
      })}
      <EatSheet mealId={open} onClose={() => setOpen(null)} />
    </>
  );
}
