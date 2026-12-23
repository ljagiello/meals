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

test("what the list says is what At home says after the tick", () => {
  expect(onTheList(line({ needG: 855 }))).toBe("2 lb");
  expect(home(line({}), 855)).toBe("2 lb");
  for (let needG = 20; needG <= 3000; needG += 5) {
    const pork = line({ needG });
    expect(home(pork, tickTotal(pork)), `${needG} g`).toBe(onTheList(pork));
  }
});

test("the same for every starter food sold by weight or volume", () => {
  const foods: StarterFood[] = Object.values(FOODS);
  let compared = 0;
  for (const { name, aisle, pack, density, measures } of foods) {
    // Eggs, cans and bags of bagels are counted, not weighed.
    if (measures?.piece || aisle === "canned") continue;
    const shopLine = line({
      label: name,
      aisle,
      packG: pack ?? null,
      densityGPerMl: density ?? null,
      needG: pack ?? 855,
    });
    expect(home(shopLine, tickTotal(shopLine)), name).toBe(onTheList(shopLine));
    compared++;
  }
  expect(compared).toBeGreaterThan(50);
});
