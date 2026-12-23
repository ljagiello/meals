import type { Metadata } from "next";
import { Suspense } from "react";
import { PlatesScreen } from "@/features/cook/plates-screen";

export const metadata: Metadata = { title: "Plates" };

export default function PlatesPage({ params }: PageProps<"/plates/[mealId]">) {
  return (
    <Suspense>
      {params.then(({ mealId }) => (
        <PlatesScreen mealId={mealId} />
      ))}
    </Suspense>
  );
}
