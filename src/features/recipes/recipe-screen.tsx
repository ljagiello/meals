"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { cookingKey, hasStarted } from "@/features/cook/cooking";
import {
  MEAL_TABLES,
  type PlannedMeal,
  tonightQuery,
} from "@/features/cook/planned-meal";
import { useCooking } from "@/features/cook/use-cooking";
import { WhichDinnerSheet } from "@/features/meals/which-dinner-sheet";
import { RecipeNutrition } from "@/features/nutrition/nutrition-section";
import { useHousehold } from "@/lib/household";
import { useRefetchOnChange } from "@/lib/live-query";
import { BackBar, End, Page } from "@/ui/page";
import { Row } from "@/ui/row";
import { amountLines, stepToday, writtenFor } from "./amounts";
import { IngredientList } from "./ingredient-list";
import { NotLoaded } from "./not-loaded";
import { recipeQuery, type SavedRecipe } from "./recipe-query";
import { useWhileShown } from "./use-while-shown";

export function RecipeScreen({ id }: { id: string }) {
  const { today } = useHousehold();
  const recipe = useQuery(recipeQuery(id));
  const dinner = useQuery(tonightQuery(today));
  useRefetchOnChange("meals", MEAL_TABLES);
  const tonight = dinner.data?.recipeId === id ? dinner.data : null;
  // Until both are known the page would first show other amounts and another button.
  const isReady =
    recipe.data !== undefined && (dinner.data !== undefined || dinner.isError);
  return (
    <Page>
      <BackBar href={tonight ? "/" : "/recipes"}>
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
        <Recipe recipe={recipe.data} tonight={tonight} />
      ) : null}
    </Page>
  );
}

function Recipe({
  recipe,
  tonight,
}: {
  recipe: SavedRecipe;
  tonight: PlannedMeal | null;
}) {
  const [isPlanning, setPlanning] = useWhileShown(false);
  const lines = amountLines(
    recipe.components,
    tonight &&
      new Map(
        tonight.parts.flatMap(({ recipePartId, factor }) =>
          recipePartId ? [[recipePartId, factor] as const] : [],
        ),
      ),
  );
  const people = tonight ? tonight.eaterIds.length : recipe.servings;
  const minutes = recipe.totalMinutes;
  return (
    <>
      <div className="pl-axis">
        <h1>{recipe.title}</h1>
        <p className="pt-1.5 text-soft">
          {minutes ? `${minutes} minutes, for ${people}` : `For ${people}`}
        </p>
      </div>
      <section className="section" aria-label="Ingredients">
        <IngredientList lines={lines} answerIn={recipe.id} />
      </section>
      {recipe.steps.length > 0 ? (
        <section className="section" aria-label="Steps">
          {recipe.steps.map((step, i) => {
            const { text, isAsWritten } = stepToday(step.text, lines);
            return (
              <Row key={step.key} wrap left={i + 1}>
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
      <Source recipe={recipe} />
      <RecipeNutrition recipeId={recipe.id} />
      <End>
        {tonight ? (
          <Tonight mealId={tonight.id} recipe={recipe} />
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
      <WhichDinnerSheet
        recipeId={recipe.id}
        open={isPlanning}
        onClose={() => setPlanning(false)}
      />
    </>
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
