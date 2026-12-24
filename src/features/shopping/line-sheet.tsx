"use client";

import type { ForMeal, ShopLine } from "@/domain/shopping";
import { useHousehold } from "@/lib/household";
import { CheckRow, Choices, Row } from "@/ui/row";
import { Sheet } from "@/ui/sheet";
import { comingMeals, dayName, FINE } from "./what-for";

/** One line of the list: the meals that miss it, its shop, and a way off the list. */
export function LineSheet({
  line,
  open,
  onClose,
  onMeal,
  onMove,
  onHave,
  onRemove,
}: {
  line: ShopLine;
  open: boolean;
  onClose: () => void;
  /** Another dish for this meal. */
  onMeal: (meal: ForMeal) => void;
  onMove: (storeId: string) => void;
  onHave: () => void;
  onRemove: () => void;
}) {
  const { today, stores } = useHousehold();
  const byHand = line.source === "manual";
  const meals = comingMeals(line, today);
  const day = ({ date, slot }: ForMeal) =>
    date !== today ? dayName(date) : slot === "dinner" ? "Tonight" : "Today";
  return (
    <Sheet open={open} onClose={onClose} title={line.label}>
      {meals.length > 0 ? (
        <section className="pb-5">
          <h2 className="pl-axis">What it is for</h2>
          {meals.map((meal) => (
            <Row
              key={meal.mealId}
              left={day(meal)}
              under={meal.canDoWithout ? FINE : null}
              action="Change"
              onClick={() => onMeal(meal)}
            >
              {meal.dish}
            </Row>
          ))}
        </section>
      ) : null}
      <h2 className="pl-axis">Shop</h2>
      <Choices label="Shop">
        {stores.map((store) => (
          <CheckRow
            key={store.id}
            role="radio"
            checked={store.id === line.storeId}
            onToggle={() => onMove(store.id)}
          >
            {store.name}
          </CheckRow>
        ))}
      </Choices>
      {line.checkedAt === null ? (
        <div className="pl-axis">
          <button
            type="button"
            className="link"
            onClick={byHand ? onRemove : onHave}
          >
            {byHand ? "Remove from the list" : "I already have this"}
          </button>
        </div>
      ) : null}
    </Sheet>
  );
}
