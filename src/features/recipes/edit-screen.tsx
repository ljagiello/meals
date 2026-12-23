"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { recipeJson } from "@/domain/rpc";
import { resizePlannedMeals } from "@/features/meals/resize-meals";
import { useHousehold } from "@/lib/household";
import { useSettle } from "@/lib/live-query";
import { failureText } from "@/lib/outcome";
import { createClient } from "@/lib/supabase/client";
import { End, Page } from "@/ui/page";
import { useToast } from "@/ui/toast";
import { asideOf, type Draft, isOutdated, setDraft, useDraft } from "./draft";
import { NotLoaded } from "./not-loaded";
import { RecipeEditor } from "./recipe-editor";
import {
  emptyRecipe,
  forEditing,
  missingIn,
  takeTyped,
  toRecipe,
} from "./recipe-form";
import { foodsQuery, recipeQuery } from "./recipe-query";
import { SetAside } from "./set-aside";

/** Change a saved recipe, or type in a new one: an id that is not saved yet opens an empty recipe. */
export function EditScreen({
  id,
  title,
  asked,
}: {
  id: string;
  title: string;
  /** The ingredient whose "How many?" was tapped on the recipe page. */
  asked?: string;
}) {
  const recipe = useQuery(recipeQuery(id));
  const { data: foods = [] } = useQuery(foodsQuery);
  const [empty] = useState(() => emptyRecipe(id, title));
  const draft = useDraft(id);
  const aside = useDraft(asideOf(id));
  const saved = recipe.data;
  const form = draft ?? (saved ? forEditing(saved) : saved === null && empty);
  const missing = form ? missingIn(form) : null;
  const isOld = isOutdated(draft, saved);
  const isNew = saved === null;
  const back = (isNew ? "/recipes" : `/recipes/${id}`) as Route;
  const router = useRouter();
  const toast = useToast();
  const save = useSave(id);
  /** Changes belong to the version that was on the screen at the first of them, however long they wait. */
  const edited = (next: Draft): Edited => ({
    ...next,
    edit: draft?.edit ?? {
      seenVersion: saved?.version ?? null,
      version: crypto.randomUUID(),
    },
  });
  const show = (next: Draft | null, other: Draft | null) => {
    setDraft(id, next);
    setDraft(asideOf(id), other);
  };
  return (
    <Page>
      <div className="bar">
        <button
          type="button"
          className="link"
          onClick={() => {
            router.push(back);
            if (!draft && !aside) return;
            show(null, null);
            toast({
              text: "Changes dropped",
              undo: () => {
                show(draft, aside);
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
          <RecipeEditor
            value={form}
            asked={asked}
            onChange={(next) => setDraft(id, edited(next))}
          />
          {saved ? <SetAside recipe={saved} /> : null}
          {isOld ? (
            <End>
              <p className="pb-3 text-center" role="alert">
                This recipe was changed on the other phone.
              </p>
              <button
                type="button"
                className="main"
                // What was typed there before comes back, unless it is old by now too.
                onClick={() =>
                  show(isOutdated(aside, saved) ? null : aside, draft)
                }
              >
                Open the new version
              </button>
            </End>
          ) : (
            <End>
              <button
                type="button"
                className="main"
                disabled={
                  save.isPending ||
                  (missing !== null && missing !== "Which food?")
                }
                onClick={() => {
                  if (missing) return toast({ text: missing });
                  const next = edited(takeTyped(form, foods));
                  setDraft(id, next); // a second try is the same save
                  save.mutate(next);
                }}
              >
                {save.isPending ? "Saving" : "Save"}
              </button>
              {aside ? (
                <button
                  type="button"
                  className="link"
                  onClick={() => show(aside, draft)}
                >
                  Your version
                </button>
              ) : null}
            </End>
          )}
        </>
      ) : recipe.isError ? (
        <NotLoaded retry={() => recipe.refetch()} />
      ) : null}
    </Page>
  );
}

type Edited = Draft & Required<Pick<Draft, "edit">>;

async function saveRecipe(form: Edited) {
  const supabase = createClient();
  const { recipe, newFoods } = toRecipe(form);
  // New foods are saved with the recipe or not at all. The ids are made on the phone, so a second try after a lost answer saves nothing twice.
  const input = { ...recipe, ...form.edit, newFoods };
  const { error } = await supabase.rpc("save_recipe", { p: recipeJson(input) });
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
  const { queryKey } = recipeQuery(id);
  return useMutation({
    mutationKey: ["recipes"],
    scope: { id: "recipes" },
    mutationFn: saveRecipe,
    onSuccess: async (_, { edit, ...form }) => {
      await resize().catch(() => {}); // it has said so itself
      // The recipe page shows it at once, and the next change starts from this version, also if the signal is gone now.
      client.setQueryData(queryKey, (old) => ({
        ...form,
        version: edit.version,
        archivedAt: old?.archivedAt ?? null,
      }));
      setDraft(id, null);
      setDraft(asideOf(id), null);
      router.push(`/recipes/${id}`);
    },
    onError: async (error, form) => {
      if ("code" in error && error.code === "P0010") {
        // With the other's version the page says so itself, above the button that opens it.
        await client.refetchQueries(recipeQuery(id));
        if (isOutdated(form, client.getQueryData(queryKey))) return;
      }
      toast({ text: failureText(error) });
    },
    onSettled: useSettle("recipes"),
  });
}
