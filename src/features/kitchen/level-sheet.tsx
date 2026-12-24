"use client";

import Link from "next/link";
import type { StockAmount } from "@/domain/drafts";
import { AddField } from "@/ui/field";
import { CheckRow, Choices } from "@/ui/row";
import { Sheet } from "@/ui/sheet";
import { useToast } from "@/ui/toast";
import { amountText, choicesFor, nameText, readAmount } from "./amounts";
import { afterSet, type StockRow } from "./stock";
import { useSetStock } from "./use-stock";

/** How much there is: at most five amounts of this food, and a field for any other. One answer closes it. */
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
  const toast = useToast();
  if (!row) return null;
  const { name } = row.food;
  const { choices, checked } = choicesFor(row);
  const say = (amount: StockAmount, text: string) => {
    setStock({ row, amount, text });
    onClose();
  };
  return (
    <Sheet open={open} onClose={onClose} title={name}>
      <Choices label={name}>
        {choices.map(({ text, amount }) => (
          <CheckRow
            key={text}
            role="radio"
            checked={text === checked}
            onToggle={() =>
              say(
                amount,
                `${name}: ${text.replace(/^[AG](?=[a-z])/, (c) => c.toLowerCase())}`,
              )
            }
          >
            {text}
          </CheckRow>
        ))}
      </Choices>
      <AddField
        label="Another amount"
        placeholder="Another amount"
        onSubmit={(typed) => {
          const amount = readAmount(typed, row);
          if (!amount)
            return toast({ text: `Type it like "${choices[0]?.text}".` });
          const now = {
            ...row,
            state: afterSet(row, amount, ""),
            isLow: false,
          };
          say(amount, `${nameText(now)}: ${amountText(now) || "gone"}`);
        }}
      />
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
