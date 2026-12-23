import { expect, test } from "vitest";
import { sizeText } from "./size-text";

const pork = {
  label: "Pork tenderloin",
  aisle: "meat_fish",
  packG: null,
  densityGPerMl: null,
};
const yogurt = { ...pork, label: "Greek yogurt", aisle: "dairy_eggs" };
const milk = { ...pork, label: "Whole milk", densityGPerMl: 1.03 };

test.each([
  ["2 lb", pork, 855],
  ["4 oz", pork, 100],
  // Whole packs say their own size, the rest of one is weighed.
  ["32 oz", { ...yogurt, packG: 907 }, 907],
  ["11 oz", { ...yogurt, packG: 907 }, 300],
  ["10 lb", { ...pork, packG: 2268 }, 4536],
  ["4.25 lb", { ...pork, packG: 2268 }, 2000],
  ["½ gal", { ...milk, packG: 1950 }, 1950],
  ["8 fl oz", milk, 245],
  // Its density is for cups in a recipe. The jar says ounces.
  ["13 oz", { ...milk, label: "Strawberry jam", packG: 370 }, 370],
])("%s", (text, food, g) => expect(sizeText(food, g)).toBe(text));
