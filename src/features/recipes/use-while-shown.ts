"use client";

import { useLayoutEffect, useState } from "react";

/** State of a sheet. Next keeps a page alive after leaving it, so without this a sheet would still be open on the way back. */
export function useWhileShown<Value>(closed: Value) {
  const [value, setValue] = useState(closed);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the page is left
  useLayoutEffect(() => () => setValue(closed), []);
  return [value, setValue] as const;
}
