// @vitest-environment node
import { describe, expect, test, vi } from "vitest";
import type { LabelDraft, StockItemDraft } from "@/domain/drafts";
import type { DbFood } from "./ai/off-lookup";
import type { FoodIndex, SavedFood } from "./match-food";
import { type LookUp, MAX_LOOKUPS, stockItems } from "./stock-items";
import { FoundItem } from "./stored-draft";

const item = (over: Partial<StockItemDraft> = {}): StockItemDraft => ({
  photoNumbers: [1],
  name: "greek yogurt",
  brand: null,
  packaged: true,
  aisle: "dairy_eggs",
  location: "fridge",
  count: 1,
  countOf: "pack",
  level: "unknown",
  packSize: null,
  packUnit: "none",
  barcode: null,
  label: [],
  doubt: "none",
  ...over,
});
const food = (name: string, over: Partial<SavedFood> = {}): SavedFood => ({
  id: crypto.randomUUID(),
  name,
  brand: null,
  barcode: null,
  measures: [],
  densityGPerMl: null,
  proteinPer100g: null,
  isStaple: false,
  location: "cupboard",
  ...over,
});
const own = (...foods: SavedFood[]): FoodIndex => ({
  foods,
  aliases: new Map(),
  usedBarcodes: new Set(),
});
const nobody: LookUp = async () => null;
const label: LabelDraft = {
  labelFormat: "eu",
  basis: "per_100g",
  servingSize: null,
  servingUnit: "none",
  servingText: null,
  nutritionFor: "as_sold",
  nutrients: (
    [
      ["energy", 63, "kcal"],
      ["fat", 0.2, "g"],
      ["carbs", 4, "g"],
      ["protein", 11, "g"],
    ] as const
  ).map(([nutrient, amount, unit]) => ({
    nutrient,
    amount,
    unit,
    printed: `${amount} ${unit}`,
    qualifier: "exact" as const,
  })),
  otherColumn: { basis: "none", nutrients: [] },
};
const dbFood: DbFood = {
  code: "0099482476472",
  name: "Greek Yogurt",
  brand: "365",
  kcal: 59,
  protein: 9.4,
  carbs: 4.1,
  fat: 0,
  fiber: null,
};
const one = async (
  over: Partial<StockItemDraft>,
  index = own(),
  lookUp = nobody,
) => {
  const [first, ...rest] = await stockItems(
    { items: [item(over)], unusablePhotos: [] },
    index,
    lookUp,
  );
  if (!first || rest.length > 0) throw new Error("One item expected");
  expect(FoundItem.parse(first)).toEqual(first);
  return first;
};

describe("where the numbers come from", () => {
  const code = "099482476472";
  test("our own food first, then the label, the barcode, the everyday list, nothing", async () => {
    const all = vi.fn<LookUp>(async () => dbFood);
    const mine = own(food("Greek yogurt"));
    expect((await one({ barcode: code }, mine, all)).nutrition.from).toBe(
      "known",
    );
    expect(
      (await one({ barcode: code, label: [label] }, own(), all)).nutrition,
    ).toMatchObject({ from: "label", per100g: { proteinG: 11 } });
    expect(all).not.toHaveBeenCalled();
    expect(
      await one({ barcode: code, brand: "365" }, own(), all),
    ).toMatchObject({
      nutrition: { from: "database" },
      match: {
        product: {
          nutritionSource: "database",
          nutritionRef: "off:0099482476472",
          barcode: code,
        },
      },
    });
    expect((await one({ name: "broccoli" })).nutrition.from).toBe("generic");
    expect((await one({ name: "dragon fruit dip" })).nutrition.from).toBe(
      "missing",
    );
  });
  test("a brand never gets general values", async () => {
    expect(
      (await one({ brand: "Kirkland Signature" })).nutrition,
    ).toMatchObject({ from: "missing", per100g: null });
  });
  test("a label that looks wrong is not used", async () => {
    const wrong = {
      ...label,
      nutrients: label.nutrients.map((n) =>
        n.nutrient === "protein" ? { ...n, amount: 71, printed: "71 g" } : n,
      ),
    };
    expect((await one({ brand: "X", label: [wrong] })).nutrition.from).toBe(
      "missing",
    );
  });
  test("a label improves a food we have", async () => {
    const mine = own(food("Greek yogurt"));
    expect((await one({ label: [label] }, mine)).nutrition).toMatchObject({
      from: "label",
      per100g: { proteinG: 11 },
    });
  });
  test("ten look-ups at most", async () => {
    const lookUp = vi.fn(nobody);
    // Valid codes that differ
    const items = Array.from({ length: 14 }, (_, i) => {
      const body = `09948247${String(100 + i)}`;
      const sum = [...body]
        .reverse()
        .reduce((a, d, at) => a + Number(d) * (at % 2 === 0 ? 3 : 1), 0);
      return item({
        name: `thing ${"abcdefghijklmn"[i]}`,
        brand: "B",
        barcode: `${body}${(10 - (sum % 10)) % 10}`,
      });
    });
    const found = await stockItems(
      { items, unusablePhotos: [] },
      own(),
      lookUp,
    );
    expect(found).toHaveLength(14);
    expect(lookUp).toHaveBeenCalledTimes(MAX_LOOKUPS);
  });
});

