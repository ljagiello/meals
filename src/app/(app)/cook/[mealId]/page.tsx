import type { Metadata } from "next";
import { Suspense } from "react";
import { CookScreen } from "@/features/cook/cook-screen";

export const metadata: Metadata = { title: "Cook" };

export default function CookPage({ params }: PageProps<"/cook/[mealId]">) {
  return (
    <Suspense>
      {params.then(({ mealId }) => (
        <CookScreen mealId={mealId} />
      ))}
    </Suspense>
  );
}
