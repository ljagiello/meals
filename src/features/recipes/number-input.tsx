"use client";

import { useState } from "react";
import { amountText, parseNumber } from "./amounts";

/** A number in the left column. It takes "1,5" and "1/2", and gives null while it is empty. */
export function NumberInput({
  label,
  value,
  unit = "",
  onChange,
}: {
  label: string;
  value: number | null;
  /** Stands behind the number while nobody is typing. */
  unit?: string;
  onChange: (value: number | null) => void;
}) {
  /** null = nobody is typing. */
  const [text, setText] = useState<string | null>(null);
  const shown = value === null ? "" : amountText(value, "piece");
  return (
    <input
      className="h-11 w-15 flex-none text-right text-accent tabular-nums placeholder:text-accent"
      inputMode="decimal"
      enterKeyHint="done"
      autoComplete="off"
      aria-label={label}
      placeholder="–"
      value={text ?? `${shown} ${shown ? unit : ""}`.trim()}
      onFocus={(event) => {
        setText(shown);
        const input = event.currentTarget;
        requestAnimationFrame(() => input.select());
      }}
      onBlur={() => setText(null)}
      onChange={(event) => {
        const next = event.currentTarget.value;
        setText(next);
        const number = parseNumber(next);
        onChange(Number.isFinite(number) && number > 0 ? number : null);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
    />
  );
}
