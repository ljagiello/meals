import type { Metadata } from "next";
import { Suspense } from "react";
import { RecipeScreen } from "@/features/recipes/recipe-screen";

export const metadata: Metadata = { title: "Recipe" };

export default function RecipePage({ params }: PageProps<"/recipes/[id]">) {
  return (
    <Suspense>
      {params.then(({ id }) => (
        <RecipeScreen id={id} />
      ))}
    </Suspense>
  );
}
