import type { Metadata } from "next";
import { RecipesScreen } from "@/features/recipes/recipes-screen";

export const metadata: Metadata = { title: "Recipes" };

export default function RecipesPage() {
  return <RecipesScreen />;
}
