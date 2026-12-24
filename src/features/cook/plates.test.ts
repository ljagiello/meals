import { expect, test } from "vitest";
import {
  onePieceG,
  type PlatePart,
  type PlateSide,
  plateRows,
  sideText,
  weighed,
} from "./plates";

const part = (
  name: string,
  grams: Record<string, number>,
  pieceG: number | null = null,
): PlatePart => ({
  id: name,
  recipePartId: name,
  name,
  factor: 1,
  cookedG: 600,
  isWeighed: false,
  rememberedG: null,
  pieceG,
  grams,
});
const food = (more: Partial<PlateSide["food"]> = {}): PlateSide["food"] => ({
  id: "milk",
  name: "Milk",
  pieceG: null,
  densityGPerMl: null,
  measures: [],
  ...more,
});

test("foods down, people across, the side only for the one who gets it", () => {
  const rows = plateRows(
    [part("Chicken", { a: 201, b: 152.4, c: 98 }), part("Dip", { a: 2, b: 0 })],
    [{ eaterId: "c", grams: 250, food: food({ densityGPerMl: 1.03 }) }],
    ["a", "b", "c"],
    "metric",
  );
  expect(rows.map(({ name, cells }) => [name, ...cells])).toEqual([
    ["Chicken", "200 g", "150 g", "100 g"],
    ["Dip", "5 g", "", ""],
    ["Milk", "", "", "1 glass"],
  ]);
});

test("somebody who is away has no column", () => {
  const rows = plateRows(
    [part("Chicken", { a: 200, b: 150 })],
    [],
    ["b"],
    "metric",
  );
  expect(rows[0]?.cells).toEqual(["150 g"]);
});

test("whole pieces, but only if all plates have whole pieces", () => {
  const cells = (grams: Record<string, number>) =>
    plateRows([part("Eggs", grams, 50)], [], ["a", "b"], "metric")[0]?.cells;
  expect(cells({ a: 100, b: 150 })).toEqual(["2", "3"]);
  expect(cells({ a: 96, b: 153 })).toEqual(["2", "3"]);
  expect(cells({ a: 100, b: 85 })).toEqual(["100 g", "85 g"]);
});

test("one piece: the cooked pot divided by the pieces in it", () => {
  const eggs = { quantity: 6, unit: "piece", grams: 300 };
  const butter = { quantity: 1, unit: "tbsp", grams: 14 };
  const spinach = { quantity: 200, unit: "g", grams: 200 };
  expect(onePieceG([eggs], 1.5, 450)).toBe(50);
  expect(onePieceG([eggs, butter], 1, 314)).toBeCloseTo(52.3, 1);
  expect(onePieceG([eggs, spinach], 1, 500)).toBeNull();
  expect(onePieceG([spinach], 1, 200)).toBeNull();
  expect(onePieceG([{ ...eggs, quantity: null }], 1, 300)).toBeNull();
});

test.each([
  [80, food({ measures: [{ unit: "slice", grams: 40 }] }), "2 slices"],
  [125, food({ measures: [{ unit: "glass", grams: 250 }] }), "½ glass"],
  [100, food({ pieceG: 50 }), "2"],
  [200, food({ measures: [{ unit: "glass", grams: 250 }] }), "200 g"],
  [200, food(), "200 g"],
])("%s g of a side", (grams, side, text) => {
  expect(sideText(grams, side, "metric")).toBe(text);
});

test("weighing the pot changes everybody in proportion", () => {
  const half = { ...part("Eggs", { a: 200, b: 100 }, 50), factor: 0.5 };
  const after = weighed(half, 540);
  expect(after).toMatchObject({
    cookedG: 540,
    isWeighed: true,
    rememberedG: 1080,
  });
  expect(after.grams).toEqual({ a: 180, b: 90 });
  expect(plateRows([after], [], ["a", "b"], "metric")[0]?.cells).toEqual([
    "4",
    "2",
  ]);
});

test("a slip and then the right weight: the same plates as before", () => {
  const rice = part("Rice", { a: 199, b: 220, c: 181 });
  const again = weighed(weighed(rice, 6), 600);
  for (const [id, grams] of Object.entries(rice.grams))
    expect(again.grams[id]).toBeCloseTo(grams, 6);
});

test("in ounces, where they are grams otherwise", () => {
  const rows = plateRows(
    [part("Pork", { a: 488, b: 152.4 }), part("Eggs", { a: 100, b: 50 }, 50)],
    [{ eaterId: "b", grams: 250, food: food({ densityGPerMl: 1.03 }) }],
    ["a", "b"],
    "us",
  );
  expect(rows.map(({ cells }) => cells)).toEqual([
    ["17 oz", "5.5 oz"],
    ["2", "1"],
    ["", "1 glass"],
  ]);
  expect(sideText(200, food(), "us")).toBe("7 oz");
});
