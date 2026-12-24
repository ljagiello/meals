import { describe, expect, test } from "vitest";
import { FOODS } from "@/content/foods";
import {
  aisleOf,
  amountText,
  applyChange,
  type Change,
  daysText,
  groupLines,
  isAtLeast,
  likelyShop,
  lineView,
  nameOf,
  nameText,
  readTyped,
  restToFreeze,
  type ShopLine,
  type Shopping,
  tickTotal,
  whoIsHere,
} from "./shopping";

const line = (o: Partial<ShopLine> = {}): ShopLine => ({
  id: "a",
  productId: "p",
  label: "Chicken breast",
  aisle: "meat_fish",
  location: "fridge",
  storeId: "s1",
  source: "plan",
  state: "buy",
  needG: 500,
  boughtG: 0,
  beforeG: 0,
  packG: 680,
  pieceG: null,
  densityGPerMl: null,
  note: null,
  checkedAt: null,
  checkedBy: null,
  isNeeded: true,
  amountOpen: false,
  ...o,
});
const produce = { aisle: "produce", packG: null };
const dairy = { aisle: "dairy_eggs" };
const bunch = { packG: 20, pieceG: 20 };
const pack = { packG: 500, pieceG: 50 };
const broth = {
  aisle: "canned",
  label: "Chicken broth",
  packG: 946,
  densityGPerMl: 1,
};

