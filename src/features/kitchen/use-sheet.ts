"use client";

import { useLayoutEffect, useState } from "react";

/** The last value from before `isHeld`: no row moves behind an open sheet. */
export function useHeld<T>(value: T, isHeld: boolean): T {
  const [held, setHeld] = useState(value);
  if (!isHeld && held !== value) setHeld(value);
  return isHeld ? held : value;
}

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
