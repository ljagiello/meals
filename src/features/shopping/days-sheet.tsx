"use client";

import type { IsoDate } from "@/lib/dates";
import { CheckRow } from "@/ui/row";
import { Sheet } from "@/ui/sheet";
import type { PlannedDay } from "./send";
import { dayName } from "./what-for";

/** The days the list shops for. Any planned day can be left out. */
export function DaysSheet({
  open,
  onClose,
  days,
  chosen,
  onChange,
}: {
  open: boolean;
  onClose: () => void;
  days: PlannedDay[];
  chosen: IsoDate[];
  onChange: (dates: IsoDate[]) => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Which days?">
      {days.map(({ date, dish }) => {
        const isChosen = chosen.includes(date);
        return (
          <CheckRow
            key={date}
            left={dayName(date)}
            checked={isChosen}
            onToggle={() =>
              onChange(
                isChosen
                  ? chosen.filter((other) => other !== date)
                  : [...chosen, date].toSorted(),
              )
            }
          >
            {dish}
          </CheckRow>
        );
      })}
    </Sheet>
  );
}
