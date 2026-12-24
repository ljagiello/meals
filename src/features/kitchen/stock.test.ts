import { describe, expect, test } from "vitest";
import { amountText } from "./amounts";
import {
  afterSet,
  agoText,
  daysSince,
  homeSections,
  type Need,
  type StockRow,
  type StockState,
  THERE,
} from "./stock";

const ZONE = "America/Los_Angeles";
const TODAY = "2026-03-20";
const noon = (date: string) => `${date}T19:00:00Z`;

const state = (over: Partial<StockState> = {}): StockState => ({
  amount: null,
  unit: null,
  level: null,
  pack_g: null,
  is_rough: true,
  at_least_g: null,
  needs_check: false,
  last_seen_at: noon(TODAY),
  counted_at: noon(TODAY),
  ...over,
});
const row = (
  name: string,
  over: Partial<StockState> = {},
  rest: Partial<Omit<StockRow, "food">> & {
    food?: Partial<StockRow["food"]>;
  } = {},
): StockRow => ({
  location: "fridge",
  state: state(over),
  isLow: false,
  isStale: false,
  ...rest,
  food: {
    id: name,
    name,
    aisle: "produce",
    foodGroup: "vegetable",
    packG: null,
    pieceG: null,
    densityGPerMl: null,
    ...rest.food,
  },
});

describe("what the database will have after a tap", () => {
  const PACK = { food: { packG: 1950 } };
  const guess = {
    amount: 1950,
    unit: "g",
    level: null,
    is_rough: true,
    at_least_g: 975,
  };
  test("it is there: one usual pack, a guess", () => {
    for (const before of [
      row("Milk", {}, PACK),
      row("Milk", { amount: 0, unit: "g" }, PACK),
      { ...row("Milk", {}, PACK), state: null },
      // A guess that the meals used up.
      row("Milk", { amount: 195, unit: "g", at_least_g: 0 }, PACK),
    ])
      expect(afterSet(before, THERE, noon(TODAY))).toMatchObject(guess);
    // This one has a pack of its own.
    expect(
      afterSet(row("Milk", { pack_g: 301 }, PACK), THERE, noon(TODAY)),
    ).toMatchObject({ amount: 301, at_least_g: 150.5, pack_g: 301 });
  });
  test("it is there, and nobody knows a pack: no amount is made up", () =>
    expect(afterSet(row("Milk"), THERE, noon(TODAY))).toMatchObject({
      amount: null,
      level: null,
      at_least_g: null,
    }));
  test("seen again: a known amount stays, only the date is new", () => {
    for (const known of [
      { amount: 2000, unit: "g" },
      { level: "low" },
      { amount: 1200, unit: "g", at_least_g: 200 },
    ]) {
      const rice = row(
        "Rice",
        { ...known, last_seen_at: noon("2026-03-01"), needs_check: true },
        PACK,
      );
      expect(afterSet(rice, THERE, noon(TODAY))).toEqual({
        ...rice.state,
        needs_check: false,
        last_seen_at: noon(TODAY),
      });
    }
  });
  test("an amount that somebody says replaces a guess", () => {
    const milk = row("Milk", { ...guess, needs_check: true }, PACK);
    expect(
      afterSet(
        milk,
        { ...THERE, amount: 975, unit: "g", isRough: false },
        noon(TODAY),
      ),
    ).toMatchObject({
      amount: 975,
      is_rough: false,
      at_least_g: null,
      needs_check: false,
    });
  });
});

describe("when it was seen", () => {
  test("counts days of the household, not of the server", () => {
    // 11 pm on the 19th in California is already the 20th in UTC.
    expect(daysSince("2026-03-20T06:00:00Z", TODAY, ZONE)).toBe(1);
    expect(daysSince("2026-03-20T08:00:00Z", TODAY, ZONE)).toBe(0);
  });
  test("a day with 23 hours is a day", () =>
    expect(daysSince(noon("2026-03-07"), "2026-03-09", ZONE)).toBe(2));
  test.each([
    [0, "today"],
    [1, "yesterday"],
    [13, "13 days ago"],
    [15, "2 weeks ago"],
    [90, "3 months ago"],
  ])("%i", (days, text) => expect(agoText(days)).toBe(text));
});