describe("the amount in the left column", () => {
  test.each<[string, Partial<ShopLine>]>([
    ["1.5 lb", {}],
    ["3 lb", { needG: 900 }],
    ["6 lb", { needG: 900, packG: 2720 }],
    ["1.25 lb", { needG: 560, packG: null }],
    ["4 oz", { needG: 110, packG: null }],
    ["5 lb", { ...produce, label: "Potatoes", needG: 900, packG: 2270 }],
    ["3", { ...produce, label: "Onions", needG: 400, pieceG: 150 }],
    ["1", { ...produce, label: "Cucumber", needG: 200, pieceG: 300 }],
    ["24", { ...dairy, label: "Eggs", needG: 800, packG: 600, pieceG: 50 }],
    ["48 oz", { ...dairy, label: "Greek yogurt", needG: 1200, packG: 1360 }],
    ["32 oz", { ...dairy, label: "Yogurt", packG: 907, densityGPerMl: 1.03 }],
    ["6 oz", { ...dairy, label: "Feta", needG: 100, packG: 170 }],
    ["½ gal", { ...dairy, label: "Milk", packG: 1950, densityGPerMl: 1.03 }],
    [
      "1 gal",
      {
        ...dairy,
        label: "Milk",
        needG: 2500,
        packG: 1950,
        densityGPerMl: 1.03,
      },
    ],
    [
      "17 fl oz",
      {
        aisle: "spices_sauces",
        label: "Olive oil",
        needG: 60,
        packG: 460,
        densityGPerMl: 0.92,
      },
    ],
    [
      "2 lb",
      { aisle: "dry_goods", label: "Rice", packG: 907, densityGPerMl: 0.8 },
    ],
    ["42 oz", { aisle: "dry_goods", label: "Oats", packG: 1190 }],
    ["1 can", { aisle: "canned", label: "Beans", needG: 300, packG: 425 }],
    ["2 cans", { aisle: "canned", label: "Beans", needG: 600, packG: 425 }],
    [
      "2 packs",
      {
        aisle: "bakery",
        label: "Tortillas",
        needG: 500,
        packG: 450,
        pieceG: 45,
      },
    ],
    ["1 loaf", { aisle: "bakery", label: "Bread", packG: 680 }],
    // One head, one bunch: the piece is the pack.
    [
      "1 head",
      { ...produce, label: "Garlic", needG: 20, packG: 50, pieceG: 50 },
    ],
    ["2", { ...produce, label: "Parsley", needG: 90, packG: 60, pieceG: 60 }],
    ["1 loaf", { aisle: "bakery", label: "Bread", packG: 680, pieceG: 680 }],
    ["1 can", { aisle: "canned", label: "Corn", packG: 500, pieceG: 500 }],
    // Broth stands with the cans and comes in cartons.
    ["1 qt", { ...broth, needG: 500 }],
    ["2 qt", { ...broth, needG: 1500 }],
    ["1 can", { ...broth, label: "Coconut milk", densityGPerMl: null }],
    ["20 oz", { aisle: "spices_sauces", label: "Ketchup", packG: 570 }],
    ["24 oz", { aisle: "spices_sauces", label: "Pickles", packG: 680 }],
    ["", { needG: 0, packG: null }],
    ["2 bags", { source: "manual", needG: 0, note: "2 bags" }],
    ["", { source: "manual", needG: 0 }],
  ])("%s", (text, o) => {
    expect(amountText(line(o))).toBe(text);
  });

  test.each<[string, Partial<ShopLine>]>([
    ["1 Lemon", { ...produce, label: "Lemons", needG: 60, pieceG: 80 }],
    ["2 Lemons", { ...produce, label: "Lemons", needG: 150, pieceG: 80 }],
    ["1 Baguette", { aisle: "bakery", label: "Baguettes", pieceG: 500 }],
    // A bunch, a loaf, a pack and a can are one, what is in them is not.
    ["1 bunch Chives", { ...produce, label: "Chives", needG: 9, ...bunch }],
    [
      "2 bunches of chives",
      { ...produce, label: "Chives", needG: 30, ...bunch },
    ],
    ["1 pack Rolls", { aisle: "bakery", label: "Rolls", packG: 500 }],
    ["1 pack Rolls", { aisle: "bakery", label: "Rolls", ...pack }],
    ["1 can Beans", { aisle: "canned", label: "Beans", packG: 500 }],
    // Written by hand: as it was written.
    ["1 lemons", { source: "manual", needG: 0, label: "lemons", note: "1" }],
  ])("%s", (row, { packG = null, ...o }) => {
    const l = line({ ...o, packG });
    expect(`${amountText(l)} ${nameText(l)}`).toBe(row);
  });
  test("5 % short is fine: 700 g is one pack of 680 g", () => {
    expect(amountText(line({ needG: 700 }))).toBe("1.5 lb");
    expect(amountText(line({ needG: 720 }))).toBe("3 lb");
  });
  test("a reopened line says what is still missing", () => {
    const more = line({ needG: 1100, boughtG: 680, checkedAt: "x" });
    expect(lineView(more)).toBe("open_more");
    expect(amountText({ ...more, packG: null })).toBe("1 lb");
  });
  test("a ticked line keeps the amount that was bought", () => {
    const l = line({ needG: 900 });
    const done = line({ needG: 900, boughtG: tickTotal(l), checkedAt: "x" });
    expect(lineView(done)).toBe("done");
    expect(amountText(done)).toBe(amountText(l));
  });
  test("never changes under the finger: ticked, a row says what it said before", () => {
    const foods: Partial<ShopLine>[] = [
      { label: "Onions", aisle: "produce", packG: null, pieceG: 110 },
      { label: "Garlic", aisle: "produce", packG: 50, pieceG: 50 },
      { label: "Cilantro", aisle: "produce", packG: 60, pieceG: 60 },
      { label: "Carrots", aisle: "produce", packG: null },
      { label: "Potatoes", aisle: "produce", packG: 2268 },
      { label: "Eggs", aisle: "dairy_eggs", packG: 600, pieceG: 50 },
      { label: "Tortillas", aisle: "bakery", packG: 400, pieceG: 40 },
      { label: "Milk", aisle: "dairy_eggs", packG: 1950, densityGPerMl: 1.03 },
      { label: "Broth", aisle: "other", packG: null, densityGPerMl: 1 },
      { label: "Beans", aisle: "canned", packG: 439 },
    ];
    for (const food of foods)
      for (const boughtG of [0, 130, 680])
        for (let more = 30; more < 6000; more += 37) {
          const open = line({ ...food, boughtG, needG: boughtG * 1.1 + more });
          const ticked = {
            ...open,
            beforeG: boughtG,
            boughtG: tickTotal(open),
            checkedAt: "x",
          };
          expect(lineView(ticked)).toBe("done");
          expect(amountText(ticked), JSON.stringify(open)).toBe(
            amountText(open),
          );
          expect(nameText(ticked), JSON.stringify(open)).toBe(nameText(open));
        }
  });
  test("is never longer than the column is wide", () => {
    const foods: Partial<ShopLine>[] = [
      { packG: null },
      { packG: 680 },
      { aisle: "canned", packG: 425 },
      { aisle: "bakery", packG: 450, pieceG: 45 },
      { aisle: "dairy_eggs", packG: 600, pieceG: 50 },
      { aisle: "produce", label: "Green cabbage", packG: 900, pieceG: 900 },
      { aisle: "produce", label: "Celery", packG: 450, pieceG: 450 },
      { aisle: "produce", label: "Ginger", packG: 100, pieceG: 100 },
      { aisle: "dairy_eggs", packG: 170 },
      { aisle: "drinks", label: "Juice", packG: null, densityGPerMl: 1 },
      { aisle: "drinks", label: "Juice", packG: 946, densityGPerMl: 1 },
      { aisle: "dairy_eggs", label: "Milk", packG: 1950, densityGPerMl: 1.03 },
    ];
    for (const food of foods)
      for (let needG = 5; needG < 9000; needG += 45) {
        const open = line({ ...food, needG });
        const done = { ...open, boughtG: tickTotal(open), checkedAt: "x" };
        for (const l of [open, done])
          expect(amountText(l).length, amountText(l)).toBeLessThanOrEqual(8);
      }
  });
});

