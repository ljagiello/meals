import { describe, expect, test } from "vitest";
import { nameWith } from "./review";
import {
  afterSet,
  agoText,
  amountText,
  daysSince,
  homeSections,
  levelAmount,
  levelOf,
  type Need,
  nameText,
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

describe("the left column", () => {
  const eggs = { food: { pieceG: 50, packG: 600 } };
  test.each<[string, StockRow]>([
    ["", row("Spinach")],
    ["half", row("Milk", { level: "half" })],
    ["low", row("Yogurt", { level: "low" })],
    ["", row("Juice", { level: "full" })],
    ["12", row("Eggs", { amount: 600, unit: "g" }, eggs)],
    ["4", row("Eggs", { amount: 4, unit: "piece" }, eggs)],
    ["2", row("Eggs", { amount: 100, unit: "g" }, { ...eggs, isLow: true })],
    ["3", row("Tuna", { amount: 3, unit: "pack" })],
    ["1½", row("Tuna", { amount: 1.4, unit: "pack" })],
    ["half", row("Tuna", { amount: 0.5, unit: "pack" })],
    [
      "2",
      row(
        "Beans",
        { amount: 850, unit: "g" },
        { food: { aisle: "canned", packG: 425 } },
      ),
    ],
    ["1.5 lb", row("Chicken", { amount: 680, unit: "g" })],
    ["4 oz", row("Feta", { amount: 100, unit: "g" })],
    ["1 oz", row("Marjoram", { amount: 10, unit: "g" })],
    [
      "1",
      row(
        "Rye bread",
        { amount: 454, unit: "g" },
        { food: { aisle: "bakery", packG: 454 } },
      ),
    ],
    ["low", row("Rice", { amount: 100, unit: "g" }, { isLow: true })],
    [
      "½ gal",
      row(
        "Milk",
        { amount: 1950, unit: "g" },
        { food: { densityGPerMl: 1.03 } },
      ),
    ],
    ["", row("Nothing", { amount: 0, unit: "g" })],
  ])("%s", (text, food) => expect(amountText(food)).toBe(text));
});

test("one lemon is a Lemon, but one pack of mushrooms is not a Mushroom", () => {
  const lemons = { food: { pieceG: 60 } };
  const names = [
    row("Lemons", { amount: 1, unit: "piece" }, lemons),
    row("Lemons", { amount: 60, unit: "g" }, lemons),
    row("Lemons", { amount: 2, unit: "piece" }, lemons),
    row("Lemons", {}, lemons),
    row("Mushrooms", { amount: 1, unit: "pack" }),
    row(
      "Eggs",
      { amount: 1, unit: "pack" },
      { food: { pieceG: 50, packG: 600 } },
    ),
    row(
      "Canned black beans",
      { amount: 425, unit: "g" },
      { food: { aisle: "canned", packG: 425 } },
    ),
    row(
      "Chives",
      { amount: 1, unit: "piece" },
      { food: { pieceG: 20, packG: 20 } },
    ),
  ].map((food) => `${amountText(food)} ${nameText(food)}`.trim());
  expect(names).toEqual([
    "1 Lemon",
    "1 Lemon",
    "2 Lemons",
    "Lemons",
    "1 Mushrooms",
    "1 Eggs", // a carton
    "1 Canned black beans",
    "1 Chives",
  ]);
  // The review of the photos says the same.
  expect(nameWith("Lemons", { ...THERE, amount: 1, unit: "piece" })).toBe(
    "Lemon",
  );
  expect(nameWith("Lemons", { ...THERE, amount: 1, unit: "pack" })).toBe(
    "Lemons",
  );
});

describe("the four answers", () => {
  test("Plenty keeps a counted amount and replaces everything else", () => {
    expect(
      levelAmount(row("Rice", { amount: 2000, unit: "g" }), "Plenty"),
    ).toEqual(THERE);
    for (const other of [
      row("Milk"),
      row("Milk", { level: "low" }),
      row("Milk", { amount: 0, unit: "g" }),
      row("Milk", { amount: 50, unit: "g" }, { isLow: true }),
    ])
      expect(levelAmount(other, "Plenty").level).toBe("full");
  });
  test("what the screen shows after a tap is what the tap said", () => {
    const milk = row("Milk", { level: "half", needs_check: true });
    for (const level of ["Plenty", "Half", "Low", "Gone"] as const) {
      const after = afterSet(milk, levelAmount(milk, level), noon(TODAY));
      expect(levelOf({ ...milk, state: after })).toBe(level);
      expect(after.needs_check).toBe(false);
    }
  });
  test("seen again: the amount stays, only the date is new", () => {
    const rice = row("Rice", {
      amount: 2000,
      unit: "g",
      last_seen_at: noon("2026-03-01"),
    });
    expect(afterSet(rice, THERE, noon(TODAY))).toEqual({
      ...rice.state,
      last_seen_at: noon(TODAY),
    });
  });
  test("seen again after it was gone: it is there, nobody knows how much", () => {
    const gone = row("Rice", { amount: 0, unit: "g" });
    expect(afterSet(gone, THERE, noon(TODAY))).toMatchObject({
      amount: null,
      level: null,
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
