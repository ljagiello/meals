"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  type AllCooking,
  type Cooking,
  NOT_STARTED,
  readAll,
  withCooking,
} from "./cooking";

const STORAGE_KEY = "cooking";
const listeners = new Set<() => void>();
/** Used when the browser refuses to store anything, such as in a full private window. */
let memory: string | null = null;

function read(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? memory;
  } catch {
    return memory;
  }
}

export const loadCooking = (): AllCooking => readAll(read());

export function saveCooking(all: AllCooking) {
  memory = JSON.stringify(all);
  try {
    localStorage.setItem(STORAGE_KEY, memory);
    memory = null;
  } catch {
    // Kept in memory: cooking goes on, only a reload would lose it.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener); // the same meal in another tab
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export const useAllCooking = (): AllCooking =>
  readAll(useSyncExternalStore(subscribe, read, () => null));

/** Step and timers of one meal. `change` always starts from what is stored, never from an old render. */
export function useCooking(key: string) {
  const cooking = useAllCooking()[key] ?? NOT_STARTED;
  const change = (next: (cooking: Cooking, now: number) => Cooking | null) => {
    const now = Date.now();
    const all = loadCooking();
    saveCooking(withCooking(all, key, next(all[key] ?? NOT_STARTED, now), now));
  };
  return { cooking, change };
}

/**
 * "Done": the meal is on the table, so its steps and timers are forgotten. Only once the page is really left, else the
 * first step would flash up on the way out. `true` on the way out, `false` if the signal was gone and the page stayed.
 */
export function useForgetOnLeave(key: string) {
  const isDone = useRef(false);
  useLayoutEffect(
    () => () => {
      if (!isDone.current) return;
      isDone.current = false;
      saveCooking(withCooking(loadCooking(), key, null, Date.now()));
    },
    [key],
  );
  return useCallback((isLeaving: boolean) => {
    isDone.current = isLeaving;
  }, []);
}

/** The time, four times a second while something runs. */
export function useNow(isRunning: boolean): number {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    if (!isRunning) return;
    const timer = setInterval(tick, 250);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [isRunning]);
  return now;
}
