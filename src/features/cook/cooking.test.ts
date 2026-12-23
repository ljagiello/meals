import { expect, test } from "vitest";
import {
  type Cooking,
  clockText,
  cookingKey,
  goTo,
  leftMs,
  NOT_STARTED,
  nextEnd,
  readAll,
  ring,
  tapTimer,
  withCooking,
} from "./cooking";

const T0 = 1_800_000_000_000;
const MIN = 60_000;
const rice = { name: "Cook the rice", minutes: 12 };
const timerOf = (cooking: Cooking, step = 0) => {
  const timer = cooking.timers[step];
  if (!timer) throw new Error("no timer");
  return timer;
};

test("start, pause, go on, finish, back to the full time", () => {
  let c = tapTimer(NOT_STARTED, 0, rice, T0);
  expect(leftMs(timerOf(c), T0 + 5 * MIN)).toBe(7 * MIN);
  c = tapTimer(c, 0, rice, T0 + 5 * MIN); // pause
  expect(leftMs(timerOf(c), T0 + 60 * MIN)).toBe(7 * MIN);
  c = tapTimer(c, 0, rice, T0 + 60 * MIN); // go on
  expect(leftMs(timerOf(c), T0 + 62 * MIN)).toBe(5 * MIN);
  expect(leftMs(timerOf(c), T0 + 99 * MIN)).toBe(0);
  c = tapTimer(c, 0, rice, T0 + 99 * MIN);
  expect(c.timers).toEqual({});
});

test("a screen clock that is behind never shows more than the full time", () => {
  const c = tapTimer(NOT_STARTED, 0, rice, T0);
  expect(leftMs(timerOf(c), T0 - 30_000)).toBe(12 * MIN);
});

test("timers of other steps go on; a finished one disappears once its step is left", () => {
  let c = tapTimer(NOT_STARTED, 0, rice, T0);
  c = goTo(c, 1, T0 + MIN);
  c = tapTimer(c, 1, { name: "Fry", minutes: 5 }, T0 + MIN);
  c = goTo(c, 2, T0 + 2 * MIN);
  expect(Object.keys(c.timers)).toEqual(["0", "1"]);
  c = goTo(c, 1, T0 + 10 * MIN); // the frying is over: seen now
  c = goTo(c, 2, T0 + 10 * MIN);
  expect(Object.keys(c.timers)).toEqual(["0"]);
  expect(c.step).toBe(2);
});

test("each timer rings once", () => {
  const c = tapTimer(NOT_STARTED, 0, rice, T0);
  const all = { a: tapTimer(c, 1, { name: "Fry", minutes: 5 }, T0) };
  expect(nextEnd(all)).toBe(T0 + 5 * MIN);
  expect(ring(all, T0 + 4 * MIN).names).toEqual([]);
  const first = ring(all, T0 + 5 * MIN);
  expect(first.names).toEqual(["Fry"]);
  expect(ring(first.all, T0 + 6 * MIN).names).toEqual([]);
  expect(nextEnd(first.all)).toBe(T0 + 12 * MIN);
  expect(ring(first.all, T0 + 42 * MIN).names).toEqual(["Cook the rice"]);
});

test("a timer that ended long ago is marked, but does not ring", () => {
  const all = { a: tapTimer(NOT_STARTED, 0, rice, T0) };
  const late = ring(all, T0 + 43 * MIN);
  expect(late.names).toEqual([]);
  expect(nextEnd(late.all)).toBeNull();
  expect(late.all.a && leftMs(timerOf(late.all.a), T0)).toBe(0);
});

test("the store survives a reload, ignores rubbish and forgets yesterday", () => {
  const key = cookingKey("meal", "dish");
  const c = goTo(tapTimer(NOT_STARTED, 0, rice, T0), 3, T0);
  const stored = JSON.stringify(withCooking({}, key, c, T0));
  expect(readAll(stored)[key]).toEqual({ ...c, at: T0 });
  expect(readAll("{")).toEqual({});
  expect(readAll('{"x":{"step":"2"}}')).toEqual({});
  const later = T0 + 25 * 60 * MIN;
  const next = withCooking(readAll(stored), "new", NOT_STARTED, later);
  expect(Object.keys(next)).toEqual(["new"]);
  expect(withCooking(readAll(stored), key, null, T0)).toEqual({});
});

test.each([
  [12 * MIN, "12:00"],
  [11 * MIN + 59_001, "12:00"],
  [59_000, "0:59"],
  [1, "0:01"],
  [0, "Done"],
  [90 * MIN, "90:00"],
])("%s ms is %s", (ms, text) => {
  expect(clockText(ms)).toBe(text);
});