test("a tick carries the total, in whole packs", () => {
  expect(tickTotal(line())).toBe(680);
  expect(tickTotal(line({ needG: 1200, boughtG: 680 }))).toBe(1360);
  expect(tickTotal(line({ needG: 500, packG: null }))).toBe(500);
  // Nobody said how much, so no number is made up.
  expect(tickTotal(line({ source: "manual", needG: 0 }))).toBe(0);
});

test("nobody said how much a recipe takes: no amount is made up, on the row or by the tick", () => {
  const open = line({ needG: 0, amountOpen: true });
  expect(amountText(open)).toBe("");
  expect(isAtLeast(open)).toBe(false);
  expect(tickTotal(open)).toBe(0);
  const ticked = line({ needG: 0, amountOpen: true, checkedAt: "x" });
  expect(lineView(ticked)).toBe("done");
  expect(amountText(ticked)).toBe("");
  // Another dish needs 500 g of it: that much is known, and it is not all.
  const more = line({ amountOpen: true });
  expect(amountText(more)).toBe("1.5 lb");
  expect(isAtLeast(more)).toBe(true);
  expect(tickTotal(more)).toBe(680);
  expect(isAtLeast({ ...more, boughtG: 680, checkedAt: "x" })).toBe(false);
  expect(isAtLeast(line())).toBe(false);
  // "To taste" is another matter: a jar of it is what one buys.
  expect(amountText(line({ needG: 0, packG: 70 }))).toBe("2 oz");
});

test("cans are not called canned a second time, ticked or not", () => {
  const cans = line({
    label: "Canned black beans",
    aisle: "canned",
    needG: 850,
    packG: 425,
  });
  const text = (l: ShopLine) => [amountText(l), nameText(l)];
  expect(text(cans)).toEqual(["2 cans", "Black beans"]);
  expect(
    text({ ...cans, boughtG: 850, checkedAt: "now", checkedBy: "me" }),
  ).toEqual(["2 cans", "Black beans"]);
  expect(text({ ...cans, needG: 400 })).toEqual(["1 can", "Black beans"]);
  // Without the word beside it, nothing says that it is a can.
  expect(text({ ...cans, needG: 0, amountOpen: true })).toEqual([
    "",
    "Canned black beans",
  ]);
  expect(text({ ...cans, note: "3 cans" })).toEqual(["3 cans", "Black beans"]);
  expect(text({ ...cans, note: "3 bags" })).toEqual([
    "3 bags",
    "Canned black beans",
  ]);
  expect(text({ ...cans, label: "Coconut milk" })).toEqual([
    "2 cans",
    "Coconut milk",
  ]);

  const names = Object.values(FOODS).flatMap(({ name }) =>
    /^canned/i.test(name) ? [name] : [],
  );
  expect(names.length).toBeGreaterThan(5);
  for (const label of names) {
    const [amount, name] = text({ ...cans, label });
    expect(`${amount} ${name}`).toMatch(/^2 cans [A-Z]/);
    expect(label.toLowerCase()).toBe(`canned ${name?.toLowerCase()}`);
  }
});

test("asks to freeze the rest only for a pack much bigger than needed", () => {
  expect(restToFreeze(line({ needG: 900, packG: 2720 }))).toBe(1820);
  // Another dish takes some of it, too, and nobody knows how much.
  expect(
    restToFreeze(line({ needG: 900, packG: 2720, amountOpen: true })),
  ).toBe(0);
  expect(restToFreeze(line())).toBe(0);
  const big = { needG: 900, packG: 2720 };
  expect(restToFreeze(line({ ...big, location: "freezer" }))).toBe(0);
  expect(restToFreeze(line({ ...big, aisle: "produce" }))).toBe(0);
});

