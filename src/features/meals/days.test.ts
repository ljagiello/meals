import { describe, expect, it } from "vitest";
import { SLOTS } from "@/domain/drafts";
import { addDays } from "@/lib/dates";
import {
  allOfToday,
  comingDays,
  earlierDays,
  emptyDays,
  inWeeks,
  openMeals,
  placesFor,
  stillToday,
} from "./days";
import type { Meal } from "./meal";
import { planOpen, type UsualMeal, weekdayOf } from "./planner";
import { eaters, planning, stored } from "./test/sample";
import { dayAndNumber, mealTitle, monthDay, shortDay, when } from "./words";

const TODAY = "2026-12-22";
const day = (n: number) => addDays(TODAY, n);
/** Whole planned days, counted from today. */
const plan = (...days: number[]): Meal[] =>
  planOpen(
    planning(),
    { eaters, cooldownDays: 14, meals: [] },
    days.flatMap((n) => SLOTS.map((slot) => ({ date: day(n), slot }))),
  ).map((meal) => stored(meal));
const known = (meals: Meal[], usual: UsualMeal[] = []) => ({
  meals,
  eaters,
  usual,
});
/** Everybody always eats this meal elsewhere. */
const nobodyHome = (slot: Meal["plan"]["slot"], days: number[]): UsualMeal[] =>
  days.flatMap((n) =>
    eaters.map(({ id }) => ({
      eaterId: id,
      weekday: weekdayOf(day(n)),
      slot,
      from: "2026-01-01",
      isAway: true,
      estimate: null,
    })),
  );

describe("the days on the Meals page", () => {
  it("lists the planned days after today and one empty one", () => {
    const days = comingDays(known(plan(0, 1, 2)), TODAY);
    expect(days.map((d) => d.date)).toEqual([day(1), day(2), day(3)]);
    expect(days.map((d) => d.rows === "empty")).toEqual([false, false, true]);
    expect(
      days[0]?.rows !== "empty" && days[0]?.rows.map((r) => r.slot),
    ).toEqual([...SLOTS]);
  });

  it("shows a gap between planned days only once, and what is planned after it", () => {
    const days = comingDays(known(plan(0, 1, 4)), TODAY);
    expect(days.map((d) => [d.date, d.rows === "empty"])).toEqual([
      [day(1), false],
      [day(2), true],
      [day(4), false],
    ]);
  });

  it("shows an open dinner on a planned day as open, but not a meal nobody eats at home", () => {
    const meals = plan(1).filter((m) => m.plan.slot === "breakfast");
    const usual = nobodyHome("lunch", [1]);
    const [first] = comingDays(known(meals, usual), TODAY);
    expect(
      first?.rows !== "empty" &&
        first?.rows.map((r) => [r.slot, r.meal !== null]),
    ).toEqual([
      ["breakfast", true],
      ["dinner", false],
    ]);
  });

  it("counts today as empty only while there is no dinner", () => {
    expect(emptyDays(known([]), TODAY)[0]).toBe(TODAY);
    const lunch = plan(0).filter((m) => m.plan.slot === "lunch");
    expect(emptyDays(known(lunch), TODAY)[0]).toBe(TODAY);
    const dinner = plan(0).filter((m) => m.plan.slot === "dinner");
    expect(emptyDays(known(dinner), TODAY)[0]).toBe(day(1));
  });

  it("offers at most seven days, jumping over planned ones", () => {
    const empty = emptyDays(known(plan(0, 2)), TODAY);
    expect(empty).toEqual([1, 3, 4, 5, 6, 7, 8].map(day));
  });

  it("fills only what is still ahead today, and every meal of the other days", () => {
    const at = (hour: number) =>
      openMeals(known([]), TODAY, [TODAY, day(1)], hour).map(
        (m) => `${m.date === TODAY ? "today" : "next"} ${m.slot}`,
      );
    const next = ["next breakfast", "next lunch", "next dinner"];
    const [breakfast, lunch, dinner] = SLOTS.map((slot) => `today ${slot}`);
    expect(at(7)).toEqual([breakfast, lunch, dinner, ...next]);
    expect(at(10)).toEqual([lunch, dinner, ...next]);
    expect(at(14)).toEqual([dinner, ...next]);
    expect(at(23)).toEqual([dinner, ...next]);
  });
});

describe("where a recipe can go", () => {
  const places = (meals: Meal[], usual: UsualMeal[] = []) =>
    placesFor(known(meals, usual), TODAY, "dinner").map((p) => [
      p.date,
      p.meal !== null,
    ]);

  it("to every planned dinner and to the first empty day", () => {
    expect(places(plan(0, 1))).toEqual([
      [day(0), true],
      [day(1), true],
      [day(2), false],
    ]);
  });

  it("not to a dinner that somebody already ate", () => {
    const meals = plan(0, 1).map((m) =>
      m.plan.date === TODAY ? { ...m, status: "cooked" as const } : m,
    );
    expect(places(meals)[0]).toEqual([day(1), true]);
  });

  it("not to an evening on which nobody eats at home", () => {
    expect(places(plan(0), nobodyHome("dinner", [1]))).not.toContainEqual([
      day(1),
      false,
    ]);
  });
});

it("writes dates and titles the American way", () => {
  expect(shortDay("2026-12-24")).toBe("Thu 24");
  expect(dayAndNumber("2027-01-01")).toBe("Friday 1");
  expect(monthDay("2027-01-21")).toBe("Jan 21");
  expect(mealTitle(TODAY, TODAY, "dinner")).toBe("Dinner tonight");
  expect(mealTitle(TODAY, TODAY, "lunch")).toBe("Lunch today");
  expect(mealTitle(TODAY, day(2), "dinner")).toBe("Thursday dinner");
  expect(when(TODAY, TODAY, "dinner")).toBe("tonight");
  expect(when(TODAY, day(2), "breakfast")).toBe("on Thursday");
});

