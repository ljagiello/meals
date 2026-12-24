"use client";

import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { madeOf } from "@/domain/needs";
import { useSheet } from "@/features/kitchen/use-sheet";
import { NotLoaded } from "@/features/recipes/not-loaded";
import { useNeeds } from "@/features/recipes/use-needs";
import { useRecipeList } from "@/features/recipes/use-recipe-list";
import { useHousehold } from "@/lib/household";
import { useRefetchOnChange } from "@/lib/live-query";
import { useHour } from "@/lib/use-today";
import { Page } from "@/ui/page";
import { Row } from "@/ui/row";
import { ChangeMealSheet, type MealAt } from "./change-meal";
import { comingDays, type DayRow, emptyDays, stillToday } from "./days";
import { EatSheet } from "./eat-sheet";
import { remarkOf } from "./foods";
import { EATING_OUT, isEveryoneOut, type Meal, mealAt, nameOf } from "./meal";
import { PlanDaysSheet } from "./plan-days-sheet";
import { Remark } from "./remark";
import { useLiveMeals, usePlanning, useSituation } from "./use-meals";
import { exceptions, longDay, outWords, shortDay, whoIsOut } from "./words";

/** What is at home decides what has to be bought. */
const STOCK = ["stock_items"] as const;

/** The first tab: tonight, the coming days, and the way to everything else about food. */
export function MealsScreen() {
  const { today, timezone } = useHousehold();
  const hour = useHour(timezone);
  useLiveMeals();
  const { situation, coming, isFailed, retry } = useSituation();
  useRefetchOnChange("kitchen", STOCK);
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
  const planDays =
    situation.meals.length > 0 ? "Plan more days" : "Plan some days";
  const changeDinner = () => open(today, { slot: "dinner", meal: dinner });
  const day = (date: string, rows: DayRow[]) =>
    rows.length > 0 ? (
      <section
        key={date}
        className="day wrap-break-word"
        aria-label={date === today ? "Today" : longDay(date)}
      >
        {rows.map((row, i) => (
          <MealRow
            key={row.slot}
            left={i > 0 ? null : date === today ? "Today" : shortDay(date)}
            day={date === today ? "Today" : longDay(date)}
            row={row}
            note={row.meal ? exceptions(row.meal, situation.eaters, usual) : ""}
            onOpen={() => open(date, row)}
          />
        ))}
      </section>
    ) : null;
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
                  planDays={planDays}
                  onChoose={changeDinner}
                  onPlan={() => planning.show(true)}
                />
              ) : (
                <OutTonight onChange={changeDinner} />
              )}
            </div>
          </section>
          {day(today, hour === null ? [] : stillToday(known, today, hour))}
          {comingDays(known, today).map(({ date, rows }) =>
            rows !== "empty" ? (
              day(date, rows)
            ) : isTonightEmpty ? null : (
              <div key={date} className="day">
                <Row
                  left={shortDay(date)}
                  leftStrong
                  onClick={() => planning.show(true)}
                >
                  <b className="text-accent">{planDays}</b>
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
  const { rows, isFailed } = useRecipeList();
  const needs = useNeeds();
  if (isEveryoneOut(meal)) return <OutTonight onChange={onChange} />;
  const { recipeId } = meal.plan;
  const recipe = rows?.find(({ id }) => id === recipeId);
  const out = whoIsOut(meal, eaters);
  const details = [
    meal.minutes ? `${meal.minutes} minutes` : null,
    remarkOf(meal, needs),
  ].filter(Boolean);
  return (
    <>
      <Title>{nameOf(meal)}</Title>
      {/* What is known a moment later has its room from the start, so that Cook stays in its place. */}
      {recipe || (recipeId && !rows && !isFailed) ? (
        <p className="small min-h-6 pt-1">{recipe && madeOf(recipe.needs)}</p>
      ) : null}
      {recipeId || details.length > 0 ? (
        <p className="min-h-7 pt-1.5 text-soft">{details.join(", ")}</p>
      ) : null}
      {out.length > 0 ? (
        <p className="text-soft">{outWords(out, meal, eaters)}</p>
      ) : null}
      {recipeId ? (
        <Link className={MainButton} href={`/recipes/${recipeId}` as Route}>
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
  planDays,
  onChoose,
  onPlan,
}: {
  hasRecipes: boolean;
  /** The words on its button. */
  planDays: string;
  onChoose: () => void;
  onPlan: () => void;
}) {
  return (
    <>
      <Title>Nothing planned</Title>
      {hasRecipes ? (
        <>
          <button type="button" className={MainButton} onClick={onChoose}>
            Choose a dish
          </button>
          <button type="button" className="link" onClick={onPlan}>
            {planDays}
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
      note={note ? <Remark>{note}</Remark> : undefined}
      onClick={onOpen}
      aria-label={`${day}, ${slot}: ${name}${note ? `, ${note}` : ""}`}
    >
      {name}
    </Row>
  );
}
