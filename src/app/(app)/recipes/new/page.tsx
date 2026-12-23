import type { Metadata } from "next";
import { Suspense } from "react";
import { NewRecipeScreen } from "@/features/imports/new-recipe-screen";
import { samplesOn } from "@/features/imports/samples-on";

export const metadata: Metadata = { title: "New recipe" };

export default function NewRecipePage({
  searchParams,
}: PageProps<"/recipes/new">) {
  return (
    <Suspense>
      {searchParams.then(({ q }) => {
        const words = typeof q === "string" ? q.trim() : "";
        return <NewRecipeScreen key={words} q={words} samples={samplesOn()} />;
      })}
    </Suspense>
  );
}