const words = (rows: { slot: string; meal: Meal | null }[]) =>
  rows.map(({ slot, meal }) => (meal ? slot : `${slot}?`));

describe("what is still ahead today", () => {
  const at = (hour: number, meals = plan(0), usual: UsualMeal[] = []) =>
    words(stillToday(known(meals, usual), TODAY, hour));

  it("drops breakfast at 10 and lunch at 14; the dinner has its own place", () => {
    expect(at(0)).toEqual(["breakfast", "lunch"]);
    expect(at(9)).toEqual(["breakfast", "lunch"]);
    expect(at(10)).toEqual(["lunch"]);
    expect(at(13)).toEqual(["lunch"]);
    expect(at(14)).toEqual([]);
    expect(at(23)).toEqual([]);
  });

  it("shows a meal nobody planned as open, but not one nobody eats at home", () => {
    const dinner = plan(0).filter((m) => m.plan.slot === "dinner");
    expect(at(7, dinner)).toEqual(["breakfast?", "lunch?"]);
    expect(at(7, dinner, nobodyHome("lunch", [0]))).toEqual(["breakfast?"]);
    expect(at(11, dinner, nobodyHome("lunch", [0]))).toEqual([]);
  });

  it("is not there on a day without any plan", () => {
    expect(at(7, [])).toEqual([]);
    expect(at(7, plan(-1, 1))).toEqual([]);
  });
});

describe("the earlier days", () => {
  const list = (
    meals: Meal[],
    since: string | null,
    hour = 15,
    usual: UsualMeal[] = [],
  ) =>
    earlierDays(known(meals, usual), { today: TODAY, hour, since }).map(
      ({ date, rows }) => [date, words(rows)],
    );

  it("newest first, today without the dinner, and nothing that is still to come", () => {
    expect(list(plan(-2, -1, 0, 1), day(-2))).toEqual([
      [TODAY, ["breakfast", "lunch"]],
      [day(-1), [...SLOTS]],
      [day(-2), [...SLOTS]],
    ]);
  });

  it("a meal of today comes when it leaves the first page, or when it is eaten", () => {
    const today = plan(0);
    expect(list(today, TODAY, 9)).toEqual([]);
    expect(list(today, TODAY, 10)).toEqual([[TODAY, ["breakfast"]]]);
    expect(list(today, TODAY, 13)).toEqual([[TODAY, ["breakfast"]]]);
    const eaten = today.map(
      (m): Meal => (m.plan.slot === "lunch" ? { ...m, status: "cooked" } : m),
    );
    expect(list(eaten, TODAY, 13)).toEqual([[TODAY, ["breakfast", "lunch"]]]);
  });

  it("an open meal can be filled in once its time is over, also on a day without any plan", () => {
    const meals = plan(-3, -1).filter(
      (m) => m.plan.date !== day(-1) || m.plan.slot === "dinner",
    );
    const past = [
      [day(-1), ["breakfast?", "lunch?", "dinner"]],
      [day(-2), ["breakfast?", "lunch?", "dinner?"]],
      [day(-3), [...SLOTS]],
    ];
    expect(list(meals, day(-3), 9)).toEqual(past);
    expect(list(meals, day(-3), 10)).toEqual([
      [TODAY, ["breakfast?"]],
      ...past,
    ]);
    expect(list(meals, day(-3), 14)).toEqual([
      [TODAY, ["breakfast?", "lunch?"]],
      ...past,
    ]);
  });

  it("a meal nobody eats at home is not missing", () => {
    const usual = nobodyHome("lunch", [-1, -2]);
    const meals = plan(-2).filter((m) => m.plan.slot !== "lunch");
    expect(list(meals, day(-2), 0, usual)).toEqual([
      [day(-1), ["breakfast?", "dinner?"]],
      [day(-2), ["breakfast", "dinner"]],
    ]);
  });

  it("nothing before the first meal of all, and nothing without any", () => {
    expect(list(plan(-1), day(-1), 0)).toEqual([[day(-1), [...SLOTS]]]);
    expect(list([], null)).toEqual([]);
  });
});

describe("the table on a laptop", () => {
  const rows = (meals: Meal[], hour: number) =>
    allOfToday(known(meals), TODAY, hour).map(
      ({ slot, meal, isOver }) =>
        `${slot}${meal ? "" : ": nothing"}${isOver ? ", over" : ""}`,
    );
  it("has the whole of today, also what is over and the dinner", () => {
    expect(rows(plan(0), 8)).toEqual(["breakfast", "lunch", "dinner"]);
    expect(rows(plan(0), 15)).toEqual([
      "breakfast, over",
      "lunch, over",
      "dinner",
    ]);
  });
  it("does not ask for a meal that is over, and has no column for a day without any", () => {
    const dinner = plan(0).filter(({ plan }) => plan.slot === "dinner");
    expect(rows(dinner, 11)).toEqual(["lunch: nothing", "dinner"]);
    expect(rows(plan(1), 8)).toEqual([]);
  });
  it("starts again below after seven days", () => {
    expect(inWeeks([1, 2, 3, 4, 5, 6, 7, 8])).toEqual([
      [1, 2, 3, 4, 5, 6, 7],
      [8],
    ]);
    expect(inWeeks([])).toEqual([]);
  });
});
