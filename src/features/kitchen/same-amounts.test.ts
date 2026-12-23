import { expect, test } from "vitest";
import { FOODS, type StarterFood } from "@/content/foods";
import {
  amountText as onTheList,
  type ShopLine,
  tickTotal,
} from "@/domain/shopping";
import { amountText as atHome } from "./stock";

const line = (over: Partial<ShopLine>): ShopLine => ({
  label: "Pork tenderloin",
  aisle: "meat_fish",
  packG: null,
  densityGPerMl: null,
  id: "a",
  productId: "p",
  location: "fridge",
  storeId: null,
  source: "plan",
  state: "buy",
  needG: 0,
  boughtG: 0,
  beforeG: 0,
  pieceG: null,
  note: null,
  checkedAt: null,
  checkedBy: null,
  isNeeded: true,
  amountOpen: false,
  ...over,
});
/** What At home says about these grams. */
const home = (
  { label, aisle, packG, pieceG, densityGPerMl }: ShopLine,
  grams: number,
) =>
  atHome({
    food: {
      id: "p",
      name: label,
      foodGroup: "other",
      aisle,
      packG,
      pieceG,
      densityGPerMl,
    },
    location: "fridge",
    isLow: false,
    isStale: false,
    state: {
      amount: grams,
      unit: "g",
      level: null,
      pack_g: null,
      is_rough: false,
      at_least_g: null,
      needs_check: false,
      last_seen_at: "",
      counted_at: "",
    },
  });

test("2 lb on the list are 2 lb at home, not 1.9", () => {
  const pork = line({ needG: 855 });
  expect(onTheList(pork)).toBe("2 lb");
  expect(home(pork, tickTotal(pork))).toBe("2 lb");
});

// Both round with sizeText(). Pieces, cans and loaves are decided before that, in each of them.
test("what the list says is what At home says after the tick, for every starter food", () => {
  const foods: StarterFood[] = Object.values(FOODS);
  const compared = { pieces: 0, cans: 0, loaves: 0, sizes: 0 };
  for (const { name, aisle, pack, density, measures } of foods) {
    const pieceG = measures?.piece ?? null;
    const shopLine = line({
      label: name,
      aisle,
      packG: pack ?? null,
      pieceG,
      densityGPerMl: density ?? null,
      needG: pack ?? (pieceG ? 3 * pieceG : 855),
    });
    const list = onTheList(shopLine);
    // Different on purpose: a pack of bagels is 6 bagels at home, and a quart of broth is one carton.
    if (list.endsWith("pack") || (aisle === "canned" && density)) continue;
    const kind = pieceG
      ? "pieces"
      : aisle === "canned"
        ? "cans"
        : aisle === "bakery"
          ? "loaves"
          : "sizes";
    // "2 cans" on the list, "2" at home.
    expect(home(shopLine, tickTotal(shopLine)), name).toBe(
      list.replace(/ cans?$/, ""),
    );
    compared[kind]++;
  }
  for (const [kind, count] of Object.entries(compared))
    expect(count, kind).toBeGreaterThan(2);
});
