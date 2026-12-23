"use client";

import { SLOTS } from "@/domain/drafts";
import { CheckName, CheckRow, Choices } from "@/ui/row";
import { Sheet } from "@/ui/sheet";
import {
  isAway,
  longDay,
  SIZES,
  SLOT_NAME,
  shortDay,
  toggled,
  type Usual,
  WEEKDAYS,
} from "./usual";

const COLUMNS = "grid grid-cols-[var(--left)_repeat(3,1fr)] gap-x-[14px]";

/** The week of one person. */
export const UsualSheet = ({
  open,
  name,
  onClose,
  ...week
}: {
  open: boolean;
  name: string;
  usual: Usual;
  onChange: (next: Usual) => void;
  onClose: () => void;
}) => (
  <Sheet open={open} onClose={onClose} title={`${name} is usually out`}>
    <UsualWeek {...week} />
  </Sheet>
);

/** A week of meals: a check means "usually out". */
export function UsualWeek({
  usual,
  onChange,
}: {
  usual: Usual;
  onChange: (next: Usual) => void;
}) {
  return (
    <>
      <div className={COLUMNS} aria-hidden="true">
        <span />
        {SLOTS.map((slot) => (
          <span key={slot} className="small">
            {SLOT_NAME[slot]}
          </span>
        ))}
      </div>
      {WEEKDAYS.map((weekday) => (
        <div key={weekday} className={`${COLUMNS} items-center`}>
          <span className="text-right text-soft">{shortDay(weekday)}</span>
          {SLOTS.map((slot) => (
            <CheckName
              key={slot}
              checked={isAway(usual, { weekday, slot })}
              onToggle={() => onChange(toggled(usual, { weekday, slot }))}
            >
              <span className="sr-only">
                {longDay(weekday)} {slot}
              </span>
            </CheckName>
          ))}
        </div>
      ))}
      {usual.away.length > 0 ? (
        <div className="section">
          <h2 className="pl-axis">How big is the meal?</h2>
          <Choices label="How big is the meal?">
            {SIZES.map((size) => (
              <CheckRow
                key={size}
                role="radio"
                checked={usual.size === size}
                onToggle={() => onChange({ ...usual, size })}
              >
                <span className="capitalize">{size}</span>
              </CheckRow>
            ))}
          </Choices>
        </div>
      ) : null}
    </>
  );
}
