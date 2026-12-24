import { describe, expect, it } from "vitest";
import type { Eater } from "@/lib/household";
import {
  type Ate,
  entryAgain,
  entryFor,
  howOf,
  recordFrom,
  sizeOf,
} from "./eaten";
import { EATING_OUT, type Meal } from "./meal";
import { leaveMeal, planMeal, type UsualMeal, weekdayOf } from "./planner";
import {
  A1,
  A2,
  DISHES,
  eaters,
  grams,
  nextId,
  planning,
  stored,
  TEEN,
} from "./test/sample";
import { ateWords, exceptions, remarks } from "./words";

const TODAY = "2026-12-22";
const meal = stored(
  planMeal(
    planning(),
    { eaters, meals: [] },
    {
      newId: nextId(),
      date: TODAY,
      slot: "dinner",
      recipeId: DISHES.threeParts.recipe.id,
      meal: null,
    },
  ),
);
const GUESS = {
  name: "Test",
  source: "size",
  kcalLow: 500,
  kcal: 700,
  kcalHigh: 900,
  proteinLow: 20,
  proteinG: 30,
  proteinHigh: 40,
  missingCount: 0,
} as const;
const outMeal = stored(leaveMeal(meal.plan, TEEN, GUESS));

/** The same meal after these people said what they ate. */
const told = (from: Meal, said: Record<string, Ate>): Meal => ({
  ...from,
  records: Object.entries(said).flatMap(([id, ate]) => {
    const entry = entryFor(from, id, ate);
    return entry ? [recordFrom(from, entry)] : [];
  }),
});

describe("what somebody ate", () => {
  it("less is 0.7 and more is 1.5 of every part and side on the own plate", () => {
    const side = { eaterId: A1, productId: nextId(), grams: 200 };
    const withSide = stored({ ...meal.plan, boosters: [side] });
    for (const [how, factor] of [
      ["less", 0.7],
      ["more", 1.5],
    ] as const) {
      const entry = entryFor(withSide, A1, { how });
      const mine = [...grams(withSide.plan, A1), side.grams];
      expect(mine.length).toBe(4);
      expect(entry?.status).toBe("changed");
      expect(entry?.items.map((i) => "grams" in i && i.grams)).toEqual(
        mine.map((g) => expect.closeTo(g * factor, 1)),
      );
    }
  });

  it("needs no amounts when nothing was eaten", () => {
    expect(entryFor(meal, A1, { how: "nothing" })).toEqual({
      eaterId: A1,
      status: "skipped",
      title: null,
      note: null,
      items: [],
    });
  });

  it("comes back in the same words, and Undo writes the very same record", () => {
    const all: Ate[] = [
      { how: "less" },
      { how: "more" },
      { how: "nothing" },
      { how: "other", title: "Test bowl", guess: GUESS },
      { how: "other", title: "Test bowl", guess: null },
    ];
    for (const ate of all) {
      const now = told(meal, { [A1]: ate });
      const [record] = now.records;
      expect(howOf(now, A1)).toEqual(ate);
      expect(record && entryAgain(now, record)).toEqual(
        entryFor(meal, A1, ate),
      );
    }
  });

  it("says nothing about somebody who ate as planned, or whom nobody asked", () => {
    expect(howOf(meal, A1)).toBeNull();
    expect(howOf(told(meal, { [A1]: { how: "planned" } }), A1)).toBeNull();
    expect(ateWords(meal, A1)).toBe("as planned");
  });

  it("keeps the usual size of somebody who was out", () => {
    expect(entryFor(outMeal, TEEN, { how: "out" })).toEqual({
      eaterId: TEEN,
      status: "elsewhere",
      title: null,
      note: null,
      items: [GUESS],
    });
  });

  it("comes back whole or not at all: a part that is gone from the meal is sent as no part, which the database refuses", () => {
    const [record] = told(meal, { [A1]: { how: "less" } }).records;
    const gone = { ...meal, plan: { ...meal.plan, components: [] } };
    expect(record && entryAgain(gone, record).items).toEqual(
      meal.plan.components.map(() => ({ position: -1, grams: 0 })),
    );
  });

  it("does not work out a share of nothing: a part of 0 g is sent without its plate", () => {
    const portions = meal.plan.portions.map((p) => ({ ...p, grams: 0 }));
    const empty = { ...meal, plan: { ...meal.plan, portions } };
    for (const item of entryFor(empty, A1, { how: "less" }).items)
      expect(item).not.toHaveProperty("of");
  });

  it("keeps two parts apart that have the same name", () => {
    const components = meal.plan.components.map((part) => ({
      ...part,
      name: "Same",
    }));
    const twins = { ...meal, plan: { ...meal.plan, components } };
    const [record] = told(twins, { [A1]: { how: "less" } }).records;
    expect(
      record &&
        entryAgain(twins, record).items.map(
          (i) => "position" in i && i.position,
        ),
    ).toEqual(components.map((part) => part.position));
  });

  it("keeps the time of a record that comes back, so that food counted after it stays as it is", () => {
    const [record] = told(meal, { [A1]: { how: "less" } }).records;
    const at = "2026-12-22T18:00:00+00:00";
    expect(record && entryAgain(meal, { ...record, at }).at).toBe(at);
    expect(record && "at" in entryAgain(meal, record)).toBe(false);
  });

  it("recognizes the three sizes, and an unknown amount as a normal one", () => {
    const sizes = {
      small: { ...GUESS, kcal: 490 },
      normal: GUESS,
      big: { ...GUESS, kcal: 1050 },
    };
    expect(sizeOf(sizes.small, sizes)).toBe("small");
    expect(sizeOf(sizes.big, sizes)).toBe("big");
    expect(sizeOf(null, sizes)).toBe("normal");
    expect(sizeOf({ kcal: 600 }, sizes)).toBeNull();
  });
});