describe("the page", () => {
  const seen = (date: string) => ({ last_seen_at: noon(date) });
  const page = (
    rows: StockRow[],
    needs: Record<string, Need> = {},
    notNeeded: string[] = [],
  ) =>
    homeSections(
      rows,
      new Map(Object.entries(needs)),
      new Set(notNeeded),
      TODAY,
      ZONE,
    ).map((section) => [
      section.name,
      ...section.lines.map((line) =>
        [line.row.food.name, line.ask ? "?" : null, line.note]
          .filter(Boolean)
          .join(" "),
      ),
    ]);

  test("places in their order, empty ones left out, gone food left out", () => {
    expect(
      page([
        row("Oats", {}, { location: "cupboard" }),
        row("Spinach"),
        row("Apples"),
        row("Milk", { amount: 0, unit: "g" }),
      ]),
    ).toEqual([
      ["Fridge", "Apples", "Spinach"],
      ["Cupboard", "Oats"],
    ]);
  });

  test("Use soon: bought but not needed first, then the oldest, each food once", () => {
    expect(
      page(
        [
          row("Spinach", seen("2026-03-16")),
          row("Salmon", seen("2026-03-14")),
          row("Pork"),
          row("Cucumber"),
        ],
        {},
        ["Pork"],
      ),
    ).toEqual([
      [
        "Use soon",
        "Pork not needed now",
        "Salmon seen 6 days ago",
        "Spinach seen 4 days ago",
      ],
      ["Fridge", "Cucumber"],
    ]);
  });

  test("Use soon leaves out what a coming meal uses, what keeps, and what is frozen", () => {
    const old = seen("2026-03-16");
    expect(
      page(
        [
          row("Salmon", old),
          row("Eggs", old, { food: { foodGroup: "eggs" } }),
          row("Mustard", old, { food: { aisle: "spices_sauces" } }),
          row("Peas", old, { location: "freezer" }),
          row("Potatoes", old, { location: "cupboard" }),
        ],
        { Salmon: { needG: 500, state: "have" } },
        ["Peas"],
      ).map(([name]) => name),
    ).toEqual(["Fridge", "Freezer", "Cupboard"]);
  });

  test("Still there? never doubts what somebody just said, but asks about food from a crowded shelf", () => {
    const stale = { isStale: true, food: { aisle: "other" } };
    expect(
      page([
        row("Capers", { level: "low" }, stale),
        row("Harissa", { level: "low", ...seen("2026-03-17") }, stale),
        row("Kimchi", { level: "low", ...seen("2026-03-12") }, stale),
        row("Mustard", { needs_check: true }, stale),
        row("Pickles", {}, stale),
        row("Tahini", seen("2026-03-19"), stale),
      ]),
    ).toEqual([
      [
        "Fridge",
        "Kimchi ?",
        "Mustard ?",
        "Tahini ?",
        "Capers",
        "Harissa",
        "Pickles",
      ],
    ]);
  });

  test("Still there? for a guess that the meals used up, not on the day somebody saw it", () => {
    const usedUp = { amount: 195, unit: "g", at_least_g: 0 };
    const milk = { isStale: true, food: { packG: 1950, aisle: "other" } };
    const lines = homeSections(
      [
        row("Milk", { ...usedUp, ...seen("2026-03-19") }, milk),
        row("Oat milk", usedUp, milk),
      ],
      new Map(),
      new Set(),
      TODAY,
      ZONE,
    ).flatMap((section) => section.lines);
    expect(
      lines.map((line) => [line.row.food.name, amountText(line.row), line.ask]),
    ).toEqual([
      ["Milk", "low", true],
      ["Oat milk", "low", false],
    ]);
  });

  test("Still there? for food nobody saw for long, earlier when a coming meal counts on it, never on the day it was seen", () => {
    const check = { needG: 900, state: "check" };
    expect(
      page(
        [
          row("Rice", seen("2026-01-01"), { isStale: true }),
          row("Carrots", seen("2026-03-17")),
          row("Onions", seen(TODAY)),
          row("Beans", seen("2026-03-17"), { food: { aisle: "canned" } }),
        ],
        { Carrots: check, Onions: check },
      ),
    ).toEqual([
      ["Use soon", "Rice ?"],
      ["Fridge", "Carrots ?", "Beans", "Onions"],
    ]);
  });
});
