"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useSheet } from "@/features/kitchen/use-sheet";
import { NotLoaded } from "@/features/recipes/not-loaded";
import { useHousehold } from "@/lib/household";
import { useHour } from "@/lib/use-today";
import { BackBar, Columns, Heading, Page } from "@/ui/page";
import { Row } from "@/ui/row";
import { ChangeMealSheet, type MealAt } from "./change-meal";
import { DayName, SlotName } from "./day-name";
import { earlierDays } from "./days";
import { EatSheet } from "./eat-sheet";
import { EATING_OUT, isEveryoneOut, nameOf } from "./meal";
import { Remark } from "./remark";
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
    <Page wide>
      <BackBar href="/" inTopLine />
      <Heading>Earlier meals</Heading>
      {(isError && !data) || isFailed ? (
        <NotLoaded
          retry={() => {
            void refetch();
            retry();
          }}
        />
      ) : null}
      {days.length > 0 ? (
        <p className="small pl-axis">
          Tap a meal if somebody ate more, less or something else.
        </p>
      ) : null}
      <Columns>
        {days.map(({ date, rows }) => (
          <section
            key={date}
            className="day wrap-break-word"
            aria-label={date === today ? "Today" : longDay(date)}
          >
            <DayName>{date === today ? "Today" : shortDay(date)}</DayName>
            {rows.map(({ slot, meal }) => {
              const isOut = meal !== null && isEveryoneOut(meal);
              const name = !meal
                ? "Nothing planned"
                : isOut
                  ? EATING_OUT
                  : nameOf(meal);
              const note = meal ? remarks(meal, eaters, usual) : "";
              const day = date === today ? "Today" : shortDay(date);
              return (
                <Row
                  key={slot}
                  left={<SlotName slot={slot} />}
                  strong={slot === "dinner" && meal !== null && !isOut}
                  dim={!meal || isOut}
                  note={note ? <Remark>{note}</Remark> : undefined}
                  onClick={() =>
                    meal
                      ? eating.show(meal.plan.id)
                      : adding.show({ date, slot, mealId: null })
                  }
                  aria-label={`${day}, ${slot}: ${name}${note ? `, ${note}` : ""}`}
                >
                  {name}
                </Row>
              );
            })}
          </section>
        ))}
      </Columns>
      {data && coming ? (
        <div className="day pl-axis">
          {days.length > 0 ? null : <p>Nothing here yet.</p>}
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
