"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useSheet } from "@/features/kitchen/use-sheet";
import { NotLoaded } from "@/features/recipes/not-loaded";
import type { IsoDate } from "@/lib/dates";
import { useHousehold } from "@/lib/household";
import { useRefetchOnChange } from "@/lib/live-query";
import { BackBar, Heading, Page } from "@/ui/page";
import { Row } from "@/ui/row";
import { EatSheet } from "./eat-sheet";
import { EATING_OUT, isEveryoneOut, type Meal, nameOf } from "./meal";
import { earlierQuery, useSituation } from "./use-meals";
import { longDay, remarks, shortDay } from "./words";

const TABLES = [
  "planned_meals",
  "planned_meal_eaters",
  "intake_meals",
] as const;
/** Two weeks at a time. */
const STEP = 14;

/** What was on the table: today's breakfast and lunch, then day by day back. */
export function EarlierScreen() {
  const { today, eaters } = useHousehold();
  useRefetchOnChange("meals", TABLES);
  const [days, setDays] = useState(STEP);
  const { data, isError, refetch } = useQuery({
    ...earlierQuery(today, days),
    placeholderData: (old) => old, // the days that are there stay while older ones are fetched
  });
  const { coming } = useSituation();
  const eating = useSheet<string>();
  const byDay = new Map<IsoDate, Meal[]>();
  for (const meal of data?.meals ?? []) {
    const { date, slot } = meal.plan;
    if (date === today && slot === "dinner") continue; // that one is on the first page until midnight
    byDay.set(date, [...(byDay.get(date) ?? []), meal]);
  }
  const dates = [...byDay.keys()].sort().reverse();
  return (
    <Page>
      <BackBar href="/" />
      <Heading>Earlier meals</Heading>
      {data || !isError ? null : <NotLoaded retry={() => void refetch()} />}
      {dates.map((date) => (
        <section key={date} className="day" aria-label={longDay(date)}>
          {byDay.get(date)?.map((meal, i) => {
            const isOut = isEveryoneOut(meal);
            const name = isOut ? EATING_OUT : nameOf(meal);
            const note = remarks(meal, eaters, coming?.usual ?? []);
            const { id, slot } = meal.plan;
            return (
              <Row
                key={id}
                left={i === 0 ? shortDay(date) : null}
                leftStrong
                strong={slot === "dinner" && !isOut}
                dim={isOut}
                note={note || undefined}
                onClick={() => eating.show(id)}
                aria-label={`${shortDay(date)}, ${slot}: ${name}${note ? `, ${note}` : ""}`}
              >
                {name}
              </Row>
            );
          })}
        </section>
      ))}
      {data ? (
        <div className="day pl-axis">
          <p className={dates.length > 0 ? "small" : undefined}>
            {dates.length > 0
              ? "Tap a meal if somebody ate more, less or something else."
              : "Nothing here yet."}
          </p>
          {data.hasMore ? (
            <button
              type="button"
              className="link"
              onClick={() => setDays(days + STEP)}
            >
              Show more
            </button>
          ) : null}
        </div>
      ) : null}
      <EatSheet
        mealId={eating.open ? eating.about : null}
        onClose={eating.close}
      />
    </Page>
  );
}
