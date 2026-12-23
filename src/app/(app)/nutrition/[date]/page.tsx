import { Suspense } from "react";
import { NutritionDay } from "@/features/nutrition/day-page";
import { BackBar, Page } from "@/ui/page";

export default function NutritionDayPage({
  params,
  searchParams,
}: PageProps<"/nutrition/[date]">) {
  return (
    <Suspense
      fallback={
        <Page>
          <BackBar href="/nutrition" />
        </Page>
      }
    >
      <NutritionDay params={params} query={searchParams} />
    </Suspense>
  );
}
