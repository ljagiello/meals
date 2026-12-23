import { Suspense } from "react";
import { Targets } from "@/features/nutrition/targets-page";
import { BackBar, Page } from "@/ui/page";

export default function TargetsPage() {
  return (
    <Suspense
      fallback={
        <Page>
          <BackBar href="/nutrition" />
          <h1 className="pt-2">What the planner uses</h1>
        </Page>
      }
    >
      <Targets />
    </Suspense>
  );
}
