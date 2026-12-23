"use client";

import { useEffect, useRef } from "react";
import { AddField } from "@/ui/field";
import { useToast } from "@/ui/toast";

function write(form: HTMLFormElement | null, text: string) {
  const input = form?.elements.namedItem("text");
  if (input instanceof HTMLInputElement && input.value !== text)
    input.value = text;
}

/** The field for adding something, with its text in the recipe form: Save and Done take in what nobody has sent yet. */
export function TypedField({
  label,
  placeholder = label,
  text = "",
  question,
  onText,
  onSubmit,
}: {
  label: string;
  placeholder?: string;
  text?: string;
  /** What has to be asked before this text can be taken. It stays in the field then. */
  question?: (text: string) => string | null;
  onText: (text: string) => void;
  onSubmit: (text: string) => void;
}) {
  const field = useRef<HTMLFormElement>(null);
  const toast = useToast();
  useEffect(() => write(field.current, text), [text]);
  return (
    <AddField
      ref={field}
      label={label}
      placeholder={placeholder}
      onText={onText}
      onSubmit={(typed) => {
        const asked = question?.(typed);
        if (!asked) return onSubmit(typed);
        // The shared field has emptied itself.
        onText(typed);
        write(field.current, typed);
        toast({ text: asked });
      }}
    />
  );
}
