import type { Metadata } from "next";
import { Suspense } from "react";
import { ImportScreen } from "@/features/imports/import-screen";

export const metadata: Metadata = { title: "Review" };

export default function ImportPage({ params }: PageProps<"/imports/[id]">) {
  return (
    <Suspense>
      {params.then(({ id }) => (
        <ImportScreen key={id} id={id} />
      ))}
    </Suspense>
  );
}
