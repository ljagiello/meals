"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { type Need, toBuy } from "@/domain/needs";
import { cookingKey, hasStarted } from "@/features/cook/cooking";
import {
  MEAL_TABLES,
  mealsWithDishQuery,
  type PlannedMeal,
} from "@/features/cook/planned-meal";
import { useCooking } from "@/features/cook/use-cooking";
import { WhichDinnerSheet } from "@/features/meals/which-dinner-sheet";
import { RecipeNutrition } from "@/features/nutrition/nutrition-section";
import { WhatEachGets } from "@/features/nutrition/what-each-gets";
import { useHousehold } from "@/lib/household";
import { useRefetchOnChange } from "@/lib/live-query";
import { BackBar, Beside, End, Page } from "@/ui/page";
import { Row } from "@/ui/row";
import { amountLines, stepToday, writtenFor } from "./amounts";
import {
  foodRemark,
  forWhom,
  homeSummary,
  leftoversFrom,
  mealOfDish,
  sidesOf,
} from "./for-meal";
import { IngredientList, SideList } from "./ingredient-list";
import { NotLoaded } from "./not-loaded";
import { recipeQuery, type SavedRecipe } from "./recipe-query";
import { useNeedsOfDish } from "./use-recipe-list";
import { useWhileShown } from "./use-while-shown";

const STOCK_TABLES = ["stock_items"] as const;

/** `asked` = the planned meal that the link names, else it is about the next one with this dish. */
export function RecipeScreen({
  id,
  asked,
}: {
  id: string;
  asked: string | null;
}) {
  const { today } = useHousehold();
  const recipe = useQuery(recipeQuery(id));
  const planned = useQuery(mealsWithDishQuery(id, today));
  useRefetchOnChange("meals", MEAL_TABLES);
  useRefetchOnChange("kitchen", STOCK_TABLES);
  const meal = mealOfDish(planned.data ?? [], asked, today);
  // Until both are known the page would first show other amounts and another button. Without a signal it shows what it has.
  const isReady =
    recipe.data !== undefined &&
    (!planned.isPending || planned.fetchStatus === "paused");
  return (
    <Page wide>
      <BackBar href={asked || isTonight(meal, today) ? "/" : "/recipes"}>
        {recipe.data ? (
          <Link className="link" href={`/recipes/${id}/edit`}>
            Edit
          </Link>
        ) : null}
      </BackBar>
      {recipe.data === undefined && recipe.isError ? (
        <NotLoaded retry={() => recipe.refetch()} />
      ) : recipe.data === null ? (
        <p className="pl-axis">This recipe is gone.</p>
      ) : recipe.data && isReady ? (
        <Recipe recipe={recipe.data} meal={meal} />
      ) : null}
    </Page>
  );
}

const isTonight = (meal: PlannedMeal | null, today: string) =>
  meal?.date === today && meal.slot === "dinner";

function Recipe({
  recipe,
  meal,
}: {
  recipe: SavedRecipe;
  /** null = not planned: the amounts are for everybody at home. */
  meal: PlannedMeal | null;
}) {
  const { today, eaters, recipeUnits } = useHousehold();
  const [isPlanning, setPlanning] = useWhileShown(false);
  const needs = useNeedsOfDish(recipe.id, meal?.id ?? null);
  const people = meal ? meal.eaterIds.length : eaters.length;
  const lines = amountLines(
    recipe.components,
    new Map(
      meal
        ? meal.parts.flatMap(({ recipePartId, factor }) =>
            recipePartId ? [[recipePartId, factor] as const] : [],
          )
        : recipe.components.map(({ id }) => [id, people / recipe.servings]),
    ),
  );
  const remarks = new Map(
    needs?.map((need) => [need.productId, foodRemark(need)]),
  );
  return (
    <>
      <Beside
        head={
          <>
            <div className="pl-axis">
              <h1>{recipe.title}</h1>
              <p className="pt-1.5 text-soft">
                {forWhom(recipe.totalMinutes, people, meal, today)}
              </p>
            </div>
            {meal?.leftoverOf ? (
              <Row wrap={false}>{leftoversFrom(meal.leftoverOf, today)}</Row>
            ) : meal?.isEaten ? null : (
              <Summary needs={needs} isPlanned={meal !== null} />
            )}
          </>
        }
        first={
          <section className="section" aria-label="Ingredients">
            <IngredientList
              lines={lines}
              answerIn={recipe.id}
              remarks={remarks}
            />
            {meal ? (
              <SideList sides={sidesOf(meal, eaters)} remarks={remarks} />
            ) : null}
          </section>
        }
        second={
          <>
            {recipe.steps.length > 0 ? (
              <section className="section" aria-label="Steps">
                {recipe.steps.map((step, i) => {
                  const { text, isAsWritten } = stepToday(
                    step.text,
                    lines,
                    recipeUnits,
                  );
                  return (
                    <Row key={step.key} left={i + 1}>
                      {text}
                      {isAsWritten ? (
                        <span className="small block">
                          {writtenFor(recipe.servings)}
                        </span>
                      ) : null}
                    </Row>
                  );
                })}
              </section>
            ) : null}
            <WhatEachGets recipeId={recipe.id} meal={meal} />
            <Source recipe={recipe} />
            <RecipeNutrition recipeId={recipe.id} />
          </>
        }
        end={
          <End>
            {meal && isTonight(meal, today) ? (
              <Tonight mealId={meal.id} recipe={recipe} />
            ) : (
              <button
                type="button"
                className="main"
                onClick={() => setPlanning(true)}
              >
                Plan it
              </button>
            )}
          </End>
        }
      />
      <WhichDinnerSheet
        recipeId={recipe.id}
        open={isPlanning}
        onClose={() => setPlanning(false)}
      />
    </>
  );
}

/** "7 to buy, 5 at home". It keeps its place while that is not known, also where it needs two lines on a small phone. */
function Summary({
  needs,
  isPlanned,
}: {
  needs: Need[] | undefined;
  /** Only the food of planned meals comes onto the shopping list. */
  isPlanned: boolean;
}) {
  const text = needs && homeSummary(needs);
  const leadsToList = isPlanned && needs && toBuy(needs) > 0;
  return (
    <Row
      wrap={false}
      href={leadsToList ? "/shopping" : undefined}
      action={leadsToList ? "Shopping list" : undefined}
    >
      <span className="whitespace-normal">{text || "\u00a0"}</span>
    </Row>
  );
}

function Tonight({ mealId, recipe }: { mealId: string; recipe: SavedRecipe }) {
  const { cooking } = useCooking(cookingKey(mealId, recipe.id));
  if (recipe.steps.length === 0)
    return (
      <Link className="main" href={`/plates/${mealId}`}>
        Serve
      </Link>
    );
  return (
    <div className="pair">
      <Link className="link" href={`/plates/${mealId}`}>
        Serve
      </Link>
      <Link className="main" href={`/cook/${mealId}`}>
        {hasStarted(cooking) ? "Continue cooking" : "Start cooking"}
      </Link>
    </div>
  );
}

function Source({ recipe }: { recipe: SavedRecipe }) {
  if (recipe.sourceUrl)
    return (
      <div className="section pl-axis">
        <a
          className="link"
          href={recipe.sourceUrl}
          target="_blank"
          rel="noreferrer"
        >
          {recipe.sourceSite ?? new URL(recipe.sourceUrl).hostname}
        </a>
      </div>
    );
  if (recipe.sourceType === "ai")
    return (
      <p className="section pl-axis">
        <span className="small">Written by AI</span>
      </p>
    );
  return null;
}
