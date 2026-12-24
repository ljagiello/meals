"use client";

import { useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import { useEffect, useRef } from "react";
import {
  amountLines,
  amountsPerStep,
  stepToday,
  writtenFor,
} from "@/features/recipes/amounts";
import { IngredientList } from "@/features/recipes/ingredient-list";
import { recipeQuery, type SavedRecipe } from "@/features/recipes/recipe-query";
import { useWhileShown } from "@/features/recipes/use-while-shown";
import { useHousehold } from "@/lib/household";
import { useRefetchOnChange } from "@/lib/live-query";
import { End, Page } from "@/ui/page";
import { Sheet } from "@/ui/sheet";
import { useToast } from "@/ui/toast";
import {
  type Cooking,
  clockText,
  cookingKey,
  goTo,
  leftMs,
  tapTimer,
} from "./cooking";
import { LeaveLink } from "./leave-link";
import { Notice } from "./notice";
import { MEAL_TABLES, mealQuery, type PlannedMeal } from "./planned-meal";
import { Plates } from "./plates-screen";
import { allowSound } from "./sound";
import { useCooking, useNow } from "./use-cooking";
import { useWakeLock } from "./use-wake-lock";

/** One step per screen. Everything is loaded once at the start, the plates too, so a lost signal changes nothing. */
export function CookScreen({ mealId }: { mealId: string }) {
  const meal = useQuery(mealQuery(mealId));
  const recipeId = meal.data?.recipeId ?? null;
  const recipe = useQuery({
    ...recipeQuery(recipeId ?? ""),
    enabled: recipeId !== null,
  });
  useRefetchOnChange("meals", MEAL_TABLES);
  useOtherDish(recipeId);
  const failed = [meal, recipe].find(
    (query) => query.isError && query.data === undefined,
  );
  if (failed) return <Notice retry={() => failed.refetch()} />;
  if (meal.data === null)
    return <Notice>This meal is no longer planned.</Notice>;
  if (meal.data?.isCanceled) return <Notice>This meal was canceled.</Notice>;
  if (meal.data && (recipeId === null || recipe.data === null))
    return <Plates meal={meal.data} back="/" />;
  if (!meal.data || !recipe.data) return <Page>{null}</Page>;
  return <Steps meal={meal.data} recipe={recipe.data} />;
}

/** Says why the screen shows something else, when the other phone changes the dish while this one is cooking it. */
function useOtherDish(recipeId: string | null) {
  const toast = useToast();
  const shown = useRef<string | null>(null);
  useEffect(() => {
    if (shown.current && recipeId && shown.current !== recipeId)
      toast({ text: "This meal was just changed." });
    shown.current = recipeId;
  }, [recipeId, toast]);
  // A change that was made while this page was hidden is not news.
  useEffect(
    () => () => {
      shown.current = null;
    },
    [],
  );
}

function Steps({ meal, recipe }: { meal: PlannedMeal; recipe: SavedRecipe }) {
  const key = cookingKey(meal.id, recipe.id);
  const { cooking, change } = useCooking(key);
  const [isListOpen, setListOpen] = useWhileShown(false);
  useWakeLock();
  useEffect(() => {
    document.addEventListener("pointerdown", allowSound);
    return () => document.removeEventListener("pointerdown", allowSound);
  }, []);

  const { recipeUnits } = useHousehold();
  const { steps } = recipe;
  const go = (next: number) => {
    change((old, now) => goTo(old, next, now));
    window.scrollTo(0, 0);
  };
  const step = steps[cooking.step];
  if (!step)
    return (
      <Plates
        meal={meal}
        back={
          steps.length > 0
            ? () => go(steps.length - 1)
            : (`/recipes/${recipe.id}` as Route)
        }
      />
    );

  const lines = amountLines(
    recipe.components,
    new Map(
      meal.parts.flatMap(({ recipePartId, factor }) =>
        recipePartId ? [[recipePartId, factor] as const] : [],
      ),
    ),
  );
  const nameOf = (i: number) => steps[i]?.title ?? `Step ${i + 1}`;
  const minutes = step.minutes;
  const { text, isAsWritten } = stepToday(step.text, lines, recipeUnits);
  return (
    <Page wide>
      <div className="cooking">
        <section className="not-wide:hidden" aria-label="Ingredients">
          <h2 className="pl-axis">Amounts for this meal</h2>
          <IngredientList lines={lines} />
        </section>
        <div>
          <div className="bar">
            <b className="truncate">{recipe.shortTitle ?? recipe.title}</b>
            <LeaveLink href={`/recipes/${recipe.id}` as Route}>Close</LeaveLink>
          </div>
          <div
            className="grid auto-cols-fr grid-flow-col gap-1.5 pt-1"
            role="img"
            aria-label={`Step ${cooking.step + 1} of ${steps.length}`}
          >
            {steps.map(({ key }, i) => (
              <i
                key={key}
                className={`h-1 rounded-xs ${i <= cooking.step ? "bg-ink" : "bg-line"}`}
              />
            ))}
          </div>
          <div className="flex flex-1 flex-col items-center justify-center gap-3.5 px-2 py-6 text-center">
            <div className="flex flex-col gap-3.5" aria-live="polite">
              <h1>{nameOf(cooking.step)}</h1>
              <p className="text-pretty">{text}</p>
              <Small
                text={
                  isAsWritten
                    ? writtenFor(recipe.servings)
                    : (amountsPerStep(steps, lines, recipeUnits)[
                        cooking.step
                      ] ?? "")
                }
              />
            </div>
            {isAsWritten ? (
              <button
                type="button"
                className="link wide:hidden"
                onClick={() => setListOpen(true)}
              >
                Amounts for this meal
              </button>
            ) : null}
            {minutes ? (
              <TimerButton
                cooking={cooking}
                minutes={minutes}
                onTap={() => {
                  allowSound();
                  change((old, now) =>
                    tapTimer(
                      old,
                      old.step,
                      { name: nameOf(old.step), minutes },
                      now,
                    ),
                  );
                }}
              />
            ) : null}
          </div>
          <End>
            <OtherTimers cooking={cooking} onOpen={go} />
            <div className="pair">
              {cooking.step === 0 ? (
                <LeaveLink href={`/recipes/${recipe.id}` as Route}>
                  Back
                </LeaveLink>
              ) : (
                <button
                  type="button"
                  className="link"
                  onClick={() => go(cooking.step - 1)}
                >
                  Back
                </button>
              )}
              <button
                type="button"
                className="main"
                onClick={() => go(cooking.step + 1)}
              >
                {cooking.step < steps.length - 1 ? "Next" : "Serve"}
              </button>
            </div>
          </End>
        </div>
      </div>
      <Sheet
        open={isListOpen}
        onClose={() => setListOpen(false)}
        title="Amounts for this meal"
      >
        <IngredientList lines={lines} />
      </Sheet>
    </Page>
  );
}

const Small = ({ text }: { text: string }) =>
  text ? <p className="small text-pretty">{text}</p> : null;

function TimerButton({
  cooking,
  minutes,
  onTap,
}: {
  cooking: Cooking;
  minutes: number;
  onTap: () => void;
}) {
  const timer = cooking.timers[cooking.step];
  const isRunning = timer !== undefined && timer.endsAt !== null;
  const now = useNow(isRunning);
  const text = clockText(timer ? leftMs(timer, now) : minutes * 60_000);
  const isFirst = Object.keys(cooking.timers).every(
    (step) => Number(step) === cooking.step,
  );
  return (
    <>
      <button
        type="button"
        className="mt-3.5 flex min-h-16 items-center gap-4 px-2.5 font-bold text-title tabular-nums"
        aria-label={
          text === "Done"
            ? "Timer done"
            : `${isRunning ? "Pause" : "Start"} timer, ${text}`
        }
        onClick={onTap}
      >
        <span>{text}</span>
        {text === "Done" ? null : (
          <svg
            className="size-12 rounded-full border-[1.5px] border-accent fill-accent p-[13px]"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              d={isRunning ? "M5 3h5v18H5zM14 3h5v18h-5z" : "M6 2.5v19L21 12z"}
            />
          </svg>
        )}
      </button>
      {/* A locked phone stops every web page. Said once per meal; its place is kept, so nothing moves. */}
      <p className={`small ${isRunning && isFirst ? "" : "invisible"}`}>
        Rings only while the app is on the screen
      </p>
    </>
  );
}

/** Timers of other steps stay in sight, each with its name. A tap opens that step. */
function OtherTimers({
  cooking,
  onOpen,
}: {
  cooking: Cooking;
  onOpen: (step: number) => void;
}) {
  const others = Object.entries(cooking.timers).filter(
    ([step]) => Number(step) !== cooking.step,
  );
  const now = useNow(others.some(([, { endsAt }]) => endsAt !== null));
  return others.map(([step, timer]) => (
    <button
      key={step}
      type="button"
      className="row"
      onClick={() => onOpen(Number(step))}
    >
      <span className="what">{timer.name}</span>
      <b className="tabular-nums">{clockText(leftMs(timer, now))}</b>
    </button>
  ));
}
