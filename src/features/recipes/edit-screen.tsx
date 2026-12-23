"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { productJson, recipeJson } from "@/domain/rpc";
import { resizePlannedMeals } from "@/features/meals/resize-meals";
import { useHousehold } from "@/lib/household";
import { useSettle } from "@/lib/live-query";
import { failureText } from "@/lib/outcome";
import { createClient } from "@/lib/supabase/client";
import { End, Page } from "@/ui/page";
import { useToast } from "@/ui/toast";
import { setDraft, useDraft } from "./draft";
import { NotLoaded } from "./not-loaded";
import { RecipeEditor } from "./recipe-editor";
import {
  emptyRecipe,
  missingIn,
  type RecipeForm,
  toRecipe,
} from "./recipe-form";
import { recipeQuery } from "./recipe-query";

/** Change a saved recipe, or type in a new one: an id that is not saved yet opens an empty recipe. */
export function EditScreen({ id, title }: { id: string; title: string }) {
  const recipe = useQuery(recipeQuery(id));
  const [empty] = useState(() => emptyRecipe(id, title));
  const draft = useDraft(id);
  const saved = recipe.data;
  const form = draft ?? (saved === null ? empty : saved);
  const isNew = saved === null;
  const back = (isNew ? "/recipes" : `/recipes/${id}`) as Route;
  const router = useRouter();
  const toast = useToast();
  const save = useSave(id);
  const missing = form ? missingIn(form) : null;
  return (
    <Page>
      <div className="bar">
        <button
          type="button"
          className="link"
          onClick={() => {
            router.push(back);
            if (!draft) return;
            setDraft(id, null);
            toast({
              text: "Changes dropped",
              undo: () => {
                setDraft(id, draft);
                router.push(`/recipes/${id}/edit`);
              },
            });
          }}
        >
          Cancel
        </button>
      </div>
      {form ? (
        <>
          <RecipeEditor value={form} onChange={(next) => setDraft(id, next)} />
          <End>
            <button
              type="button"
              className="main"
              disabled={missing !== null || save.isPending}
              onClick={() => save.mutate(form)}
            >
              {missing ?? (save.isPending ? "Saving" : "Save")}
            </button>
          </End>
        </>
      ) : recipe.isError ? (
        <NotLoaded retry={() => recipe.refetch()} />
      ) : null}
    </Page>
  );
}

async function saveRecipe(form: RecipeForm) {
  const supabase = createClient();
  const { recipe, newFoods } = toRecipe(form);
  // The ids are made on the phone, so a second try after a lost answer saves nothing twice.
  for (const food of newFoods) {
    const { error } = await supabase.rpc("save_product", {
      p: productJson(food),
    });
    if (error) throw error;
  }
  const { error } = await supabase.rpc("save_recipe", {
    p: recipeJson(recipe),
  });
  if (error) throw error;
  // The recipe is saved. If this fails, the numbers of planned meals follow with the next change.
  await supabase.rpc("refresh_planned_nutrition", { p_recipe_ids: [form.id] });
}

/**
 * The plates and the amount to cook of planned meals follow the recipe. A write of its own: the recipe is saved, whatever happens here.
 */
function useResize(id: string) {
  const household = useHousehold();
  const toast = useToast();
  const { mutate, mutateAsync } = useMutation({
    mutationKey: ["meals"],
    scope: { id: "meals" },
    mutationFn: () =>
      resizePlannedMeals(createClient(), household, household.today, {
        recipeId: id,
      }),
    // Save waits for this. Without a signal it fails at once, instead of waiting for one, and the message has "Try again".
    retry: false,
    networkMode: "always",
    onError: () =>
      toast({
        text: "Planned meals keep the old plates.",
        action: { label: "Try again", run: () => mutate() },
      }),
    onSettled: useSettle("meals"),
  });
  return mutateAsync;
}

function useSave(id: string) {
  const client = useQueryClient();
  const router = useRouter();
  const toast = useToast();
  const resize = useResize(id);
  return useMutation({
    mutationKey: ["recipes"],
    scope: { id: "recipes" },
    mutationFn: saveRecipe,
    onSuccess: async () => {
      await resize().catch(() => {}); // it has said so itself
      // The recipe page must not show the old text for a moment.
      await client.refetchQueries(recipeQuery(id));
      setDraft(id, null);
      router.push(`/recipes/${id}`);
    },
    onError: (error) => toast({ text: failureText(error) }),
    onSettled: useSettle("recipes"),
  });
}
