"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { addDays } from "@/lib/dates";
import { useHousehold } from "@/lib/household";
import { useSettle } from "@/lib/live-query";
import { failureText } from "@/lib/outcome";
import { createClient } from "@/lib/supabase/client";
import { useToast } from "@/ui/toast";
import { recipeQuery, type SavedRecipe } from "./recipe-query";

/** What is rarely needed stands at the end of the Edit page: the dish rests, or leaves the list. Neither waits for Save. */
export function SetAside({ recipe }: { recipe: SavedRecipe }) {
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
