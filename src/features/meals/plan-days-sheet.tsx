"use client";

import { useHousehold } from "@/lib/household";
import { Row } from "@/ui/row";
import { Sheet } from "@/ui/sheet";
import { addMeals } from "./changes";
import { emptyDays, openMeals } from "./days";
import { planOpen, type Situation, type UsualMeal } from "./planner";
import { usePlannedChange } from "./use-change";
import { usePlanning } from "./use-meals";
import { dayAndNumber } from "./words";

const hourIn = (timeZone: string) =>
  Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "numeric",
      hourCycle: "h23",
    }).format(new Date()),
  );

/** "Plan more days": one tap fills the empty days up to that one. */
export function PlanDaysSheet({
  open,
  onClose,
  situation,
  usual,
}: {
  open: boolean;
  onClose: () => void;
  situation: Situation;
  usual: UsualMeal[];
}) {
  const { today, timezone } = useHousehold();
  const { load } = usePlanning(today);
  const change = usePlannedChange(load);
  const known = { ...situation, usual };
  const days = emptyDays(known, today);
  const fill = (count: number) => {
    onClose();
    const chosen = days.slice(0, count);
    const last = chosen.at(-1);
    if (!last) return;
    void change((planning) => {
      const plans = planOpen(
        planning,
        situation,
        openMeals(known, today, chosen, hourIn(timezone)),
      );
      if (plans.length === 0) return "No dish fits. Add another recipe.";
      const looks = new Map(planning.dishes.map((d) => [d.recipe.id, d]));
      return addMeals(
        plans.map((plan) => {
          const dish = looks.get(plan.recipeId ?? "");
          return {
            plan,
            look: {
              shortTitle: dish?.shortTitle ?? null,
              minutes: dish?.minutes ?? null,
            },
          };
        }),
        count === 1
          ? `${dayAndNumber(last)} is planned`
          : `Planned until ${dayAndNumber(last)}`,
      );
    });
  };
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="How many days?"
      closeLabel="Cancel"
    >
      {days.map((date, i) => (
        <Row
          key={date}
          left={i === 0 ? "1 day" : `${i + 1} days`}
          onClick={() => fill(i + 1)}
        >
          {i === 0 ? "only" : "until"} {dayAndNumber(date)}
        </Row>
      ))}
    </Sheet>
  );
}
