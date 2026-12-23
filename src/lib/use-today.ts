"use client";

import { useEffect, useState } from "react";
import { hourIn, type IsoDate, todayIn } from "./dates";

/** Calls `update` now, on return to the tab, and every minute while the page stays open. */
function followClock(update: () => void) {
  update();
  document.addEventListener("visibilitychange", update);
  const timer = setInterval(update, 60_000);
  return () => {
    document.removeEventListener("visibilitychange", update);
    clearInterval(timer);
  };
}

/** Starts from the date the server rendered, so hydration always matches, then follows the clock. */
export function useToday(serverToday: IsoDate, timeZone: string): IsoDate {
  const [today, setToday] = useState(serverToday);
  useEffect(() => followClock(() => setToday(todayIn(timeZone))), [timeZone]);
  return today;
}

/** The hour at the household's home. null until the page runs on the phone: the server cannot know it. */
export function useHour(timeZone: string): number | null {
  const [hour, setHour] = useState<number | null>(null);
  useEffect(() => followClock(() => setHour(hourIn(timeZone))), [timeZone]);
  return hour;
}
