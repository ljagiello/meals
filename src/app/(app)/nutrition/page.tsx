import { Suspense } from "react";
import { Nutrition } from "@/features/nutrition/nutrition-page";
import { BackBar, Page } from "@/ui/page";

export default function NutritionPage({
  searchParams,
}: PageProps<"/nutrition">) {
  return (
    <Suspense
      fallback={
        <Page>
          <BackBar href="/" />
          <h1 className="pt-2">Nutrition</h1>
        </Page>
      }
    >
      <Nutrition query={searchParams} />
    </Suspense>
  );
}
