"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Route } from "next";
import {
  type RecipeUnits,
  readWeight,
  weightText,
} from "@/domain/recipe-units";
import { EatSheet } from "@/features/meals/eat-sheet";
import { weighing } from "@/features/meals/use-meals";
import { useWhileShown } from "@/features/recipes/use-while-shown";
import { useHousehold } from "@/lib/household";
import { useRefetchOnChange, useSettle } from "@/lib/live-query";
import { failureText, NotWritten } from "@/lib/outcome";
import { createClient } from "@/lib/supabase/client";
import { End, Page } from "@/ui/page";
import { useToast } from "@/ui/toast";
import { cookingKey } from "./cooking";
import { LeaveLink } from "./leave-link";
import { Notice } from "./notice";
import { MEAL_TABLES, mealQuery, type PlannedMeal } from "./planned-meal";
import { type PlatePart, plateRows, weighed } from "./plates";
import { useForgetOnLeave } from "./use-cooking";

export function PlatesScreen({ mealId }: { mealId: string }) {
  const { data: meal, isError, refetch } = useQuery(mealQuery(mealId));
  useRefetchOnChange("meals", MEAL_TABLES);
  if (meal === undefined)
    return isError ? <Notice retry={() => refetch()} /> : <Page>{null}</Page>;
  if (meal === null) return <Notice>This meal is no longer planned.</Notice>;
  if (meal.isCanceled) return <Notice>This meal was canceled.</Notice>;
  return (
    <Plates
      meal={meal}
      back={meal.recipeId ? (`/recipes/${meal.recipeId}` as Route) : "/"}
    />
  );
}

/** Foods down, people across. The last step of cooking, and a page of its own behind "Serve". */
export function Plates({
  meal,
  back,
}: {
  meal: PlannedMeal;
  back: Route | (() => void);
}) {
  const forget = useForgetOnLeave(cookingKey(meal.id, meal.recipeId ?? ""));
  const { eaters, recipeUnits } = useHousehold();
  const [isCorrecting, setCorrecting] = useWhileShown(false);
  const people = eaters.filter(({ id }) => meal.eaterIds.includes(id));
  const rows = plateRows(
    meal.parts,
    meal.sides,
    people.map(({ id }) => id),
    recipeUnits,
  );
  return (
    <Page>
      <div className="bar">
        {typeof back === "function" ? (
          <button type="button" className="link" onClick={back}>
            Back
          </button>
        ) : (
          <LeaveLink href={back}>Back</LeaveLink>
        )}
      </div>
      <h1 className="pt-2 pb-2.5">On the plates</h1>
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <td />
            {people.map(({ id, name }) => (
              <th
                key={id}
                scope="col"
                className="h-12 whitespace-nowrap pl-3 text-right font-bold"
              >
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <th scope="row" className="h-12 text-left font-normal">
                {row.name}
              </th>
              {row.cells.map((cell, i) => (
                <td
                  key={people[i]?.id}
                  className="whitespace-nowrap pl-3 text-right tabular-nums"
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {meal.parts.length > 0 ? <WeighedIt meal={meal} /> : null}
      <End>
        <LeaveLink className="main" href="/" onLeaving={forget}>
          Done
        </LeaveLink>
        <button
          type="button"
          className="link"
          onClick={() => setCorrecting(true)}
        >
          Something was different
        </button>
      </End>
      <EatSheet
        mealId={isCorrecting ? meal.id : null}
        onClose={() => setCorrecting(false)}
      />
    </Page>
  );
}

const IN_WORDS: Record<RecipeUnits, string> = {
  metric: "in grams",
  us: "in ounces",
};

/** Rarely used: the weight of one cooked part. Everybody's share follows. It stands like the table above it, foods at the left edge. */
function WeighedIt({ meal }: { meal: PlannedMeal }) {
  const { recipeUnits } = useHousehold();
  const weigh = useWeigh(meal.id);
  const potText = ({ cookedG }: PlatePart) => weightText(cookedG, recipeUnits);
  return (
    <details className="section">
      <summary className="link cursor-pointer list-none">Weighed it?</summary>
      {meal.parts.map((part) => (
        <form
          key={part.id}
          onSubmit={(event) => {
            event.preventDefault();
            const input = event.currentTarget.elements.namedItem("grams");
            if (input instanceof HTMLInputElement) input.blur();
          }}
        >
          <label className="row">
            <span className="what">{part.name}</span>
            <input
              key={part.cookedG}
              name="grams"
              className="h-11 w-20 flex-none text-right text-accent tabular-nums"
              inputMode="numeric"
              enterKeyHint="done"
              autoComplete="off"
              aria-label={`${part.name}, cooked, ${IN_WORDS[recipeUnits]}`}
              defaultValue={potText(part)}
              // Empty, so that a new weight never lands behind the old one.
              placeholder={potText(part)}
              onFocus={(event) => {
                event.currentTarget.value = "";
              }}
              onBlur={(event) => {
                const input = event.currentTarget;
                const grams = readWeight(input.value, recipeUnits);
                // What the field says already is no new weight, also where an ounce hides a few grams.
                if (
                  grams &&
                  grams <= 50_000 &&
                  weightText(grams, recipeUnits) !== potText(part)
                )
                  weigh(part, grams);
                else input.value = potText(part);
              }}
            />
          </label>
        </form>
      ))}
    </details>
  );
}

type Weighing = {
  /** As it was before it was weighed. */
  part: PlatePart;
  /** The new weight; with isUndo the one that is taken back. */
  grams: number;
  /** Take a weight back: the recipe forgets it too. */
  isUndo?: boolean;
};

async function saveWeight({ part, grams, isUndo }: Weighing) {
  const supabase = createClient();
  const { error } = isUndo
    ? await supabase.rpc("undo_weight", {
        p_planned_component_id: part.id,
        p_was: {
          cooked_g: part.cookedG,
          is_weighed: part.isWeighed,
          remembered_g: part.rememberedG,
          set_g: grams,
        },
      })
    : await supabase.rpc("weigh_component", {
        p_planned_component_id: part.id,
        p_cooked_g: grams,
        p_seen_g: part.cookedG,
      });
  // The pot has another weight by now. It stays, and the page shows it.
  if (error?.code === "P0010") throw new NotWritten("changed_by_someone_else");
  if (error) throw error;
  return Date.now();
}

function useWeigh(mealId: string) {
  const client = useQueryClient();
  const toast = useToast();
  const { recipeUnits } = useHousehold();
  const { queryKey } = mealQuery(mealId);
  const { mutate } = useMutation({
    mutationKey: weighing(mealId),
    scope: { id: "meals" },
    mutationFn: saveWeight,
    onMutate: async ({ part, grams, isUndo }) => {
      await client.cancelQueries({ queryKey });
      const before = client.getQueryData(queryKey);
      client.setQueryData(
        queryKey,
        (meal) =>
          meal && {
            ...meal,
            parts: meal.parts.map((one) =>
              one.id !== part.id ? one : isUndo ? part : weighed(one, grams),
            ),
          },
      );
      return before;
    },
    onSuccess: (_, { part, grams, isUndo }) => {
      if (isUndo) return;
      toast({
        text: `${part.name}: ${weightText(grams, recipeUnits)}`,
        undo: () => mutate({ part, grams, isUndo: true }),
      });
    },
    onError: (error, _, before) => {
      client.setQueryData(queryKey, before);
      toast({ text: failureText(error) });
    },
    onSettled: useSettle("meals"),
  });
  return (part: PlatePart, grams: number) => mutate({ part, grams });
}
