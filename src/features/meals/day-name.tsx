import type { ReactNode } from "react";
import type { Slot } from "@/domain/drafts";

/** The day above its meals, in the column that says when. */
export const DayName = ({
  children,
  isInTable = false,
}: {
  children: ReactNode;
  /** On a laptop the days of the first page stand side by side: there the day begins where its dishes begin. */
  isInTable?: boolean;
}) => (
  <b
    className={`flex w-(--left) justify-end whitespace-nowrap ${isInTable ? "wide:w-auto wide:justify-start" : ""}`}
  >
    {children}
  </b>
);

/** "Breakfast" beside the dish. Small, because the column is no wider, and still one pixel longer: the margin lets it grow to the left. */
export const SlotName = ({ slot }: { slot: Slot }) => (
  <span className="small -ml-1 capitalize">{slot}</span>
);
