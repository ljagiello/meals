"use client";

import { useEffect, useState } from "react";
import { type IsoDate, todayIn } from "./dates";

/**
 * Starts from the date the server rendered, so hydration always matches, then
 * follows the clock: on return to the tab, and while the page stays open.
 */
export function useToday(serverToday: IsoDate, timeZone: string): IsoDate {
  const [today, setToday] = useState(serverToday);
  useEffect(() => {
    const update = () => setToday(todayIn(timeZone));
    update();
    document.addEventListener("visibilitychange", update);
    const timer = setInterval(update, 60_000);
    return () => {
      document.removeEventListener("visibilitychange", update);
      clearInterval(timer);
    };
  }, [timeZone]);
  return today;
}
