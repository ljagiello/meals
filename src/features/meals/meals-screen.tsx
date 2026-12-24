"use client";

import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { SLOTS } from "@/domain/drafts";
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
import {
  allOfToday,
  comingDays,
  type DayRow,
  emptyDays,
  inWeeks,
  stillToday,
} from "./days";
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
  const open = (date: string, { slot, meal }: DayRow, isOver = false) => {
    // Somebody already said what they ate, or can say it now. Another dish can be chosen there too.
    if (meal && (isOver || meal.status === "cooked")) eating.show(meal.plan.id);
    else changing.show({ date, slot, mealId: meal?.plan.id ?? null });
  };
  const planDays =
    situation.meals.length > 0 ? "Plan more days" : "Plan some days";
  const changeDinner = () => open(today, { slot: "dinner", meal: dinner });
  const row = (date: string, row: DayRow, isFirst: boolean, isOver = false) => (
    <MealRow
      left={!isFirst ? null : date === today ? "Today" : shortDay(date)}
      day={date === today ? "Today" : longDay(date)}
      row={row}
      isOver={isOver}
      note={row.meal ? exceptions(row.meal, situation.eaters, usual) : ""}
      onOpen={() => open(date, row, isOver)}
    />
  );
  /** The phone has today's dinner at the top, and what is over under "Earlier meals". The table on a laptop has the whole day. */
  const onPhone =
    hour === null ? [] : stillToday(known, today, hour).map(({ slot }) => slot);
  const wholeToday = hour === null ? [] : allOfToday(known, today, hour);
  const todaySection =
    wholeToday.length > 0 ? (
      <section
        key={today}
        className={`day wrap-break-word ${onPhone.length > 0 ? "" : "not-wide:hidden"}`}
        aria-label="Today"
      >
        <DayName>Today</DayName>
        {wholeToday.map(({ isOver, ...meal }) => (
          <div
            key={meal.slot}
            data-slot={meal.slot}
            className={onPhone.includes(meal.slot) ? "" : "not-wide:hidden"}
          >
            {row(today, meal, meal.slot === onPhone[0], isOver)}
          </div>
        ))}
      </section>
    ) : null;
  const sections = [
    ...(todaySection ? [todaySection] : []),
    ...comingDays(known, today).flatMap(({ date, rows }) =>
      rows !== "empty" ? (
        <section
          key={date}
          className="day wrap-break-word"
          aria-label={longDay(date)}
        >
          <DayName>{shortDay(date)}</DayName>
          {rows.map((meal, i) => (
            <div key={meal.slot} data-slot={meal.slot}>
              {row(date, meal, i === 0)}
            </div>
          ))}
        </section>
      ) : isTonightEmpty ? (
        []
      ) : (
        <div key={date} className="day">
          <DayName>{shortDay(date)}</DayName>
          <div data-slot="breakfast">
            <Row
              left={shortDay(date)}
              leftStrong
              onClick={() => planning.show(true)}
            >
              <b className="text-accent">{planDays}</b>
            </Row>
          </div>
        </div>
      ),
    ),
  ];
  return (
    <Page tabs wide>
      {isFailed ? <NotLoaded retry={retry} /> : null}
      {coming ? (
        <>
          <section
            className="grid grid-cols-[var(--left)_1fr] gap-(--gap) pt-11 wide:grid-cols-[84px_1fr] wide:gap-6 wide:pt-6"
            aria-label="Tonight"
          >
            <b className="pt-px text-right leading-(--text-title--line-height) wide:text-left">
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
          {inWeeks(sections).map((week, _, { length }) => (
            <div
              key={week[0]?.key}
              className="week"
              data-many={length > 1 || undefined}
            >
              <div className="not-wide:hidden">
                {SLOTS.map((slot) => (
                  <span
                    key={slot}
                    data-slot={slot}
                    className="py-[11px] text-soft capitalize"
                  >
                    {slot}
                  </span>
                ))}
              </div>
              {week}
            </div>
          ))}
        </>
      ) : null}
      {coming || isFailed ? (
        <div className="day wide:hidden">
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

/** Above its column on a laptop. On the phone it stands on the left of the first meal. */
const DayName = ({ children }: { children: ReactNode }) => (
  <b className="not-wide:hidden" aria-hidden="true">
    {children}
  </b>
);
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
        <div className="wide:flex wide:items-end wide:gap-6">
          <Link
            className={`${MainButton} wide:w-60`}
            href={`/recipes/${recipeId}` as Route}
          >
            Cook
          </Link>
          <div className="wide:pb-[5px]">
            <ChangeDinner onChange={onChange} />
          </div>
        </div>
      ) : (
        <ChangeDinner onChange={onChange} />
      )}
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
  isOver,
  note,
  onOpen,
}: {
  left: string | null;
  day: string;
  row: DayRow;
  isOver: boolean;
  note: string;
  onOpen: () => void;
}) {
  const { rows } = useRecipeList();
  const needs = useNeeds();
  const recipe = rows?.find(({ id }) => id === meal?.plan.recipeId);
  const isOut = meal !== null && isEveryoneOut(meal);
  const name = !meal ? "Nothing planned" : isOut ? EATING_OUT : nameOf(meal);
  return (
    <Row
      left={left}
      leftStrong
      strong={slot === "dinner" && meal !== null && !isOut}
      dim={!meal || isOut}
      note={
        note ? (
          <span className="wide:hidden">
            <Remark>{note}</Remark>
          </span>
        ) : undefined
      }
      onClick={onOpen}
      aria-label={`${day}, ${slot}: ${name}${note ? `, ${note}` : ""}`}
    >
      {name}
      {/* A laptop has room for what the phone says in the sheet: what is in it and what is missing. */}
      {meal ? (
        // An inline block like the line below a name elsewhere: a line under the name stays under the name.
        <span className="small inline-block w-full align-top font-normal not-wide:hidden">
          {recipe && !isOut ? madeOf(recipe.needs) : ""}
          <span className="block">
            {[isOut || isOver ? "" : remarkOf(meal, needs), note]
              .filter(Boolean)
              .join(", ")}
          </span>
        </span>
      ) : null}
    </Row>
  );
}
