"use client";

import { useState } from "react";

/** What a sheet is about. It stays while the sheet slides away, so that it does not go blank. */
export function useKept<Value>(value: Value | null): Value | null {
  const [kept, setKept] = useState(value);
  if (value !== null && value !== kept) setKept(value);
  return value ?? kept;
}
