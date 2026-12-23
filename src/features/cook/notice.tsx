import { NotLoaded } from "@/features/recipes/not-loaded";
import { BackBar, Page } from "@/ui/page";

/** A page that has nothing to cook: one line, or "Try again". */
export function Notice({
  children,
  retry,
}: {
  children?: string;
  retry?: () => void;
}) {
  return (
    <Page>
      <BackBar href="/" />
      {retry ? (
        <NotLoaded retry={retry} />
      ) : (
        <p className="pl-axis">{children}</p>
      )}
    </Page>
  );
}
