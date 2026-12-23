// Where the cook is, and the timers. Kept on this phone, per meal and dish, so a reload or another page loses nothing. Pure.
import { z } from "zod";

/** `endsAt` = running until then. Else it stands still at `leftMs`; 0 = finished. */
const Timer = z.object({
  name: z.string(),
  endsAt: z.number().nullable(),
  leftMs: z.number().min(0),
});
export type Timer = z.infer<typeof Timer>;

const Cooking = z.object({
  /** One more than the last step = the plates. */
  step: z.number().int().min(0),
  /** By the number of the step, from 0. */
  timers: z.record(z.string(), Timer),
  /** Last change, to forget old meals. */
  at: z.number(),
});
export type Cooking = z.infer<typeof Cooking>;
export const NOT_STARTED: Cooking = { step: 0, timers: {}, at: 0 };

const All = z.record(z.string(), Cooking);
export type AllCooking = z.infer<typeof All>;
const KEEP_MS = 24 * 60 * 60 * 1000;

/** The dish is part of the key: if the other phone changes dinner and changes it back, the timers are still there. */
export const cookingKey = (mealId: string, recipeId: string) =>
  `${mealId}/${recipeId}`;

export function readAll(stored: string | null): AllCooking {
  if (!stored) return {};
  try {
    return All.safeParse(JSON.parse(stored)).data ?? {};
  } catch {
    return {};
  }
}

/** Puts one meal back, or forgets it with null. Meals from yesterday go too. */
export function withCooking(
  all: AllCooking,
  key: string,
  value: Cooking | null,
  now: number,
): AllCooking {
  const kept = Object.entries(all).filter(
    ([other, { at }]) => other !== key && now - at < KEEP_MS,
  );
  return Object.fromEntries(
    value ? [...kept, [key, { ...value, at: now }]] : kept,
  );
}

export const hasStarted = (cooking: Cooking) =>
  cooking.step > 0 || Object.keys(cooking.timers).length > 0;

export const leftMs = (timer: Timer, now: number): number =>
  timer.endsAt === null
    ? timer.leftMs
    : // The clock on the screen can be a moment behind the tap that started it.
      Math.min(timer.leftMs, Math.max(0, timer.endsAt - now));

/** Start, pause, go on. A finished timer goes back to its full time and waits. */
export function tapTimer(
  cooking: Cooking,
  step: number,
  { name, minutes }: { name: string; minutes: number },
  now: number,
): Cooking {
  const timer = cooking.timers[step];
  const { [step]: _, ...others } = cooking.timers;
  if (timer && leftMs(timer, now) === 0) return { ...cooking, timers: others };
  const left = timer ? leftMs(timer, now) : minutes * 60_000;
  const isRunning = timer !== undefined && timer.endsAt !== null;
  return {
    ...cooking,
    timers: {
      ...cooking.timers,
      [step]: { name, leftMs: left, endsAt: isRunning ? null : now + left },
    },
  };
}

/** Opens another step. A finished timer was seen, so it does not follow. */
export function goTo(cooking: Cooking, step: number, now: number): Cooking {
  const timer = cooking.timers[cooking.step];
  const { [cooking.step]: _, ...others } = cooking.timers;
  const wasSeen = timer !== undefined && leftMs(timer, now) === 0;
  return { ...cooking, step, timers: wasSeen ? others : cooking.timers };
}

/** "Beef stew: done" the next morning helps nobody. */
const NEWS_MS = 30 * 60_000;

/**
 * Timers that have run out, and everything with those marked as finished, so that each rings once. `names` = those to ring for:
 * one that ended long ago, while the phone was locked, is only marked.
 */
export function ring(
  all: AllCooking,
  now: number,
): { names: string[]; all: AllCooking } {
  const names: string[] = [];
  const next = Object.fromEntries(
    Object.entries(all).map(([key, cooking]) => [
      key,
      {
        ...cooking,
        timers: Object.fromEntries(
          Object.entries(cooking.timers).map(([step, timer]) => {
            if (timer.endsAt === null || timer.endsAt > now)
              return [step, timer];
            if (now - timer.endsAt <= NEWS_MS) names.push(timer.name);
            return [step, { ...timer, endsAt: null, leftMs: 0 }];
          }),
        ),
      },
    ]),
  );
  return { names, all: next };
}

/** When the next timer runs out; null = none is running. */
export function nextEnd(all: AllCooking): number | null {
  const ends = Object.values(all).flatMap(({ timers }) =>
    Object.values(timers).flatMap(({ endsAt }) =>
      endsAt === null ? [] : [endsAt],
    ),
  );
  return ends.length > 0 ? Math.min(...ends) : null;
}

/** "7:12". Whole seconds that are still to go, so it says "Done" exactly when the time is over. */
export function clockText(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  if (seconds <= 0) return "Done";
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
