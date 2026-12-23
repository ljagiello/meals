import { BackBar, Page } from "@/ui/page";

/** An address that does not exist. */
export default function NotFound() {
  return (
    <Page>
      <BackBar href="/" />
      <p className="pl-axis">This page does not exist.</p>
    </Page>
  );
}
