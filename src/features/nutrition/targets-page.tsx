import { BackBar, Page } from "@/ui/page";
import { KeepFresh } from "./keep-fresh";
import { loadTargets } from "./load-nutrition";
import { TargetsForm } from "./targets-form";

/** "What the planner uses": the only place with everybody's numbers. */
export async function Targets() {
  const { people, today } = await loadTargets();
  return (
    <Page>
      <KeepFresh />
      <BackBar href="/nutrition" />
      <h1 className="pt-2">What the planner uses</h1>
      <TargetsForm people={people} today={today} />
    </Page>
  );
}