describe("what is asked", () => {
  test("an unsure cheese offers the cheeses we have and is not ticked", async () => {
    const mine = own(food("Cheddar"), food("Feta"), food("Milk"));
    const found = await one({ name: "cheese", doubt: "identity" }, mine);
    expect(found).toMatchObject({ needsLook: true, include: false });
    expect(found.alternatives.map((f) => f.name)).toEqual(["Cheddar", "Feta"]);
    // Unsure what it is, so no numbers either
    expect(found.nutrition.from).toBe("missing");
  });
  test("a similar food of ours is offered, not chosen", async () => {
    const found = await one({ brand: "365" }, own(food("Greek yogurt")));
    expect(found.match.kind).toBe("new");
    expect(found.needsLook).toBe(true);
    expect(found.alternatives).toHaveLength(1);
  });
  test("a count or a level is only suggested, never saved by itself", async () => {
    const found = await one({ count: 2 });
    expect(found.suggested).toMatchObject({ amount: 2, unit: "pack" });
    expect(found.amount).toMatchObject({ amount: null, level: null });
    expect((await one({ level: "half" })).suggested).toMatchObject({
      level: "half",
      amount: null,
    });
    expect((await one({ count: null })).suggested).toBeNull();
    expect((await one({ doubt: "amount" })).suggested).toBeNull();
  });
  test("unsure first, then new, then known; two photos of one thing are one row", async () => {
    const found = await stockItems(
      {
        items: [
          item({ name: "milk" }),
          item({ name: "broccoli", count: 2, photoNumbers: [1] }),
          item({ name: "Broccoli", count: 1, photoNumbers: [2] }),
          item({ name: "cheese", doubt: "identity" }),
        ],
        unusablePhotos: [],
      },
      own(food("Milk")),
      nobody,
    );
    expect(found.map((f) => [f.draft.name, f.draft.doubt])).toEqual([
      ["cheese", "identity"],
      ["broccoli", "same_item_twice"],
      ["milk", "none"],
    ]);
    expect(found[1]?.seenCounts).toEqual([2, 1]);
  });
});

test("size, place and barcode of a new food", async () => {
  const found = await one({
    name: "oat bars",
    aisle: "snacks",
    location: "unknown",
    packSize: 12,
    packUnit: "oz",
    barcode: "0 99482 47647 2",
  });
  expect(found.match).toMatchObject({
    kind: "new",
    product: {
      name: "Oat bars",
      packG: 340.2,
      barcode: "099482476472",
      location: "cupboard",
    },
  });
  const used = own();
  used.usedBarcodes.add("099482476472");
  expect(
    (await one({ name: "oat bars", barcode: "099482476472" }, used)).match,
  ).toMatchObject({ product: { barcode: null } });
});

test("a count or a size that cannot be true is left out", async () => {
  const many = await one({ count: 1_000_000 });
  expect(many.suggested).toBeNull();
  expect(FoundItem.safeParse(many).success).toBe(true);
  for (const packSize of [900_000, 1e-9, -1, 1e300]) {
    const { match } = await one({ brand: "X", packSize, packUnit: "kg" });
    expect(match.kind === "new" && match.product.packG, `${packSize}`).toBe(
      null,
    );
  }
});
