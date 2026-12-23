"use client";

import { useState } from "react";
import { amountText, parseNumber } from "@/domain/step-text";

/**
 * A number in the left column. It takes "1,5" and "1/2"; 0 means none (null). A tap empties the field and shows the old number
 * as its placeholder, so that a new number never lands behind the old one. Leaving it empty changes nothing.
 */
export function NumberInput({
  label,
  value,
  isAsked = false,
  hasCursor = false,
  onChange,
}: {
  label: string;
  value: number | null;
  /** The sheet asks for this number: the field stands on a line, so that an empty one can be seen. */
  isAsked?: boolean;
  /** Typing can start at once. */
  hasCursor?: boolean;
  onChange: (value: number | null) => void;
}) {
  /** null = nobody is typing. */
  const [typing, setTyping] = useState<{
    text: string;
    before: number | null;
  } | null>(null);
  const textOf = (number: number | null) =>
    number === null ? "" : amountText(number, "piece");
  const field = (
    <input
      className="peer h-11 w-15 flex-none text-right text-accent tabular-nums"
      // biome-ignore lint/a11y/noAutofocus: a tap on "How much?" opened the sheet to type this number
      autoFocus={hasCursor}
      inputMode="decimal"
      enterKeyHint="done"
      autoComplete="off"
      aria-label={label}
      placeholder={textOf(typing?.before ?? null) || (isAsked ? "" : "–")}
      value={typing?.text ?? textOf(value)}
      onFocus={() => setTyping({ text: "", before: value })}
      onBlur={() => setTyping(null)}
      onChange={(event) => {
        const text = event.currentTarget.value;
        const before = typing ? typing.before : value;
        setTyping({ text, before });
        const number = parseNumber(text);
        if (!text.trim()) onChange(before);
        else onChange(Number.isFinite(number) && number > 0 ? number : null);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
    />
  );
  if (!isAsked) return field;
  return (
    <span className="relative flex-none">
      {field}
      <span className="pointer-events-none absolute inset-x-0 bottom-2 border-accent border-b peer-focus:hidden" />
    </span>
  );
}
