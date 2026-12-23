"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { cookingKey, hasStarted } from "@/features/cook/cooking";
import {
  MEAL_TABLES,
  type PlannedMeal,
  tonightQuery,
} from "@/features/cook/planned-meal";
import { useCooking } from "@/features/cook/use-cooking";
import { WhichDinnerSheet } from "@/features/meals/which-dinner-sheet";
import { RecipeNutrition } from "@/features/nutrition/nutrition-section";
import { addDays } from "@/lib/dates";
import { useHousehold } from "@/lib/household";
import { useRefetchOnChange, useSettle } from "@/lib/live-query";
import { failureText } from "@/lib/outcome";
import { createClient } from "@/lib/supabase/client";
import { BackBar, End, Page } from "@/ui/page";
import { Row } from "@/ui/row";
import { useToast } from "@/ui/toast";
import { amountLines, lineText, scaleStep } from "./amounts";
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
        {lines.map((line, i) => {
          const { amount, name } = lineText(line);
          return (
            <Row
              // biome-ignore lint/suspicious/noArrayIndexKey: the same food can stand in the list twice
              key={i}
              wrap
              left={<Amount>{amount}</Amount>}
              note={
                lines.some(
                  (other) => other !== line && other.name === line.name,
                )
                  ? line.part
                  : undefined
              }
            >
              {name}
            </Row>
          );
        })}
      </section>
      {recipe.steps.length > 0 ? (
        <section className="section" aria-label="Steps">
          {recipe.steps.map((step, i) => (
            <Row key={step.key} wrap left={i + 1}>
              {scaleStep(step.text, lines)}
            </Row>
          ))}
        </section>
      ) : null}
      <Source recipe={recipe} />
      <RecipeNutrition recipeId={recipe.id} />
      <Quiet recipe={recipe} />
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

/** A long amount such as "2½ slices" grows to the left, never into the name. */
export function Amount({ children }: { children: string }) {
  return <span className="flex justify-end">{children}</span>;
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

/** What is rarely needed stands last. */
function Quiet({ recipe }: { recipe: SavedRecipe }) {
  const { today, eaters, userId } = useHousehold();
  const client = useQueryClient();
  const router = useRouter();
  const toast = useToast();
  const me = eaters.find((eater) => eater.userId === userId) ?? eaters[0];
  const shared = {
    mutationKey: ["recipes"],
    scope: { id: "recipes" },
    onError: (error: Error) => toast({ text: failureText(error) }),
    onSettled: useSettle("recipes"),
  };
  const setArchived = useMutation({
    ...shared,
    mutationFn: async (archived: boolean) => {
      const { error } = await createClient()
        .from("recipes")
        .update({ archived_at: archived ? new Date().toISOString() : null })
        .eq("id", recipe.id);
      if (error) throw error;
    },
    onSuccess: (_, archived) => {
      client.setQueryData(recipeQuery(recipe.id).queryKey, (old) =>
        old ? { ...old, archivedAt: archived ? "now" : null } : old,
      );
    },
  });
  const rest = useMutation({
    ...shared,
    mutationFn: async (change: { id: string; undo?: boolean }) => {
      const reactions = createClient().from("reactions");
      const { error } = change.undo
        ? await reactions.delete().eq("id", change.id)
        : await reactions.upsert({
            id: change.id,
            eater_id: me?.id ?? "",
            recipe_id: recipe.id,
            reaction: "dislike",
            from_date: today,
            until_date: addDays(today, 30),
          });
      if (error) throw error;
    },
  });
  return (
    <div className="section flex flex-col items-start pl-axis">
      <button
        type="button"
        className="link"
        onClick={() => {
          const id = crypto.randomUUID();
          rest.mutate(
            { id },
            {
              onSuccess: () =>
                toast({
                  text: "Not suggested for 30 days",
                  undo: () => rest.mutate({ id, undo: true }),
                }),
            },
          );
        }}
      >
        Not for a while
      </button>
      {recipe.archivedAt ? (
        <button
          type="button"
          className="link"
          onClick={() => setArchived.mutate(false)}
        >
          Put back into Recipes
        </button>
      ) : (
        <button
          type="button"
          className="link"
          onClick={() =>
            setArchived.mutate(true, {
              onSuccess: () => {
                router.push("/recipes" as Route);
                toast({
                  text: `${recipe.shortTitle ?? recipe.title} removed`,
                  undo: () => setArchived.mutate(false),
                });
              },
            })
          }
        >
          Remove from Recipes
        </button>
      )}
    </div>
  );
}
