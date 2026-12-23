import { describe, expect, it } from "vitest";
import type { Slot } from "./drafts";
import {
  type Candidate,
  type Context,
  fillDays,
  options,
  rank,
  score,
} from "./rotation";

const dish = (id: string, over: Partial<Candidate> = {}): Candidate => ({
  id,
  title: id,
  slots: ["dinner"],
  kcal: 600,
  proteinG: 30,
  mainProteinId: null,
  ingredients: [],
  lastCookedOn: null,
  ratings: {},
  ...over,
});
const context = (over: Partial<Context> = {}): Context => ({
  date: "2026-12-21",
  slot: "dinner",
  cooldownDays: 14,
  eaterIds: ["a", "b"],
  neededDensity: 5,
  plan: { recipeIds: [], mainProteinIds: [], dates: [] },
  home: {},
  reactions: [],
  ...over,
});
const ids = (list: { id: string }[]) => list.map(({ id }) => id);

describe("score", () => {
  it("is a number without targets, without nutrition, and without both", () => {
    const unknown = dish("x", { kcal: 0, proteinG: 0 });
    for (const neededDensity of [0, 5])
      for (const c of [unknown, dish("y")])
        expect(score(c, context({ neededDensity })).score).toBeGreaterThan(0);
  });
});

describe("options", () => {
  const list = [dish("a"), dish("b"), dish("c")];
  const plan = {
    recipeIds: ["a", "b"],
    dates: ["2026-12-22", "2026-12-25"],
    mainProteinIds: [],
  };

  it("offers dishes of other days last, the one farthest away first", () => {
    expect(ids(rank(list, context({ plan })))).toEqual(["c"]);
    expect(ids(options(list, context({ plan })))).toEqual(["c", "b", "a"]);
  });

  it("looks back too: yesterday's dinner comes after one from last week", () => {
    const cooked = [
      dish("a", { lastCookedOn: "2026-12-20", ratings: { a: 2, b: 2 } }),
      dish("b", { lastCookedOn: "2026-12-14" }),
    ];
    const later = { ...plan, dates: ["2026-12-31", "2026-12-31"] };
    expect(ids(options(cooked, context({ plan: later })))).toEqual(["b", "a"]);
  });

  it("never offers a dish twice on the same day, or one nobody likes", () => {
    const today = { ...plan, dates: ["2026-12-21", "2026-12-25"] };
    const disliked = dish("b", { ratings: { a: -1, b: -1 } });
    expect(
      ids(options([dish("a"), disliked], context({ plan: today }))),
    ).toEqual([]);
  });

  it("copes with a planned dish whose day is not known", () => {
    const undated = { recipeIds: ["a", "b"], mainProteinIds: [] };
    expect(ids(options(list, context({ plan: undated })))).toEqual([
      "c",
      "a",
      "b",
    ]);
  });
});

describe("fillDays", () => {
  const slots = (days: string[], all: Slot[]) =>
    days.flatMap((date) => all.map((slot) => ({ date, slot })));

  it("answers in the order of the question, with the best dish for dinner", () => {
    const both: Slot[] = ["lunch", "dinner"];
    const list = [
      dish("fine", { slots: both }),
      dish("best", { slots: both, ratings: { a: 2, b: 2 } }),
    ];
    const filled = fillDays(slots(["2026-12-21"], both), list, context());
    expect(filled.map((f) => [f.slot, f.pick?.id])).toEqual([
      ["lunch", "fine"],
      ["dinner", "best"],
    ]);
  });

  it("alternates two dishes over a week", () => {
    const days = Array.from({ length: 7 }, (_, i) => `2026-12-${21 + i}`);
    const filled = fillDays(
      slots(days, ["dinner"]),
      [dish("a"), dish("b")],
      context(),
    );
    const picks = filled.map((f) => f.pick?.id);
    for (const [i, pick] of picks.entries())
      expect(pick).not.toBe(picks[i + 1]);
    expect(picks).not.toContain(undefined);
  });

  it("puts a rich lunch beside a lean dinner, and lets a rich dinner have a lean one", () => {
    const lunchWith = (proteinG: number, ratings = {}) =>
      fillDays(
        slots(["2026-12-21"], ["lunch", "dinner"]),
        [
          dish("lean lunch", { slots: ["lunch"], proteinG: 26, ratings }),
          dish("rich lunch", { slots: ["lunch"], proteinG: 48 }),
          dish("dinner", { proteinG }),
        ],
        context({ neededDensity: 5 }),
      )[0]?.pick?.id;
    // Liked a little more, the lean lunch wins whenever the day has enough without it.
    const liked = { a: 1, b: 0 };
    expect(lunchWith(12, liked)).toBe("rich lunch");
    expect(lunchWith(48, liked)).toBe("lean lunch");
  });

  it("does not look for protein when nobody has targets", () => {
    const scores = fillDays(
      slots(["2026-12-21"], ["lunch", "dinner"]),
      [dish("dinner", { proteinG: 1 }), dish("lunch", { slots: ["lunch"] })],
      context({ neededDensity: 0 }),
    ).map((f) => f.pick?.parts.protein);
    expect(scores).toEqual([0.5, 0.5]);
  });

  it("leaves the plan it was given as it was", () => {
    const x = context();
    fillDays(slots(["2026-12-21"], ["dinner"]), [dish("a")], x);
    expect(x.plan).toEqual({ recipeIds: [], mainProteinIds: [], dates: [] });
  });
});
