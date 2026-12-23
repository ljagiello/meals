"use client";

import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { useSheet } from "@/features/kitchen/use-sheet";
import { NotLoaded } from "@/features/recipes/not-loaded";
import { useHousehold } from "@/lib/household";
import { useRefetchOnChange } from "@/lib/live-query";
import { Page } from "@/ui/page";
import { Row } from "@/ui/row";
import { ChangeMealSheet, type MealAt } from "./change-meal";
import { comingDays, type DayRow, emptyDays } from "./days";
import { EatSheet } from "./eat-sheet";
import { EATING_OUT, isEveryoneOut, type Meal, mealAt, nameOf } from "./meal";
import { PlanDaysSheet } from "./plan-days-sheet";
import { usePlanning, useSituation } from "./use-meals";
import { exceptions, listOf, longDay, shortDay, whoIsOut } from "./words";

/** What a meal, its people and its records are made of. */
const TABLES = [
  "planned_meals",
  "planned_meal_eaters",
  "intake_meals",
] as const;

/** The first tab: tonight, the coming days, and the way to everything else about food. */
export function MealsScreen() {
  const { today } = useHousehold();
  useRefetchOnChange("meals", TABLES);
  const { situation, coming, isFailed, retry } = useSituation();
  usePlanning(today); // so that a sheet has its dishes when it opens
  const changing = useSheet<MealAt>();
  const planning = useSheet<true>();
  const eating = useSheet<string>();
  const usual = coming?.usual ?? [];
  const known = { ...situation, usual };
  const dinner = mealAt(situation.meals, today, "dinner") ?? null;
  const isTonightEmpty = emptyDays(known, today)[0] === today;
  const open = (date: string, { slot, meal }: DayRow) => {
    // Somebody already said what they ate. Another dish can be chosen there too.
    if (meal?.status === "cooked") eating.show(meal.plan.id);
    else changing.show({ date, slot, mealId: meal?.plan.id ?? null });
  };
  const changeDinner = () => open(today, { slot: "dinner", meal: dinner });
  return (
    <Page tabs>
      {isFailed ? <NotLoaded retry={retry} /> : null}
      {coming ? (
        <>
          <section
            className="grid grid-cols-[var(--left)_1fr] gap-(--gap) pt-11"
            aria-label="Tonight"
          >
            <b className="pt-px text-right leading-(--text-title--line-height)">
              Tonight
            </b>
            <div>
              {dinner ? (
                <Dinner meal={dinner} onChange={changeDinner} />
              ) : isTonightEmpty ? (
                <NoDinner
                  hasRecipes={coming.hasRecipes}
                  onChoose={changeDinner}
                  onPlan={() => planning.show(true)}
                />
              ) : (
                <OutTonight onChange={changeDinner} />
              )}
            </div>
          </section>
          {comingDays(known, today).map(({ date, rows }) =>
            rows !== "empty" ? (
              <section key={date} className="day" aria-label={longDay(date)}>
                {rows.map((row, i) => (
                  <MealRow
                    key={row.slot}
                    left={i === 0 ? shortDay(date) : null}
                    day={longDay(date)}
                    row={row}
                    note={
                      row.meal
                        ? exceptions(row.meal, situation.eaters, usual)
                        : ""
                    }
                    onOpen={() => open(date, row)}
                  />
                ))}
              </section>
            ) : isTonightEmpty ? null : (
              <div key={date} className="day">
                <Row
                  left={shortDay(date)}
                  leftStrong
                  onClick={() => planning.show(true)}
                >
                  <b className="text-accent">Plan more days</b>
                </Row>
              </div>
            ),
          )}
        </>
      ) : null}
      {coming || isFailed ? (
        <div className="day">
          <Row href="/earlier">Earlier meals</Row>
          <Row href="/recipes">Recipes</Row>
          <Row href="/nutrition">Nutrition</Row>
          <Row href="/household">Household</Row>
        </div>
      ) : null}
      <ChangeMealSheet
        at={changing.open ? changing.about : null}
        onClose={changing.close}
      />
      <PlanDaysSheet
        open={planning.open}
        onClose={planning.close}
        situation={situation}
        usual={usual}
      />
      <EatSheet
        mealId={eating.open ? eating.about : null}
        onClose={eating.close}
      />
    </Page>
  );
}

const Title = ({ children }: { children: ReactNode }) => <h1>{children}</h1>;
const MainButton = "main mt-[18px]";

function ChangeDinner({ onChange }: { onChange: () => void }) {
  return (
    <button type="button" className="link" onClick={onChange}>
      Change dinner
    </button>
  );
}

function Dinner({ meal, onChange }: { meal: Meal; onChange: () => void }) {
  const { eaters } = useHousehold();
  if (isEveryoneOut(meal)) return <OutTonight onChange={onChange} />;
  const out = whoIsOut(meal, eaters).map(({ name }) => name);
  const details = [
    meal.minutes ? `${meal.minutes} minutes` : null,
    out.length > 0 ? `${listOf(out)} out` : null,
  ].filter(Boolean);
  return (
    <>
      <Title>{meal.plan.title}</Title>
      {details.length > 0 ? (
        <p className="pt-1.5 text-soft">{details.join(", ")}</p>
      ) : null}
      {meal.plan.recipeId ? (
        <Link className={MainButton} href={`/cook/${meal.plan.id}` as Route}>
          Cook
        </Link>
      ) : null}
      <ChangeDinner onChange={onChange} />
    </>
  );
}

function OutTonight({ onChange }: { onChange: () => void }) {
  return (
    <>
      <Title>{EATING_OUT}</Title>
      <ChangeDinner onChange={onChange} />
    </>
  );
}

function NoDinner({
  hasRecipes,
  onChoose,
  onPlan,
}: {
  hasRecipes: boolean;
  onChoose: () => void;
  onPlan: () => void;
}) {
  return (
    <>
      <Title>Nothing planned tonight</Title>
      {hasRecipes ? (
        <>
          <button type="button" className={MainButton} onClick={onChoose}>
            Choose a dish
          </button>
          <button type="button" className="link" onClick={onPlan}>
            Plan more days
          </button>
        </>
      ) : (
        <Link className={MainButton} href="/recipes/new">
          Add a recipe
        </Link>
      )}
    </>
  );
}

function MealRow({
  left,
  day,
  row: { slot, meal },
  note,
  onOpen,
}: {
  left: string | null;
  day: string;
  row: DayRow;
  note: string;
  onOpen: () => void;
}) {
  const isOut = meal !== null && isEveryoneOut(meal);
  const name = !meal ? "Nothing planned" : isOut ? EATING_OUT : nameOf(meal);
  return (
    <Row
      left={left}
      leftStrong
      strong={slot === "dinner" && meal !== null && !isOut}
      dim={!meal || isOut}
      note={note || undefined}
      onClick={onOpen}
      aria-label={`${day}, ${slot}: ${name}${note ? `, ${note}` : ""}`}
    >
      {name}
    </Row>
  );
}
