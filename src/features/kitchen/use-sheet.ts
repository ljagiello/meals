"use client";

import { useLayoutEffect, useState } from "react";

/**
 * What a sheet is about. The value stays while the sheet slides away, so it does not go blank.
 * Next keeps left pages alive in the background, so the sheet closes when the page is left.
 */
export function useSheet<T>() {
  const [about, setAbout] = useState<T | null>(null);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => () => setOpen(false), []);
  return {
    about,
    open,
    show: (value: T) => {
      setAbout(() => value);
      setOpen(true);
    },
    close: () => setOpen(false),
  };
}
