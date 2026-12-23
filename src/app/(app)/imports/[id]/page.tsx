import type { Metadata } from "next";
import { Suspense } from "react";
import { ImportScreen } from "@/features/imports/import-screen";
import { samplesOn } from "@/features/imports/samples-on";

export const metadata: Metadata = { title: "Review" };

export default function ImportPage({ params }: PageProps<"/imports/[id]">) {
  return (
    <Suspense>
      {params.then(({ id }) => (
        <ImportScreen key={id} id={id} samples={samplesOn()} />
      ))}
    </Suspense>
  );
}