const shops = [
  { id: "s2", name: "Costco", position: 1 },
  { id: "s1", name: "Safeway", position: 0 },
  { id: "s3", name: "Whole Foods", position: 2 },
];
test("shop by shop, aisle by aisle; a tick moves nothing", () => {
  const lines = [
    line({ id: "1", label: "Milk", aisle: "dairy_eggs" }),
    line({ id: "2", label: "Tomatoes", aisle: "produce" }),
    line({ id: "3", label: "Carrots", aisle: "produce" }),
    line({ id: "4", label: "Eggs", storeId: "s2", aisle: "dairy_eggs" }),
    line({ id: "5", label: "Pasta", state: "check" }),
    line({
      id: "6",
      label: "Cod",
      checkedAt: "x",
      boughtG: 9,
      isNeeded: false,
    }),
  ];
  const ids = (list: ShopLine[]) => {
    const g = groupLines(list, shops);
    return [
      g.shops.map((x) => [x.shop?.name, x.lines.map((l) => l.id).join("")]),
      g.maybe.map((l) => l.id),
      g.notNeeded.map((l) => l.id),
    ];
  };
  const before = [
    [
      ["Safeway", "321"],
      ["Costco", "4"],
    ],
    ["5"],
    ["6"],
  ];
  expect(ids(lines)).toEqual(before);
  const ticked = lines.map((l) =>
    l.id === "3" ? { ...l, checkedAt: "x", boughtG: 680 } : l,
  );
  expect(ids(ticked.toReversed())).toEqual(before);
});

test("cans stand in the order in which they read", () => {
  const cans = [
    "Canned black beans",
    "Coconut milk",
    "Canned tuna",
    "Tomato paste",
  ].map((label) =>
    line({ id: label, label, aisle: "canned", needG: 400, packG: 400 }),
  );
  const [safeway] = groupLines(cans, shops).shops;
  expect(safeway?.lines.map(nameText)).toEqual([
    "Black beans",
    "Coconut milk",
    "Tomato paste",
    "Tuna",
  ]);
});

test("typed text: a short amount goes to the left column", () => {
  const typed = (text: string) => {
    const { note, label } = readTyped(text);
    return [note, label];
  };
  expect(typed("paper towels")).toEqual([null, "Paper towels"]);
  expect(typed("2 bags ice")).toEqual(["2 bags", "Ice"]);
  expect(typed(" 6  lemons ")).toEqual(["6", "Lemons"]);
  expect(typed("500g flour")).toEqual(["500 g", "Flour"]);
  expect(typed("½ gal milk")).toEqual(["½ gal", "Milk"]);
  expect(typed("12 bottles water")).toEqual(["12", "Bottles water"]);
  expect(typed("2% milk")).toEqual([null, "2% milk"]);
  expect(typed("100 packs gum")).toEqual([null, "100 packs gum"]);
  expect(typed("2 bags")).toEqual([null, "2 bags"]);
});

test("a typed thing stands with similar things, else on the longest list", () => {
  expect(aisleOf("Ground beef")).toBe("meat_fish");
  expect(aisleOf("Red bell peppers")).toBe("produce");
  expect(aisleOf("Black pepper")).toBe("spices_sauces");
  expect(aisleOf("Paper towels")).toBe("other");
  expect(aisleOf("Something new")).toBe("other");
  const lines = [
    line({ id: "1", storeId: "s2" }),
    line({ id: "2", storeId: "s2" }),
    line({ id: "3", storeId: "s3", aisle: "produce" }),
  ];
  expect(likelyShop("produce", lines, shops)).toBe("s3");
  expect(likelyShop("other", lines, shops)).toBe("s2");
  expect(likelyShop("frozen", lines, shops)).toBe("s2");
  expect(likelyShop("other", [], shops)).toBe("s2");
});

