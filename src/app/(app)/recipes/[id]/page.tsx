import type { Metadata } from "next";
import { Suspense } from "react";
import { RecipeScreen } from "@/features/recipes/recipe-screen";

export const metadata: Metadata = { title: "Recipe" };

export default function RecipePage({
  params,
  searchParams,
}: PageProps<"/recipes/[id]">) {
  return (
    <Suspense>
      {Promise.all([params, searchParams]).then(([{ id }, { meal }]) => (
        <RecipeScreen id={id} asked={typeof meal === "string" ? meal : null} />
      ))}
    </Suspense>
  );
}
