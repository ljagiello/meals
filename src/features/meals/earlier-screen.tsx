"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useSheet } from "@/features/kitchen/use-sheet";
import { NotLoaded } from "@/features/recipes/not-loaded";
import { useHousehold } from "@/lib/household";
import { useHour } from "@/lib/use-today";
import { BackBar, Heading, Page } from "@/ui/page";
import { Row } from "@/ui/row";
import { ChangeMealSheet, type MealAt } from "./change-meal";
import { earlierDays } from "./days";
import { EatSheet } from "./eat-sheet";
import { EATING_OUT, isEveryoneOut, nameOf } from "./meal";
import { earlierQuery, useLiveMeals, useSituation } from "./use-meals";
import { longDay, remarks, shortDay } from "./words";

/** Two weeks at a time. */
const STEP = 14;

/** What was on the table: today's breakfast and lunch, then day by day back. A meal nobody planned can be filled in. */
export function EarlierScreen() {
  const { today, eaters, timezone } = useHousehold();
  const hour = useHour(timezone) ?? 0;
  useLiveMeals();
  const [length, setLength] = useState(STEP);
  const { data, isError, refetch } = useQuery({
    ...earlierQuery(today, length),
    placeholderData: (old) => old, // the days that are there stay while older ones are fetched
  });
  // Who usually eats elsewhere: without it, every lunch at school would look like a meal nobody planned.
  const { coming, isFailed, retry } = useSituation();
  const eating = useSheet<string>();
  const adding = useSheet<MealAt>();
  const usual = coming?.usual ?? [];
  const days =
    data && coming
      ? earlierDays(
          { meals: data.meals, eaters, usual },
          { today, hour, since: data.since },
        )
      : [];
  return (
    <Page>
      <BackBar href="/" />
      <Heading>Earlier meals</Heading>
      {(isError && !data) || isFailed ? (
        <NotLoaded
          retry={() => {
            void refetch();
            retry();
          }}
        />
      ) : null}
      {days.map(({ date, rows }) => (
        <section
          key={date}
          className="day wrap-break-word"
          aria-label={longDay(date)}
        >
          {rows.map(({ slot, meal }, i) => {
            const isOut = meal !== null && isEveryoneOut(meal);
            const name = !meal
              ? "Nothing planned"
              : isOut
                ? EATING_OUT
                : nameOf(meal);
            const note = meal ? remarks(meal, eaters, usual) : "";
            return (
              <Row
                key={slot}
                left={i === 0 ? shortDay(date) : null}
                leftStrong
                strong={slot === "dinner" && meal !== null && !isOut}
                dim={!meal || isOut}
                wrap
                note={
                  note ? (
                    <span className="block max-w-32 text-right">{note}</span>
                  ) : undefined
                }
                onClick={() =>
                  meal
                    ? eating.show(meal.plan.id)
                    : adding.show({ date, slot, mealId: null })
                }
                aria-label={`${shortDay(date)}, ${slot}: ${name}${note ? `, ${note}` : ""}`}
              >
                {name}
              </Row>
            );
          })}
        </section>
      ))}
      {data && coming ? (
        <div className="day pl-axis">
          <p className={days.length > 0 ? "small" : undefined}>
            {days.length > 0
              ? "Tap a meal if somebody ate more, less or something else."
              : "Nothing here yet."}
          </p>
          {data.hasMore ? (
            <button
              type="button"
              className="link"
              onClick={() => setLength(length + STEP)}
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
      <ChangeMealSheet
        at={adding.open ? adding.about : null}
        onClose={adding.close}
        past={data?.meals ?? []}
      />
    </Page>
  );
}