describe("who is here", () => {
  const now = Date.parse("2030-01-01T12:00:00Z");
  const at = (minutesAgo: number) =>
    new Date(now - minutesAgo * 60_000).toISOString();
  const shopping = (minutesAgo: number, listAge = 600): Shopping => ({
    list: { id: "l", dates: [], createdAt: at(listAge) },
    lines: [],
    visits: [{ userId: "u2", storeId: "s1", at: at(minutesAgo) }],
  });
  test("the other adult, for two hours, in that shop only", () => {
    expect(whoIsHere(shopping(5), "s1", "u1", now)).toEqual(["u2"]);
    expect(whoIsHere(shopping(119), "s1", "u1", now)).toEqual(["u2"]);
    expect(whoIsHere(shopping(121), "s1", "u1", now)).toEqual([]);
    expect(whoIsHere(shopping(5), "s2", "u1", now)).toEqual([]);
    expect(whoIsHere(shopping(5), "s1", "u2", now)).toEqual([]);
  });
  test("a visit from before this list does not count", () => {
    expect(whoIsHere(shopping(30, 10), "s1", "u1", now)).toEqual([]);
  });
  test("an account that belongs to nobody has no name: none is guessed", () => {
    const people = [
      { name: "Adult 1", userId: "u1" },
      { name: "Adult 2", userId: null },
      { name: "Teen", userId: null },
    ];
    expect(nameOf("u1", people)).toBe("Adult 1");
    expect(nameOf("u2", people)).toBeNull();
    expect(nameOf(null, people)).toBeNull();
  });
});

describe("changes that are not sent yet", () => {
  const start: Shopping = {
    list: { id: "l", dates: ["2030-01-01"], createdAt: "2030-01-01T00:00:00Z" },
    lines: [line(), line({ id: "b", productId: "q", label: "Beef" })],
    visits: [],
  };
  const base = { id: "c", at: "2030-01-01T10:00:00Z", label: "x" };
  const tick = (o: Partial<Extract<Change, { kind: "tick" }>> = {}): Change => {
    return {
      ...base,
      kind: "tick",
      item: "a",
      checked: true,
      boughtG: 680,
      storeId: "s2",
      ...o,
    };
  };
  const apply = (from: Shopping, ...changes: Change[]) =>
    changes.reduce((s, c) => applyChange(s, c, "me"), from);
  const first = (s: Shopping) => s.lines.find((l) => l.id === "a");

  test("each one twice gives the same as once", () => {
    const changes: Change[] = [
      tick(),
      { ...base, kind: "move", item: "a", storeId: "s3" },
      { ...base, kind: "answer", item: "a", enough: true },
      { ...base, kind: "answer", item: "a", enough: false },
      { ...base, kind: "takeBack", item: "a", answer: "z", line: line() },
      {
        ...base,
        kind: "add",
        item: "n",
        note: null,
        aisle: "other",
        likelyStoreId: "s1",
        storeId: null,
      },
      { ...base, kind: "remove", item: "b" },
      { ...base, kind: "days", dates: ["2030-01-02"] },
      { ...base, kind: "finish", list: "l" },
    ];
    for (const c of changes)
      expect(apply(start, c, c), c.kind).toEqual(apply(start, c));
  });
  test("a tick keeps the place under its heading and says who", () => {
    expect(first(apply(start, tick()))).toMatchObject({
      boughtG: 680,
      storeId: "s2",
      checkedBy: "me",
      checkedAt: base.at,
    });
  });
  test("an old tick never lowers what the other phone bought", () => {
    const more = apply(start, tick({ boughtG: 1360 }));
    expect(first(apply(more, tick()))?.boughtG).toBe(1360);
  });
  test("tick and untick of a reopened line go back to what was bought", () => {
    const reopened: Shopping = {
      ...start,
      lines: [
        line({ needG: 1200, boughtG: 680, checkedAt: "x", checkedBy: "you" }),
      ],
    };
    const ticked = apply(reopened, tick({ boughtG: 1360 }));
    expect(first(ticked)).toMatchObject({ beforeG: 680, checkedBy: "me" });
    const back = first(
      apply(
        ticked,
        tick({ checked: false, boughtG: first(ticked)?.beforeG ?? 0 }),
      ),
    );
    expect(back).toMatchObject({ boughtG: 680, checkedAt: "x" });
  });
  test("taking back an answer puts the line back once, even if it has returned under a new id", () => {
    const fetched: Shopping = {
      ...start,
      lines: [line({ id: "new" }), ...start.lines.slice(1)],
    };
    const back = apply(fetched, {
      ...base,
      kind: "takeBack",
      item: "a",
      answer: "z",
      line: line(),
    });
    expect(back.lines.filter((l) => l.productId === "p")).toHaveLength(1);
  });
});

test("the days, with a gap if one is left out", () => {
  const name = (date: string) => date.slice(-2);
  const text = (...dates: string[]) => daysText(dates, name);
  expect(text("2030-01-03", "2030-01-01", "2030-01-02")).toBe("01 to 03");
  expect(text("2030-01-31", "2030-02-01", "2030-02-03")).toBe("31 to 01, 03");
  expect(text("2030-01-01")).toBe("01");
  expect(text()).toBe("");
});
