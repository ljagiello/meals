"use client";

import Link from "next/link";
import { CheckRow, Choices } from "@/ui/row";
import { Sheet } from "@/ui/sheet";
import { LEVELS, levelAmount, levelOf, type StockRow } from "./stock";
import { useSetStock } from "./use-stock";

/** How much is left: Plenty, Half, Low, Gone. One tap answers and closes. */
export function LevelSheet({
  row,
  open,
  onClose,
  link = false,
}: {
  row: StockRow | null;
  open: boolean;
  onClose: () => void;
  /** With the way to the food's own page. */
  link?: boolean;
}) {
  const setStock = useSetStock();
  if (!row) return null;
  const { name } = row.food;
  return (
    <Sheet open={open} onClose={onClose} title={name}>
      <Choices label={name}>
        {LEVELS.map((level) => (
          <CheckRow
            key={level}
            role="radio"
            checked={levelOf(row) === level}
            onToggle={() => {
              setStock({
                row,
                amount: levelAmount(row, level),
                text: `${name}: ${level.toLowerCase()}`,
              });
              onClose();
            }}
          >
            {level}
          </CheckRow>
        ))}
      </Choices>
      {link ? (
        <div className="pl-axis">
          <Link
            className="link"
            href={`/home/${row.food.id}`}
            onClick={onClose}
          >
            About this food
          </Link>
        </div>
      ) : null}
    </Sheet>
  );
}