describe("the words next to a meal", () => {
  const note = (now: Meal) => remarks(now, eaters, []);
  it("only says what was different", () => {
    expect(note(meal)).toBe("");
    expect(note(told(meal, { [TEEN]: { how: "more" } }))).toBe("Teen ate more");
    expect(
      note(told(meal, { [A1]: { how: "less" }, [A2]: { how: "less" } })),
    ).toBe("Adult 1 and Adult 2 ate less");
    expect(
      note(told(meal, { [A1]: { how: "less" }, [A2]: { how: "nothing" } })),
    ).toBe("Adult 1 and Adult 2 ate differently");
    expect(note(outMeal)).toBe("without Teen");
    const other: Ate = { how: "other", title: "Something typed", guess: GUESS };
    expect(note(told(meal, { [A2]: other }))).toBe(
      "Adult 2 ate something else",
    );
    expect(note(told(meal, { [A1]: other, [A2]: other }))).toBe(
      "Adult 1 and Adult 2 ate something else",
    );
  });

  const home = (...ids: string[]): Meal => ({
    ...meal,
    plan: {
      ...meal.plan,
      eaters: meal.plan.eaters.map((e) => ({
        ...e,
        status: ids.includes(e.eaterId) ? "eating" : "away",
      })),
    },
  });
  it("names the only one at home instead of everybody who is out", () => {
    expect(note(home(A2))).toBe("only Adult 2");
    expect(note(home(A1, A2))).toBe("without Teen");
    expect(note(home(A1, A2, TEEN))).toBe("");
  });

  it("names several who are out, if more than one person stays", () => {
    const guest: Eater = {
      id: "b0000000-0000-4000-8000-000000000004",
      name: "Guest",
      targetMode: "range",
      userId: null,
    };
    const four = [...eaters, guest];
    const now = home(A2);
    now.plan.eaters.push({
      eaterId: guest.id,
      status: "eating",
      estimate: null,
    });
    expect(remarks(now, four, [])).toBe("without Adult 1 and Teen");
  });

  it("says who is out as soon as anything is not as usual, and who is at home only if nobody is out", () => {
    const { date, slot } = meal.plan;
    const usually = (...ids: string[]): UsualMeal[] =>
      ids.map((eaterId) => ({
        eaterId,
        weekday: weekdayOf(date),
        slot,
        from: date,
        isAway: true,
        estimate: null,
      }));
    const at = (now: Meal, ...ids: string[]) =>
      exceptions(now, eaters, usually(...ids));
    expect(at(home(A1, A2), TEEN)).toBe("");
    expect(at(home(A2, TEEN), A1, A2, TEEN)).toBe("without Adult 1");
    expect(at(home(A1, A2), A2, TEEN)).toBe("without Teen");
    expect(at(home(A2), TEEN)).toBe("only Adult 2");
    expect(at(home(A1, A2, TEEN), TEEN)).toBe("Teen at home");
    expect(at(home(A1, A2, TEEN), A2, TEEN)).toBe("everyone at home");
    expect(at(home(), TEEN)).toBe("");
  });

  it("names everybody with a story of their own, also those who were out", () => {
    const { date, slot } = meal.plan;
    const teenIsUsuallyOut: UsualMeal = {
      eaterId: TEEN,
      weekday: weekdayOf(date),
      slot,
      from: date,
      isAway: true,
      estimate: null,
    };
    const more = told(outMeal, { [A1]: { how: "more" } });
    expect(note(more)).toBe("Adult 1 and Teen ate differently");
    expect(remarks(more, eaters, [teenIsUsuallyOut])).toBe("Adult 1 ate more");
    expect(note(told(outMeal, { [TEEN]: { how: "nothing" } }))).toBe(
      "Teen ate nothing",
    );
    expect(
      note(told(outMeal, { [A1]: { how: "more" }, [A2]: { how: "less" } })),
    ).toBe("everyone ate differently");
    // The row says "Eating out" itself.
    expect(note(told(home(), { [A1]: { how: "nothing" } }))).toBe(
      "Adult 1 ate nothing",
    );
  });

  it("names nobody when it was everybody", () => {
    const everybody = (how: "less" | "nothing"): Record<string, Ate> => ({
      [A1]: { how },
      [A2]: { how },
      [TEEN]: { how: "less" },
    });
    expect(note(told(meal, everybody("less")))).toBe("everyone ate less");
    expect(note(told(meal, everybody("nothing")))).toBe(
      "everyone ate differently",
    );
  });

  it("somebody who ate out still did after saying how big that meal was", () => {
    const now = told(outMeal, {
      [TEEN]: { how: "other", title: EATING_OUT, guess: GUESS },
    });
    expect(ateWords(now, TEEN)).toBe("ate out");
    expect(note(now)).toBe("without Teen");
  });
});
